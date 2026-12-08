"""Merchant (shopkeeper) domain logic.

Every function takes the authenticated merchant's store, which is resolved from
`Store.owner_id`. Merchants never receive another store's rows: all queries are
scoped by store id here, not in the router.
"""
from __future__ import annotations

import re
import secrets
from datetime import UTC, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from app.db import utcnow
from app.marketplace_seed import CATEGORY_IMAGES
from app.models import (
    Order,
    Product,
    Refund,
    Review,
    Settlement,
    Store,
    StoreOffer,
    User,
)
from app.services import inventory, lifecycle, marketplace

IST = timezone(timedelta(hours=5, minutes=30))
ACTIVE_STATUSES = ("PRE_DELIVERY", "CONFIRMED", "PREPARING", "PACKED")
LIVE_STATUSES = (*ACTIVE_STATUSES, "IN_TRANSIT")


def slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")[:44]


def store_for_user(db: Session, user: User) -> Store | None:
    if user.role != "MERCHANT":
        return None
    return db.query(Store).filter(Store.owner_id == user.id).order_by(Store.id).first()


def require_store(db: Session, user: User) -> Store:
    store = store_for_user(db, user)
    if store is None:
        raise ForbiddenError("This account is not linked to a store. Complete merchant onboarding first.")
    return store


def require_approved(store: Store) -> None:
    if store.status != "APPROVED":
        raise ForbiddenError(
            f"Your store is {store.status.replace('_', ' ').lower()}. Zippy must approve it before you can sell.",
            code="merchant_not_approved",
        )


# ------------------------------------------------------------------ dashboard
def dashboard(db: Session, store: Store) -> dict[str, Any]:
    now_ist = datetime.now(IST)
    day_start_ist = now_ist.replace(hour=0, minute=0, second=0, microsecond=0)
    day_start = day_start_ist.astimezone(UTC).replace(tzinfo=None)
    month_start = day_start_ist.replace(day=1).astimezone(UTC).replace(tzinfo=None)

    base = db.query(Order).filter(Order.store_id == store.id)
    today_orders = base.filter(Order.created_at >= day_start).count()
    pending = base.filter(Order.status == "PRE_DELIVERY").count()
    preparing = base.filter(Order.status.in_(["CONFIRMED", "PREPARING"])).count()
    packed = base.filter(Order.status == "PACKED").count()
    completed_today = base.filter(Order.status == "COMPLETED", Order.completed_at >= day_start).count()
    revenue_today = (
        db.query(func.coalesce(func.sum(Order.subtotal - Order.discount), 0.0))
        .filter(Order.store_id == store.id, Order.status == "COMPLETED", Order.completed_at >= day_start)
        .scalar()
        or 0.0
    )
    revenue_month = (
        db.query(func.coalesce(func.sum(Order.subtotal - Order.discount), 0.0))
        .filter(Order.store_id == store.id, Order.status == "COMPLETED", Order.completed_at >= month_start)
        .scalar()
        or 0.0
    )
    low_stock = (
        db.query(Product)
        .filter(
            Product.store_id == store.id,
            Product.is_active.is_(True),
            Product.stock > 0,
            Product.stock <= Product.low_stock_threshold,
        )
        .count()
    )
    out_of_stock = (
        db.query(Product)
        .filter(Product.store_id == store.id, Product.is_active.is_(True), Product.stock <= 0)
        .count()
    )
    recent = (
        db.query(Order)
        .filter(Order.store_id == store.id)
        .order_by(Order.created_at.desc())
        .limit(8)
        .all()
    )
    return {
        "store": _store_summary(store),
        "counts": {
            "today_orders": today_orders,
            "pending": pending,
            "preparing": preparing,
            "packed": packed,
            "completed_today": completed_today,
            "live": base.filter(Order.status.in_(LIVE_STATUSES)).count(),
            "products": db.query(Product).filter(Product.store_id == store.id, Product.is_active.is_(True)).count(),
            "low_stock": low_stock,
            "out_of_stock": out_of_stock,
        },
        "revenue": {
            "today": round(float(revenue_today), 2),
            "month": round(float(revenue_month), 2),
            "currency": "INR",
        },
        "recent_orders": [_merchant_order(row) for row in recent],
    }


