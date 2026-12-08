"""Authoritative server-side pricing.

Client totals are never trusted: item prices, delivery fee, tax and the final
payable amount are all recomputed here from the catalog and zone configuration.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from sqlalchemy.orm import Session

from app.core.errors import ValidationError
from app.db import utcnow
from app.models import Product, StoreOffer
from app.services import catalog, settings_store


@dataclass
class Quote:
    items: list[dict[str, Any]]
    subtotal: float
    discount: float
    offer_code: str
    delivery_fee: float
    tax: float
    total: float
    weight_g: int
    prep_time_min: float
    item_count: int
    order_type: str
    currency: str = "INR"

    def as_dict(self) -> dict[str, Any]:
        return {
            "subtotal": self.subtotal,
            "discount": self.discount,
            "offer_code": self.offer_code,
            "delivery_fee": self.delivery_fee,
            "tax": self.tax,
            "total": self.total,
            "currency": self.currency,
            "item_count": self.item_count,
            "weight_g": self.weight_g,
        }


def active_offer(db: Session, store_id: str, subtotal: float, product_ids: list[str]) -> StoreOffer | None:
    """Best live offer for the cart. Expiry and minimums are enforced here, not in the UI."""
    if not store_id:
        return None
    now = utcnow()
    rows = (
        db.query(StoreOffer)
        .filter(StoreOffer.store_id == store_id, StoreOffer.is_active.is_(True))
        .order_by(StoreOffer.id.desc())
        .all()
    )
    best: tuple[float, StoreOffer] | None = None
    for offer in rows:
        if offer.starts_at and offer.starts_at > now:
            continue
        if offer.ends_at and offer.ends_at < now:
            continue
        if subtotal < (offer.min_order or 0):
            continue
        if offer.product_id and offer.product_id not in product_ids:
            continue
        amount = subtotal * (offer.value / 100) if offer.discount_type == "percent" else offer.value
        amount = round(min(amount, subtotal), 2)
        if amount <= 0:
            continue
        if best is None or amount > best[0]:
            best = (amount, offer)
    return best[1] if best else None


def quote_cart(
    db: Session,
    items: list[dict[str, Any]],
    zone: dict[str, Any],
    *,
    store_id: str | None = None,
) -> Quote:
    if not items:
        raise ValidationError("Your cart is empty.")

    resolved: list[dict[str, Any]] = []
    subtotal = 0.0
    weight = 0
    prep = 0.0
    total_qty = 0
    for entry in items:
        product_id = str(entry.get("product_id", "")).strip()
        try:
            quantity = int(entry.get("quantity", 1))
        except (TypeError, ValueError) as exc:
            raise ValidationError("Item quantity must be a whole number.") from exc
        if quantity < 1 or quantity > 20:
            raise ValidationError("Each item must be between 1 and 20 units.")

        product = catalog.get_product(db, product_id)
        row = db.get(Product, product_id)
        if row is not None and row.stock < quantity:
            raise ValidationError(f"Only {row.stock} unit(s) of {product['name']} are in stock.")

        line_total = round(float(product["price"]) * quantity, 2)
        resolved.append(
            {
                "product_id": product["id"],
                "name": product["name"],
                "emoji": product.get("emoji", "📦"),
                "category": product["category"],
                "brand": product.get("brand", ""),
                "unit": product.get("unit", ""),
                "image_url": product.get("image_url", ""),
                "mrp": float(product.get("mrp") or 0),
                "price": float(product["price"]),
                "quantity": quantity,
                "line_total": line_total,
                "prep_time": float(product.get("prep_time", 5)),
                "weight_g": int(product.get("weight_g", 0)),
            }
        )
        subtotal += line_total
        weight += int(product.get("weight_g", 0)) * quantity
        prep = max(prep, float(product.get("prep_time", 5)))
        total_qty += quantity

    resolved_ids = [row["product_id"] for row in resolved]
    offer = active_offer(db, store_id or "", subtotal, resolved_ids)
    discount = 0.0
    offer_code = ""
    if offer is not None:
        discount = (
            round(subtotal * (offer.value / 100), 2)
            if offer.discount_type == "percent"
            else round(min(offer.value, subtotal), 2)
        )
        offer_code = offer.code or f"OFFER{offer.id}"

    tax_value = settings_store.get_value(db, "finance.tax_rate")
    tax_rate = float(tax_value if tax_value is not None else 0.05)
    threshold_value = settings_store.get_value(db, "finance.free_delivery_threshold")
    free_threshold = float(threshold_value if threshold_value is not None else 499)
    base_fee = float(zone.get("delivery_fee", 29))
    delivery_fee = 0.0 if subtotal >= free_threshold else base_fee
    if weight > 5000:
        delivery_fee += 20.0

    subtotal = round(subtotal, 2)
    delivery_fee = round(delivery_fee, 2)
    taxable = max(0.0, subtotal - discount)
    tax = round(taxable * tax_rate, 2)
    total = round(taxable + delivery_fee + tax, 2)
    prep_time = round(min(45.0, prep + max(0, total_qty - 1) * 1.5), 1)

    return Quote(
        items=resolved,
        subtotal=subtotal,
        discount=discount,
        offer_code=offer_code,
        delivery_fee=delivery_fee,
        tax=tax,
        total=total,
        weight_g=weight,
        prep_time_min=prep_time,
        item_count=total_qty,
        order_type=resolved[0]["category"] if resolved else "Meals & Food",
    )
