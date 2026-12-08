"""Shopkeeper portal API: onboarding, orders, catalogue, stock, earnings, reviews."""
from __future__ import annotations

import re
import secrets

from fastapi import APIRouter, Depends, File, Query, Request, Response, UploadFile
from sqlalchemy.orm import Session

from app.api import deps
from app.api.routers import auth as auth_router
from app.core.errors import ConflictError, ForbiddenError, ValidationError
from app.core.security import hash_password
from app.core.settings import BACKEND_DIR
from app.models import Store, User
from app.schemas import (
    MerchantProductUpsert,
    MerchantRegister,
    OfferUpsert,
    ReviewReply,
    StockUpdate,
    StoreUpdate,
)
from app.services import audit, merchant
from app.services import marketplace as marketplace_service

router = APIRouter(prefix="/api/merchant", tags=["merchant"])

UPLOAD_DIR = BACKEND_DIR / "app" / "uploads"
MAX_UPLOAD_BYTES = 3 * 1024 * 1024
ALLOWED_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}


def _store(db: Session, user: User) -> Store:
    return merchant.require_store(db, user)


def _slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")[:44]


@router.post("/register", status_code=201)
def register(
    payload: MerchantRegister,
    request: Request,
    response: Response,
    db: Session = Depends(deps.get_db),
):
    auth_router.register_limiter.check(f"merchant-register:{deps.client_ip(request)}")
    email = payload.email.lower().strip()
    if db.query(User).filter(User.email == email).first():
        raise ConflictError("An account with that email already exists.", code="email_taken")

    user = User(
        email=email,
        name=payload.name.strip(),
        phone=payload.phone.strip(),
        password_hash=hash_password(payload.password),
        role="MERCHANT",
    )
    db.add(user)
    db.flush()

    store_id = _slug(payload.store_name) or f"store-{secrets.token_hex(3)}"
    while db.get(Store, store_id) is not None:
        store_id = f"{store_id[:36]}-{secrets.token_hex(2)}"

    store = Store(
        id=store_id,
        owner_id=user.id,
        name=payload.store_name.strip(),
        tagline=payload.tagline.strip(),
        description=payload.description.strip(),
        category=payload.category,
        category_slug=payload.category_slug,
        logo_url=marketplace_service.CATEGORY_IMAGES.get(payload.category_slug, ""),
        banner_url=marketplace_service.CATEGORY_IMAGES.get(payload.category_slug, ""),
        phone=payload.phone,
        email=email,
        address_line=payload.address_line,
        city=payload.city,
        state=payload.state,
        pincode=payload.pincode,
        zone_id=payload.zone_id,
        opens_at=payload.opens_at,
        closes_at=payload.closes_at,
        gst_number=payload.gst_number,
        business_info=payload.business_info,
        min_order=payload.min_order,
        prep_minutes=payload.prep_minutes,
        status="UNDER_REVIEW",
        is_accepting_orders=False,
    )
    db.add(store)
    db.commit()
    db.refresh(user)
    audit.record(
        db,
        action="merchant.registered",
        actor=user,
        request=request,
        entity_type="store",
        entity_id=store.id,
        detail={"store_name": store.name, "category": store.category},
    )
    session = auth_router._issue_session(db, user, request, response)
    session["store"] = merchant._store_summary(store)
    session["next_step"] = "Your store is under review. Zippy will approve it before it goes live."
    return session


@router.get("/me")
def me(db: Session = Depends(deps.get_db), user: User = Depends(deps.merchant_user)):
    store = _store(db, user)
    return {"user": {"id": user.id, "name": user.name, "email": user.email, "role": user.role}, "store": merchant._store_summary(store)}


@router.get("/dashboard")
def dashboard(db: Session = Depends(deps.get_db), user: User = Depends(deps.merchant_user)):
    return merchant.dashboard(db, _store(db, user))


