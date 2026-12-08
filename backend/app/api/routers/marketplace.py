"""Public storefront reads plus buyer wishlist and reviews."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api import deps
from app.core.errors import ConflictError, NotFoundError
from app.db import utcnow
from app.models import Order, Product, Review, Store, User, WishlistItem, Zone
from app.schemas import ReviewCreate, WishlistToggle
from app.services import audit, marketplace, merchant

router = APIRouter(prefix="/api", tags=["marketplace"])


@router.get("/shop/home")
def home(zone_id: str | None = Query(default=None, max_length=40), db: Session = Depends(deps.get_db)):
    return marketplace.home_feed(db, zone_id=zone_id)


@router.get("/shop/categories")
def categories(db: Session = Depends(deps.get_db)):
    return {"categories": marketplace.categories(db)}


@router.get("/shop/products")
def products(
    q: str | None = Query(default=None, max_length=80),
    category: str | None = Query(default=None, max_length=60),
    store_id: str | None = Query(default=None, max_length=60),
    brand: str | None = Query(default=None, max_length=80),
    min_price: float | None = Query(default=None, ge=0),
    max_price: float | None = Query(default=None, ge=0),
    sort: str = Query(default="popular", max_length=20),
    limit: int = Query(default=24, ge=1, le=60),
    offset: int = Query(default=0, ge=0, le=5000),
    db: Session = Depends(deps.get_db),
):
    return marketplace.product_list(
        db,
        q=q,
        category=category,
        store_id=store_id,
        brand=brand,
        min_price=min_price,
        max_price=max_price,
        sort=sort,
        limit=limit,
        offset=offset,
    )


@router.get("/shop/products/{product_id}")
def product_detail(product_id: str, db: Session = Depends(deps.get_db)):
    return marketplace.product_detail(db, product_id)


@router.get("/shop/stores")
def stores(
    zone_id: str | None = Query(default=None, max_length=40),
    q: str | None = Query(default=None, max_length=80),
    category: str | None = Query(default=None, max_length=60),
    limit: int = Query(default=24, ge=1, le=60),
    offset: int = Query(default=0, ge=0, le=1000),
    db: Session = Depends(deps.get_db),
):
    rows = marketplace.list_stores(db, zone_id=zone_id, q=q, category=category, limit=limit, offset=offset)
    return {"stores": rows, "total": len(rows)}


@router.get("/shop/stores/{store_id}")
def store_detail(store_id: str, db: Session = Depends(deps.get_db)):
    store = marketplace.get_store(db, store_id)
    payload = marketplace.store_payload(store, db, zone=db.get(Zone, store.zone_id))
    catalog = marketplace.product_list(db, store_id=store.id, limit=60)
    return {
        "store": payload,
        "products": catalog["products"],
        "categories": sorted({item["category"] for item in catalog["products"]}),
        "reviews": marketplace.review_list(db, store_id=store.id, limit=12),
    }


# ------------------------------------------------------------------- wishlist
@router.get("/wishlist")
def wishlist(db: Session = Depends(deps.get_db), user: User = Depends(deps.current_user)):
    rows = (
        db.query(WishlistItem)
        .filter(WishlistItem.user_id == user.id)
        .order_by(WishlistItem.created_at.desc())
        .all()
    )
    products = []
    stores = {store.id: store for store in db.query(Store).all()}
    for row in rows:
        product = db.get(Product, row.product_id)
        if product is None or not product.is_active:
            continue
        products.append(marketplace.product_payload(product, stores.get(product.store_id)))
    return {"items": products, "count": len(products)}


@router.post("/wishlist", status_code=201)
def add_wishlist(
    payload: WishlistToggle,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.current_user),
):
    product = db.get(Product, payload.product_id)
    if product is None or not product.is_active:
        raise NotFoundError("That product is not available.")
    existing = (
        db.query(WishlistItem)
        .filter(WishlistItem.user_id == user.id, WishlistItem.product_id == product.id)
        .first()
    )
    if existing is None:
        db.add(WishlistItem(user_id=user.id, product_id=product.id))
        db.commit()
    return {"message": "Saved to your wishlist.", "product_id": product.id}


@router.delete("/wishlist/{product_id}", status_code=204)
def remove_wishlist(
    product_id: str,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.current_user),
):
    from fastapi import Response

    db.query(WishlistItem).filter(
        WishlistItem.user_id == user.id, WishlistItem.product_id == product_id
    ).delete()
    db.commit()
    return Response(status_code=204)


# -------------------------------------------------------------------- reviews
@router.post("/reviews", status_code=201)
def create_review(
    payload: ReviewCreate,
    request: Request,
    db: Session = Depends(deps.get_db),
    user: User = Depends(deps.current_user),
):
    order = (
        db.query(Order)
        .filter(Order.code == payload.order_code, Order.user_id == user.id)
        .first()
    )
    if order is None:
        raise NotFoundError("We could not find that order on your account.")
    if order.status != "COMPLETED":
        raise ConflictError("Reviews open once the delivery is complete.", code="order_not_completed")
    if db.query(Review).filter(Review.order_id == order.id, Review.product_id == payload.product_id).first():
        raise ConflictError("You have already reviewed this order.", code="review_exists")
    store = db.get(Store, order.store_id) if order.store_id else None
    review = Review(
        user_id=user.id,
        order_id=order.id,
        store_id=order.store_id,
        product_id=payload.product_id,
        rating=payload.rating,
        comment=payload.comment.strip(),
        author_name=user.name,
    )
    db.add(review)
    db.commit()
    db.refresh(review)
    if store is not None:
        merchant.recalculate_rating(db, store)
    if payload.product_id:
        product = db.get(Product, payload.product_id)
        if product is not None:
            avg, count = (
                db.query(func.coalesce(func.avg(Review.rating), 0), func.count(Review.id))
                .filter(Review.product_id == product.id)
                .one()
            )
            product.rating = round(float(avg), 2)
            product.review_count = int(count)
            db.commit()
    audit.record(
        db,
        action="review.created",
        actor=user,
        request=request,
        entity_type="order",
        entity_id=order.id,
        detail={"rating": payload.rating},
    )
    return {"message": "Thanks — your review is live.", "id": review.id, "created_at": utcnow().isoformat() + "Z"}