def _store_summary(store: Store) -> dict[str, Any]:
    return {
        "id": store.id,
        "name": store.name,
        "status": store.status,
        "is_open": marketplace.store_is_open(store),
        "temporarily_closed": store.temporarily_closed,
        "is_accepting_orders": store.is_accepting_orders,
        "rating": round(store.rating, 1),
        "review_count": store.review_count,
        "min_order": store.min_order,
        "prep_minutes": store.prep_minutes,
        "commission_rate": store.commission_rate,
        "zone_id": store.zone_id,
        "rejection_reason": store.rejection_reason,
        "category": store.category,
        "category_slug": store.category_slug,
        "logo_url": store.logo_url or CATEGORY_IMAGES.get(store.category_slug, ""),
        "banner_url": store.banner_url or CATEGORY_IMAGES.get(store.category_slug, ""),
        "description": store.description,
        "tagline": store.tagline,
        "phone": store.phone,
        "email": store.email,
        "address_line": store.address_line,
        "city": store.city,
        "state": store.state,
        "pincode": store.pincode,
        "opens_at": store.opens_at,
        "closes_at": store.closes_at,
        "gst_number": store.gst_number,
        "business_info": store.business_info,
        "approved_at": store.approved_at.isoformat() + "Z" if store.approved_at else None,
    }


# --------------------------------------------------------------------- orders
def _merchant_order(order: Order) -> dict[str, Any]:
    return {
        "id": order.id,
        "code": order.code,
        "status": order.status,
        "status_label": lifecycle.STATUS_LABELS.get(order.status, order.status),
        "customer": {
            "name": order.customer_name,
            "phone": order.customer_phone,
            "address": order.address,
            "notes": order.notes,
        },
        "items": order.items or [],
        "item_count": order.item_count,
        "pricing": {
            "subtotal": order.subtotal,
            "discount": order.discount or 0,
            "delivery_fee": order.delivery_fee,
            "tax": order.tax,
            "total": order.total,
        },
        "payment": {"method": order.payment_method, "status": order.payment_status},
        "courier": {"id": order.courier_id, "name": order.courier_name},
        "created_at": order.created_at.isoformat() + "Z",
        "merchant_accepted_at": order.merchant_accepted_at.isoformat() + "Z" if order.merchant_accepted_at else None,
        "packed_at": order.packed_at.isoformat() + "Z" if order.packed_at else None,
        "rejection_reason": order.rejection_reason,
    }


def list_orders(
    db: Session,
    store: Store,
    *,
    status: str | None = None,
    q: str | None = None,
    limit: int = 30,
    offset: int = 0,
) -> dict[str, Any]:
    query = db.query(Order).filter(Order.store_id == store.id)
    if status and status != "ALL":
        if status == "ACTIVE":
            query = query.filter(Order.status.in_(LIVE_STATUSES))
        else:
            query = query.filter(Order.status == status)
    if q:
        needle = f"%{q.strip()}%"
        query = query.filter(or_(Order.code.ilike(needle), Order.customer_name.ilike(needle)))
    total = query.count()
    rows = query.order_by(Order.created_at.desc()).offset(offset).limit(limit).all()
    return {"orders": [_merchant_order(row) for row in rows], "total": total}


def _order_for_store(db: Session, store: Store, order_ref: str) -> Order:
    order = db.query(Order).filter(Order.store_id == store.id, Order.code == order_ref).first()
    if order is None:
        order = db.query(Order).filter(Order.store_id == store.id, Order.id == order_ref).first()
    if order is None:
        raise NotFoundError("That order does not belong to your store.")
    return order


def accept_order(db: Session, store: Store, order_ref: str, user: User) -> Order:
    order = _order_for_store(db, store, order_ref)
    if order.status != "PRE_DELIVERY":
        raise ConflictError(
            f"This order is already {lifecycle.STATUS_LABELS.get(order.status, order.status).lower()}.",
            code="invalid_transition",
        )
    lifecycle.transition(
        db,
        order,
        "CONFIRMED",
        actor=user,
        action="merchant_accepted",
        source="merchant_portal",
        values={"merchant_accepted_at": utcnow()},
        detail={"store_id": store.id},
    )
    return order


def reject_order(db: Session, store: Store, order_ref: str, user: User, reason: str) -> Order:
    order = _order_for_store(db, store, order_ref)
    if order.status not in ("PRE_DELIVERY", "CONFIRMED"):
        raise ConflictError(
            "Only orders that have not been packed can be rejected.", code="invalid_transition"
        )
    lifecycle.transition(
        db,
        order,
        "CANCELLED",
        actor=user,
        action="merchant_rejected",
        source="merchant_portal",
        note=reason,
        values={"cancelled_at": utcnow(), "cancel_reason": reason[:200], "rejection_reason": reason[:200]},
    )
    inventory.release_for_order(db, order, reason="merchant_rejected", actor=user)
    if order.payment_status == "paid":
        db.add(
            Refund(
                order_id=order.id,
                amount=order.total,
                reason=f"Store rejected order: {reason[:180]}",
                status="pending",
            )
        )
    db.commit()
    return order