# ---------------------------------------------------------------------- orders
@router.get("/orders")
def orders(
    status: str | None = Query(default=None, max_length=24),
    q: str | None = Query(default=None, max_length=80),
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    return merchant.list_orders(db, _store(db, user), status=status, q=q, limit=limit, offset=offset)


@router.post("/orders/{order_ref}/accept")
def accept(
    order_ref: str,
    request: Request,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    store = _store(db, user)
    merchant.require_approved(store)
    order = merchant.accept_order(db, store, order_ref, user)
    audit.record(db, action="merchant.order_accepted", actor=user, request=request, entity_type="order", entity_id=order.id)
    return {"message": "Order accepted. Start preparing it now.", "order": merchant._merchant_order(order)}


@router.post("/orders/{order_ref}/reject")
def reject(
    order_ref: str,
    payload: dict,
    request: Request,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    reason = str(payload.get("reason") or "").strip()
    if len(reason) < 3:
        raise ValidationError("Tell the customer why the order was rejected.")
    store = _store(db, user)
    order = merchant.reject_order(db, store, order_ref, user, reason)
    audit.record(
        db,
        action="merchant.order_rejected",
        actor=user,
        request=request,
        entity_type="order",
        entity_id=order.id,
        detail={"reason": reason},
    )
    return {"message": "Order rejected and the customer notified.", "order": merchant._merchant_order(order)}


@router.post("/orders/{order_ref}/preparing")
def preparing(
    order_ref: str,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    store = _store(db, user)
    merchant.require_approved(store)
    order = merchant.mark_preparing(db, store, order_ref, user)
    return {"message": "Marked as preparing.", "order": merchant._merchant_order(order)}


@router.post("/orders/{order_ref}/packed")
def packed(
    order_ref: str,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    store = _store(db, user)
    merchant.require_approved(store)
    order = merchant.mark_packed(db, store, order_ref, user)
    return {"message": "Order packed — dispatch can assign a courier.", "order": merchant._merchant_order(order)}


# -------------------------------------------------------------------- products
@router.get("/products")
def products(
    q: str | None = Query(default=None, max_length=80),
    stock: str | None = Query(default=None, max_length=10),
    category: str | None = Query(default=None, max_length=60),
    include_archived: bool = False,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    store = _store(db, user)
    rows = merchant.product_rows(
        db, store, q=q, stock=stock, category=category, include_archived=include_archived
    )
    return {"products": [merchant.merchant_product(row, store) for row in rows], "total": len(rows)}


@router.post("/products", status_code=201)
def create_product(
    payload: MerchantProductUpsert,
    request: Request,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    store = _store(db, user)
    row = merchant.create_product(db, store, payload, user)
    audit.record(db, action="merchant.product_created", actor=user, request=request, entity_type="product", entity_id=row.id)
    return merchant.merchant_product(row, store)


@router.patch("/products/{product_id}")
def update_product(
    product_id: str,
    payload: MerchantProductUpsert,
    request: Request,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    store = _store(db, user)
    merchant.require_approved(store)
    row = merchant.update_product(db, store, product_id, payload, user)
    audit.record(db, action="merchant.product_updated", actor=user, request=request, entity_type="product", entity_id=row.id)
    return merchant.merchant_product(row, store)


@router.delete("/products/{product_id}", status_code=204)
def archive_product(
    product_id: str,
    request: Request,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    store = _store(db, user)
    merchant.archive_product(db, store, product_id)
    audit.record(db, action="merchant.product_archived", actor=user, request=request, entity_type="product", entity_id=product_id)
    return Response(status_code=204)


@router.patch("/products/{product_id}/stock")
def update_stock(
    product_id: str,
    payload: StockUpdate,
    request: Request,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    store = _store(db, user)
    merchant.require_approved(store)
    row = merchant.set_stock(db, store, product_id, payload.quantity, user)
    audit.record(
        db,
        action="merchant.stock_updated",
        actor=user,
        request=request,
        entity_type="product",
        entity_id=row.id,
        detail={"quantity": row.stock},
    )
    return {"product_id": row.id, "stock": row.stock}


@router.get("/inventory")
def inventory_view(
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    from app.models import InventoryTransaction

    store = _store(db, user)
    rows = merchant.product_rows(db, store, include_archived=True)
    movements = (
        db.query(InventoryTransaction)
        .filter(InventoryTransaction.store_id == store.id)
        .order_by(InventoryTransaction.created_at.desc())
        .limit(40)
        .all()
    )
    return {
        "summary": {
            "skus": len(rows),
            "low_stock": sum(1 for row in rows if 0 < row.stock <= row.low_stock_threshold),
            "out_of_stock": sum(1 for row in rows if row.stock <= 0),
            "inventory_value": round(sum(row.stock * row.price for row in rows), 2),
        },
        "products": [
            {
                "id": row.id,
                "name": row.name,
                "sku": row.sku,
                "stock": row.stock,
                "threshold": row.low_stock_threshold,
                "price": row.price,
                "is_active": row.is_active,
            }
            for row in rows
        ],
        "movements": [
            {
                "id": row.id,
                "product_id": row.product_id,
                "delta": row.delta,
                "balance": row.balance,
                "reason": row.reason,
                "order_id": row.order_id,
                "created_at": row.created_at.isoformat() + "Z",
            }
            for row in movements
        ],
    }


# ----------------------------------------------------------------------- store
@router.patch("/store")
def update_store(
    payload: StoreUpdate,
    request: Request,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    store = merchant.update_store(db, _store(db, user), payload)
    audit.record(db, action="merchant.store_updated", actor=user, request=request, entity_type="store", entity_id=store.id)
    return {"message": "Store details saved.", "store": merchant._store_summary(store)}


# ------------------------------------------------------------------ financials
@router.get("/earnings")
def earnings(db: Session = Depends(deps.get_db), user: User = Depends(deps.merchant_user)):
    return merchant.earnings(db, _store(db, user))


@router.get("/analytics")
def analytics(
    days: int = Query(default=30, ge=7, le=180),
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    return merchant.analytics(db, _store(db, user), days=days)


# --------------------------------------------------------------------- reviews
@router.get("/reviews")
def reviews(
    limit: int = Query(default=40, ge=1, le=200),
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    store = _store(db, user)
    return {"reviews": merchant.list_reviews(db, store, limit=limit), "rating": store.rating, "count": store.review_count}


@router.post("/reviews/{review_id}/reply")
def reply(
    review_id: int,
    payload: ReviewReply,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    review = merchant.reply_to_review(db, _store(db, user), review_id, payload.message)
    return {"message": "Reply published.", "reply": review.merchant_reply}


@router.post("/reviews/{review_id}/report")
def report(
    review_id: int,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    merchant.report_review(db, _store(db, user), review_id)
    return {"message": "Reported to Zippy support for review."}


# ---------------------------------------------------------------------- offers
@router.get("/offers")
def offers(db: Session = Depends(deps.get_db), user: User = Depends(deps.merchant_user)):
    return {"offers": merchant.list_offers(db, _store(db, user))}


@router.post("/offers", status_code=201)
def create_offer(
    payload: OfferUpsert,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    store = _store(db, user)
    merchant.require_approved(store)
    row = merchant.save_offer(db, store, payload)
    return {"message": "Offer created.", "id": row.id}


@router.patch("/offers/{offer_id}")
def update_offer(
    offer_id: int,
    payload: OfferUpsert,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.merchant_user),
):
    store = _store(db, user)
    merchant.require_approved(store)
    row = merchant.save_offer(db, store, payload, offer_id=offer_id)
    return {"message": "Offer saved.", "id": row.id}


# --------------------------------------------------------------------- uploads
@router.post("/uploads")
async def upload_image(
    request: Request,
    file: UploadFile = File(...),
    user: User = Depends(deps.merchant_user),
):
    """Accept a product image, validate type and size, return a served URL.

    Binary uploads are stored on the app's own volume. In a multi-instance
    deployment, point this at object storage instead (see docs/DEPLOYMENT.md).
    """
    if user.role != "MERCHANT":
        raise ForbiddenError("Only merchant accounts can upload product images.")
    extension = ALLOWED_TYPES.get(file.content_type or "")
    if extension is None:
        raise ValidationError("Upload a JPEG, PNG or WebP image.")
    payload = await file.read()
    if len(payload) > MAX_UPLOAD_BYTES:
        raise ValidationError("Images must be 3 MB or smaller.")
    if len(payload) < 64:
        raise ValidationError("That file does not look like an image.")
    signature = payload[:12]
    valid = (
        (extension == ".jpg" and signature[:3] == b"\xff\xd8\xff")
        or (extension == ".png" and signature[:8] == b"\x89PNG\r\n\x1a\n")
        or (extension == ".webp" and signature[:4] == b"RIFF" and signature[8:12] == b"WEBP")
    )
    if not valid:
        raise ValidationError("The file contents do not match its image type.")
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    name = f"{user.id}-{secrets.token_hex(8)}{extension}"
    (UPLOAD_DIR / name).write_bytes(payload)
    return {"url": f"/uploads/{name}", "bytes": len(payload)}
