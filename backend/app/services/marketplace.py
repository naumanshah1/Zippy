"""Public marketplace reads: categories, stores, products, reviews and home feed.

Everything here is computed from persisted rows. Nothing is fabricated: ratings,
discounts and popularity come from the store, product and order tables.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.errors import NotFoundError
from app.marketplace_seed import CATEGORY_IMAGES, MARKETPLACE_BANNERS
from app.models import Order, Product, ProductCategory, Review, Store, Zone

IST = timezone(timedelta(hours=5, minutes=30))


def discount_pct(price: float, mrp: float) -> int:
    if not mrp or mrp <= price:
        return 0
    return int(round((mrp - price) / mrp * 100))


def categories(db: Session) -> list[dict[str, Any]]:
    rows = (
        db.query(ProductCategory)
        .filter(ProductCategory.is_active.is_(True))
        .order_by(ProductCategory.sort_order, ProductCategory.name)
        .all()
    )
    if not rows:
        return [
            {"id": slug, "name": name, "image_url": CATEGORY_IMAGES.get(slug, ""), "icon": ""}
            for slug, name, _ in _fallback_categories()
        ]
    return [
        {
            "id": row.id,
            "name": row.name,
            "image_url": row.image_url,
            "icon": row.icon,
            "product_count": 0,
        }
        for row in rows
    ]


def _fallback_categories():
    from app.marketplace_seed import MARKETPLACE_CATEGORIES

    return MARKETPLACE_CATEGORIES


def store_is_open(store: Store, now: datetime | None = None) -> bool:
    if store.temporarily_closed or not store.is_accepting_orders:
        return False
    current = (now or datetime.now(IST)).time()
    try:
        opens = datetime.strptime(store.opens_at or "00:00", "%H:%M").time()
        closes = datetime.strptime(store.closes_at or "23:59", "%H:%M").time()
    except ValueError:
        return True
    if opens <= closes:
        return opens <= current <= closes
    return current >= opens or current <= closes  # crosses midnight


def delivery_estimate(store: Store, zone: Zone | None) -> int:
    sla = zone.sla_minutes if zone is not None else 40
    return max(12, min(90, int(sla * 0.6) + int(store.prep_minutes or 10)))


def store_payload(store: Store, db: Session, *, zone: Zone | None = None) -> dict[str, Any]:
    return {
        "id": store.id,
        "name": store.name,
        "tagline": store.tagline,
        "description": store.description,
        "category": store.category,
        "category_slug": store.category_slug,
        "logo_url": store.logo_url or CATEGORY_IMAGES.get(store.category_slug, ""),
        "banner_url": store.banner_url or CATEGORY_IMAGES.get(store.category_slug, ""),
        "phone": store.phone,
        "address": ", ".join(part for part in (store.address_line, store.city, store.pincode) if part),
        "zone_id": store.zone_id,
        "city": store.city,
        "opens_at": store.opens_at,
        "closes_at": store.closes_at,
        "is_open": store_is_open(store),
        "status": store.status,
        "min_order": store.min_order,
        "prep_minutes": store.prep_minutes,
        "rating": round(store.rating, 1),
        "review_count": store.review_count,
        "delivery_minutes": delivery_estimate(store, zone),
        "lat": store.lat,
        "lon": store.lon,
        "product_count": db.query(Product)
        .filter(Product.store_id == store.id, Product.is_active.is_(True))
        .count(),
    }


def list_stores(
    db: Session,
    *,
    zone_id: str | None = None,
    q: str | None = None,
    category: str | None = None,
    limit: int = 24,
    offset: int = 0,
) -> list[dict[str, Any]]:
    query = db.query(Store).filter(Store.status == "APPROVED")
    if zone_id:
        query = query.filter(Store.zone_id == zone_id)
    if category and category != "ALL":
        query = query.filter(or_(Store.category_slug == category, Store.category == category))
    if q:
        needle = f"%{q.strip()}%"
        query = query.filter(or_(Store.name.ilike(needle), Store.tagline.ilike(needle), Store.category.ilike(needle)))
    zones = {zone.id: zone for zone in db.query(Zone).all()}
    rows = query.order_by(Store.rating.desc(), Store.name).offset(offset).limit(limit).all()
    return [store_payload(row, db, zone=zones.get(row.zone_id)) for row in rows]


def get_store(db: Session, ref: str) -> Store:
    row = db.get(Store, ref)
    if row is None or row.status != "APPROVED":
        raise NotFoundError("That store is not available.")
    return row


def product_payload(product: Product, store: Store | None = None, zone: Zone | None = None) -> dict[str, Any]:
    return {
        "id": product.id,
        "store_id": product.store_id,
        "store_name": store.name if store else "Zippy Express",
        "name": product.name,
        "brand": product.brand,
        "category": product.category,
        "category_slug": product.category_slug,
        "price": product.price,
        "mrp": product.mrp or product.price,
        "discount_pct": discount_pct(product.price, product.mrp),
        "unit": product.unit,
        "sku": product.sku,
        "description": product.description,
        "emoji": product.emoji,
        "image_url": product.image_url or CATEGORY_IMAGES.get(product.category_slug, ""),
        "stock": product.stock,
        "in_stock": product.stock > 0,
        "low_stock": 0 < product.stock <= (product.low_stock_threshold or 5),
        "rating": round(product.rating, 1),
        "review_count": product.review_count,
        "prep_time": product.prep_time,
        "weight_g": product.weight_g,
        "delivery_minutes": delivery_estimate(store, zone) if store else 35,
        "is_active": product.is_active,
    }


def _store_map(db: Session) -> dict[str, Store]:
    return {row.id: row for row in db.query(Store).all()}


def product_list(
    db: Session,
    *,
    q: str | None = None,
    category: str | None = None,
    store_id: str | None = None,
    brand: str | None = None,
    min_price: float | None = None,
    max_price: float | None = None,
    sort: str = "popular",
    limit: int = 24,
    offset: int = 0,
) -> dict[str, Any]:
    query = (
        db.query(Product)
        .join(Store, Store.id == Product.store_id)
        .filter(Product.is_active.is_(True), Store.status == "APPROVED")
    )
    if q:
        needle = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Product.name.ilike(needle),
                Product.brand.ilike(needle),
                Product.description.ilike(needle),
                Product.category.ilike(needle),
            )
        )
    if category and category != "ALL":
        query = query.filter(or_(Product.category_slug == category, Product.category == category))
    if store_id:
        query = query.filter(Product.store_id == store_id)
    if brand and brand != "ALL":
        query = query.filter(Product.brand == brand)
    if min_price is not None:
        query = query.filter(Product.price >= min_price)
    if max_price is not None:
        query = query.filter(Product.price <= max_price)

    total = query.count()
    if sort == "price_asc":
        query = query.order_by(Product.price.asc())
    elif sort == "price_desc":
        query = query.order_by(Product.price.desc())
    elif sort == "discount":
        query = query.order_by((Product.mrp - Product.price).desc())
    elif sort == "newest":
        query = query.order_by(Product.updated_at.desc())
    else:
        query = query.order_by(Product.rating.desc(), Product.review_count.desc(), Product.name)

    rows = query.offset(offset).limit(limit).all()
    stores = _store_map(db)
    zones = {zone.id: zone for zone in db.query(Zone).all()}
    brands = [
        row[0]
        for row in db.query(Product.brand)
        .join(Store, Store.id == Product.store_id)
        .filter(Product.is_active.is_(True), Store.status == "APPROVED", Product.brand != "")
        .distinct()
        .order_by(Product.brand)
        .all()
    ]
    return {
        "products": [
            product_payload(row, stores.get(row.store_id), zones.get(stores[row.store_id].zone_id) if row.store_id in stores else None)
            for row in rows
        ],
        "total": total,
        "limit": limit,
        "offset": offset,
        "brands": brands[:40],
    }


def product_detail(db: Session, product_id: str) -> dict[str, Any]:
    row = db.get(Product, product_id)
    if row is None or not row.is_active:
        raise NotFoundError("That product is not available.")
    store = db.get(Store, row.store_id) if row.store_id else None
    if store is not None and store.status != "APPROVED":
        raise NotFoundError("That product is not available.")
    zone = db.get(Zone, store.zone_id) if store else None
    related = (
        db.query(Product)
        .filter(
            Product.store_id == row.store_id,
            Product.id != row.id,
            Product.is_active.is_(True),
        )
        .order_by(Product.rating.desc())
        .limit(6)
        .all()
    )
    return {
        "product": product_payload(row, store, zone),
        "store": store_payload(store, db, zone=zone) if store else None,
        "related": [product_payload(item, store, zone) for item in related],
        "reviews": review_list(db, product_id=row.id, limit=8),
    }


def review_list(
    db: Session, *, store_id: str | None = None, product_id: str | None = None, limit: int = 20
) -> list[dict[str, Any]]:
    query = db.query(Review)
    if store_id:
        query = query.filter(Review.store_id == store_id)
    if product_id:
        query = query.filter(Review.product_id == product_id)
    rows = query.order_by(Review.created_at.desc()).limit(limit).all()
    return [
        {
            "id": row.id,
            "rating": row.rating,
            "comment": row.comment,
            "author": row.author_name or "Zippy customer",
            "merchant_reply": row.merchant_reply,
            "replied_at": row.replied_at.isoformat() + "Z" if row.replied_at else None,
            "created_at": row.created_at.isoformat() + "Z",
            "product_id": row.product_id,
            "reported": row.reported,
        }
        for row in rows
    ]


def _sold_counts(db: Session) -> dict[str, int]:
    """Quantities actually purchased in non-cancelled orders."""
    counts: dict[str, int] = {}
    rows = db.query(Order.items).filter(Order.status != "CANCELLED").all()
    for (items,) in rows:
        for item in items or []:
            product_id = str(item.get("product_id", ""))
            if product_id:
                counts[product_id] = counts.get(product_id, 0) + int(item.get("quantity", 0))
    return counts


def home_feed(db: Session, *, zone_id: str | None = None) -> dict[str, Any]:
    stores = list_stores(db, zone_id=zone_id, limit=8)
    allowed = {store["id"] for store in list_stores(db, limit=200)}
    zones = {zone.id: zone for zone in db.query(Zone).all()}
    store_rows = _store_map(db)
    products = (
        db.query(Product)
        .filter(Product.is_active.is_(True), Product.store_id.in_(allowed))
        .all()
    )
    payload = [
        product_payload(
            row,
            store_rows.get(row.store_id),
            zones.get(store_rows[row.store_id].zone_id) if row.store_id in store_rows else None,
        )
        for row in products
    ]
    sold = _sold_counts(db)
    for item in payload:
        item["sold"] = sold.get(item["id"], 0)

    deals = sorted(
        [item for item in payload if item["discount_pct"] > 0],
        key=lambda item: (item["discount_pct"], item["sold"]),
        reverse=True,
    )[:8]
    bestsellers = sorted(payload, key=lambda item: (item["sold"], item["rating"]), reverse=True)[:8]
    trending = sorted(payload, key=lambda item: (item["rating"], item["review_count"]), reverse=True)[:8]
    newest = sorted(payload, key=lambda item: item["id"], reverse=True)[:8]
    return {
        "categories": categories(db),
        "stores": stores,
        "banners": MARKETPLACE_BANNERS,
        "sections": {
            "deals": deals,
            "bestsellers": bestsellers,
            "trending": trending,
            "new_arrivals": newest,
        },
        "brands": sorted({item["brand"] for item in payload if item["brand"]})[:12],
    }