def mark_preparing(db: Session, store: Store, order_ref: str, user: User) -> Order:
    order = _order_for_store(db, store, order_ref)
    if order.status not in ("CONFIRMED", "PRE_DELIVERY"):
        raise ConflictError("This order is not awaiting preparation.", code="invalid_transition")
    if order.status == "PRE_DELIVERY":
        lifecycle.transition(
            db,
            order,
            "CONFIRMED",
            actor=user,
            action="merchant_accepted",
            source="merchant_portal",
            values={"merchant_accepted_at": utcnow()},
        )
    lifecycle.transition(
        db,
        order,
        "PREPARING",
        actor=user,
        action="merchant_preparing",
        source="merchant_portal",
    )
    return order


def mark_packed(db: Session, store: Store, order_ref: str, user: User) -> Order:
    order = _order_for_store(db, store, order_ref)
    if order.status not in ("CONFIRMED", "PREPARING"):
        raise ConflictError("This order is not being prepared.", code="invalid_transition")
    lifecycle.transition(
        db,
        order,
        "PACKED",
        actor=user,
        action="merchant_packed",
        source="merchant_portal",
        values={"packed_at": utcnow()},
        note="Packed and ready for courier pickup",
    )
    return order


# ------------------------------------------------------------------- products
def product_rows(
    db: Session,
    store: Store,
    *,
    q: str | None = None,
    stock: str | None = None,
    category: str | None = None,
    include_archived: bool = False,
) -> list[Product]:
    query = db.query(Product).filter(Product.store_id == store.id)
    if not include_archived:
        query = query.filter(Product.is_active.is_(True))
    if q:
        needle = f"%{q.strip()}%"
        query = query.filter(or_(Product.name.ilike(needle), Product.brand.ilike(needle), Product.sku.ilike(needle)))
    if category and category != "ALL":
        query = query.filter(Product.category_slug == category)
    if stock == "low":
        query = query.filter(Product.stock > 0, Product.stock <= Product.low_stock_threshold)
    elif stock == "out":
        query = query.filter(Product.stock <= 0)
    elif stock == "in":
        query = query.filter(Product.stock > 0)
    return query.order_by(Product.name).all()


def merchant_product(product: Product, store: Store) -> dict[str, Any]:
    payload = marketplace.product_payload(product, store)
    payload["low_stock_threshold"] = product.low_stock_threshold
    payload["sold"] = 0
    payload["created_at"] = product.updated_at.isoformat() + "Z"
    return payload


def _new_product_id(db: Session, store: Store, name: str) -> str:
    base = f"{slug(store.name)[:8]}-{slug(name)[:20]}"
    candidate = base
    while db.get(Product, candidate) is not None:
        candidate = f"{base}-{secrets.token_hex(2)}"
    return candidate


def create_product(db: Session, store: Store, payload: Any, user: User) -> Product:
    require_approved(store)
    name = payload.name.strip()
    product_id = payload.id or _new_product_id(db, store, name)
    if db.get(Product, product_id) is not None:
        raise ConflictError("A product with that identifier already exists.")
    row = Product(
        id=product_id,
        store_id=store.id,
        name=name,
        brand=payload.brand,
        category=payload.category or store.category,
        category_slug=payload.category_slug or store.category_slug,
        price=payload.price,
        mrp=payload.mrp or payload.price,
        unit=payload.unit,
        sku=payload.sku or product_id.upper(),
        prep_time=payload.prep_time,
        weight_g=payload.weight_g,
        emoji=payload.emoji,
        description=payload.description,
        image_url=payload.image_url or CATEGORY_IMAGES.get(payload.category_slug or store.category_slug, ""),
        is_active=payload.is_active,
        stock=payload.stock,
        low_stock_threshold=payload.low_stock_threshold,
    )
    if row.mrp and row.mrp < row.price:
        raise ValidationError("MRP cannot be lower than the selling price.")
    db.add(row)
    db.commit()
    db.refresh(row)
    inventory.adjust(db, row, 0, reason="product_created", actor=user)
    return row


