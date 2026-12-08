"""Stock movements with atomic, oversell-proof updates.

All writes use a conditional UPDATE (`stock = stock - n WHERE stock >= n`) so two
concurrent checkouts can never drive a product negative. Every movement is
recorded in `inventory_transactions` for merchant audits.
"""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.core.errors import ConflictError
from app.models import InventoryTransaction, Order, Product, User


def _apply(db: Session, product_id: str, delta: int, *, reason: str, order_id: str | None, actor: User | None):
    query = db.query(Product).filter(Product.id == product_id)
    if delta < 0:
        query = query.filter(Product.stock >= -delta)
        changed = query.update({Product.stock: Product.stock + delta}, synchronize_session=False)
    else:
        changed = query.update({Product.stock: Product.stock + delta}, synchronize_session=False)
    if changed != 1:
        product = db.get(Product, product_id)
        name = product.name if product else product_id
        available = product.stock if product else 0
        raise ConflictError(
            f"{name} is out of stock (only {available} left). Remove it from the cart and retry.",
            code="out_of_stock",
        )
    row = db.get(Product, product_id)
    if row is not None:
        db.expire(row)
        balance = row.stock
        db.add(
            InventoryTransaction(
                product_id=product_id,
                store_id=row.store_id or "",
                delta=delta,
                balance=balance,
                reason=reason,
                order_id=order_id,
                actor_id=actor.id if actor else None,
            )
        )


def reserve_for_order(db: Session, items: list[dict[str, Any]], order_id: str, *, actor: User | None = None) -> None:
    """Atomically decrement stock for a new order; rolls back the whole order on failure."""
    for item in items:
        _apply(
            db,
            str(item["product_id"]),
            -int(item["quantity"]),
            reason="order_reserved",
            order_id=order_id,
            actor=actor,
        )


def release_for_order(db: Session, order: Order, *, reason: str = "order_cancelled", actor: User | None = None) -> None:
    for item in order.items or []:
        product = db.get(Product, str(item.get("product_id")))
        if product is None:
            continue
        _apply(
            db,
            product.id,
            int(item.get("quantity", 0)),
            reason=reason,
            order_id=order.id,
            actor=actor,
        )


def adjust(db: Session, product: Product, delta: int, *, reason: str, actor: User | None = None) -> int:
    """Merchant restock / correction. Returns the new balance."""
    _apply(db, product.id, int(delta), reason=reason, order_id=None, actor=actor)
    db.commit()
    db.refresh(product)
    return product.stock