def update_product(db: Session, store: Store, product_id: str, payload: Any, user: User) -> Product:
    row = db.get(Product, product_id)
    if row is None or row.store_id != store.id:
        raise NotFoundError("Product not found in your store.")
    if payload.mrp and payload.mrp < payload.price:
        raise ValidationError("MRP cannot be lower than the selling price.")
    row.name = payload.name.strip()
    row.brand = payload.brand
    row.category = payload.category or row.category
    row.category_slug = payload.category_slug or row.category_slug
    row.price = payload.price
    row.mrp = payload.mrp or payload.price
    row.unit = payload.unit
    row.sku = payload.sku or row.sku
    row.prep_time = payload.prep_time
    row.weight_g = payload.weight_g
    row.emoji = payload.emoji
    row.description = payload.description
    row.image_url = payload.image_url or row.image_url
    row.is_active = payload.is_active
    row.low_stock_threshold = payload.low_stock_threshold
    if payload.stock != row.stock:
        db.commit()
        inventory.adjust(db, row, int(payload.stock) - int(row.stock), reason="merchant_edit", actor=user)
    db.commit()
    db.refresh(row)
    return row


def archive_product(db: Session, store: Store, product_id: str) -> None:
    row = db.get(Product, product_id)
    if row is None or row.store_id != store.id:
        raise NotFoundError("Product not found in your store.")
    row.is_active = False
    db.commit()


def set_stock(db: Session, store: Store, product_id: str, quantity: int, user: User) -> Product:
    row = db.get(Product, product_id)
    if row is None or row.store_id != store.id:
        raise NotFoundError("Product not found in your store.")
    delta = int(quantity) - int(row.stock)
    inventory.adjust(db, row, delta, reason="merchant_restock", actor=user)
    db.refresh(row)
    return row


# ------------------------------------------------------------------ financials
def earnings(db: Session, store: Store) -> dict[str, Any]:
    completed = (
        db.query(Order)
        .filter(Order.store_id == store.id, Order.status == "COMPLETED")
        .order_by(Order.completed_at.desc())
        .limit(100)
        .all()
    )
    rows = []
    gross = 0.0
    commission_total = 0.0
    for order in completed:
        base = round((order.subtotal or 0) - (order.discount or 0), 2)
        commission = round(base * store.commission_rate, 2)
        gross += base
        commission_total += commission
        rows.append(
            {
                "order_id": order.id,
                "code": order.code,
                "completed_at": order.completed_at.isoformat() + "Z" if order.completed_at else None,
                "gross": base,
                "commission": commission,
                "net": round(base - commission, 2),
                "payment_status": order.payment_status,
            }
        )
    settlements = (
        db.query(Settlement)
        .filter(Settlement.store_id == store.id)
        .order_by(Settlement.created_at.desc())
        .limit(24)
        .all()
    )
    settled = sum(row.net for row in settlements if row.status in ("paid", "completed"))
    net_total = round(gross - commission_total, 2)
    return {
        "gross_sales": round(gross, 2),
        "commission": round(commission_total, 2),
        "commission_rate": store.commission_rate,
        "net_earnings": net_total,
        "pending_settlement": round(max(0.0, net_total - settled), 2),
        "settled": round(settled, 2),
        "orders": rows,
        "settlements": [
            {
                "id": row.id,
                "period_start": row.period_start.isoformat() + "Z",
                "period_end": row.period_end.isoformat() + "Z",
                "gross": row.gross,
                "commission": row.commission,
                "net": row.net,
                "status": row.status,
                "reference": row.reference,
            }
            for row in settlements
        ],
        "note": "Net earnings exclude Zippy commission and are released in settlement cycles.",
    }


def analytics(db: Session, store: Store, *, days: int = 30) -> dict[str, Any]:
    since = utcnow() - timedelta(days=days)
    orders = (
        db.query(Order)
        .filter(Order.store_id == store.id, Order.created_at >= since, Order.status != "CANCELLED")
        .all()
    )
    daily: dict[str, dict[str, float]] = {}
    product_totals: dict[str, dict[str, Any]] = {}
    revenue = 0.0
    for order in orders:
        key = (order.created_at + timedelta(hours=5, minutes=30)).strftime("%Y-%m-%d")
        bucket = daily.setdefault(key, {"date": key, "orders": 0, "revenue": 0.0})
        bucket["orders"] += 1
        base = (order.subtotal or 0) - (order.discount or 0)
        bucket["revenue"] = round(bucket["revenue"] + base, 2)
        if order.status == "COMPLETED":
            revenue += base
        for item in order.items or []:
            pid = str(item.get("product_id"))
            row = product_totals.setdefault(
                pid,
                {"product_id": pid, "name": item.get("name", pid), "quantity": 0, "revenue": 0.0},
            )
            row["quantity"] += int(item.get("quantity", 0))
            row["revenue"] = round(row["revenue"] + float(item.get("line_total", 0)), 2)
    series = sorted(daily.values(), key=lambda row: row["date"])
    completed_count = sum(1 for order in orders if order.status == "COMPLETED")
    return {
        "window_days": days,
        "orders": len(orders),
        "completed": completed_count,
        "revenue": round(revenue, 2),
        "average_order_value": round(revenue / completed_count, 2) if completed_count else 0,
        "daily": series,
        "top_products": sorted(product_totals.values(), key=lambda row: row["quantity"], reverse=True)[:8],
        "status_breakdown": _status_breakdown(orders),
    }


def _status_breakdown(orders: list[Order]) -> dict[str, int]:
    counts: dict[str, int] = {}
    for order in orders:
        counts[order.status] = counts.get(order.status, 0) + 1
    return counts


# --------------------------------------------------------------------- reviews
def recalculate_rating(db: Session, store: Store) -> None:
    avg, count = (
        db.query(func.coalesce(func.avg(Review.rating), 0), func.count(Review.id))
        .filter(Review.store_id == store.id)
        .one()
    )
    store.rating = round(float(avg), 2)
    store.review_count = int(count)
    db.commit()


def list_reviews(db: Session, store: Store, limit: int = 50) -> list[dict[str, Any]]:
    return marketplace.review_list(db, store_id=store.id, limit=limit)


def reply_to_review(db: Session, store: Store, review_id: int, message: str) -> Review:
    review = db.get(Review, review_id)
    if review is None or review.store_id != store.id:
        raise NotFoundError("Review not found for your store.")
    review.merchant_reply = message.strip()[:600]
    review.replied_at = utcnow()
    db.commit()
    return review


def report_review(db: Session, store: Store, review_id: int) -> None:
    review = db.get(Review, review_id)
    if review is None or review.store_id != store.id:
        raise NotFoundError("Review not found for your store.")
    review.reported = True
    db.commit()


# ----------------------------------------------------------------------- store
def update_store(db: Session, store: Store, payload: Any) -> Store:
    for field in (
        "name",
        "tagline",
        "description",
        "category",
        "category_slug",
        "logo_url",
        "banner_url",
        "phone",
        "address_line",
        "city",
        "state",
        "pincode",
        "opens_at",
        "closes_at",
        "gst_number",
        "business_info",
        "min_order",
        "prep_minutes",
        "is_accepting_orders",
        "temporarily_closed",
    ):
        value = getattr(payload, field, None)
        if value is not None:
            setattr(store, field, value)
    if store.min_order is not None and store.min_order < 0:
        raise ValidationError("Minimum order value cannot be negative.")
    db.commit()
    db.refresh(store)
    return store


# ---------------------------------------------------------------------- offers
def list_offers(db: Session, store: Store) -> list[dict[str, Any]]:
    rows = db.query(StoreOffer).filter(StoreOffer.store_id == store.id).order_by(StoreOffer.id.desc()).all()
    now = utcnow()
    return [
        {
            "id": row.id,
            "title": row.title,
            "code": row.code,
            "discount_type": row.discount_type,
            "value": row.value,
            "min_order": row.min_order,
            "product_id": row.product_id,
            "starts_at": row.starts_at.isoformat() + "Z" if row.starts_at else None,
            "ends_at": row.ends_at.isoformat() + "Z" if row.ends_at else None,
            "is_active": row.is_active,
            "expired": bool(row.ends_at and row.ends_at < now),
        }
        for row in rows
    ]


def save_offer(db: Session, store: Store, payload: Any, offer_id: int | None = None) -> StoreOffer:
    if payload.discount_type == "percent" and not (1 <= payload.value <= 90):
        raise ValidationError("A percentage discount must be between 1% and 90%.")
    if payload.discount_type == "fixed" and not (1 <= payload.value <= 10000):
        raise ValidationError("A fixed discount must be between ₹1 and ₹10,000.")
    if payload.ends_at and payload.starts_at and payload.ends_at <= payload.starts_at:
        raise ValidationError("The offer must end after it starts.")
    if payload.product_id:
        product = db.get(Product, payload.product_id)
        if product is None or product.store_id != store.id:
            raise ValidationError("That product does not belong to your store.")
    if offer_id is not None:
        row = db.query(StoreOffer).filter(StoreOffer.id == offer_id, StoreOffer.store_id == store.id).first()
        if row is None:
            raise NotFoundError("Offer not found.")
    else:
        row = StoreOffer(store_id=store.id)
        db.add(row)
    row.title = payload.title.strip()
    row.code = (payload.code or "").strip().upper()
    row.discount_type = payload.discount_type
    row.value = payload.value
    row.min_order = payload.min_order
    row.product_id = payload.product_id
    row.starts_at = payload.starts_at
    row.ends_at = payload.ends_at
    row.is_active = payload.is_active
    db.commit()
    db.refresh(row)
    return row
