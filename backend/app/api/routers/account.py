"""Customer account: order history and spend summary."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api import deps
from app.models import Address, Order, Payment, Refund, User
from app.services import orders as orders_service

router = APIRouter(prefix="/api/account", tags=["account"])


@router.get("/orders")
def my_orders(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.current_user),
):
    query = (
        orders_service.order_query(db)
        .filter(Order.user_id == viewer.id)
        .order_by(Order.created_at.desc())
    )
    total = query.with_entities(func.count(Order.id)).scalar() or 0
    rows = query.offset(offset).limit(limit).all()
    return {
        "orders": [orders_service.serialize_order(row, include_qr=True) for row in rows],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@router.get("/payments")
def payments(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.current_user),
):
    orders = {order.id: order for order in db.query(Order).filter(Order.user_id == viewer.id).all()}
    rows = (
        db.query(Payment)
        .filter(Payment.order_id.in_(list(orders)))
        .order_by(Payment.created_at.desc())
        .limit(100)
        .all()
        if orders
        else []
    )
    refunds = (
        db.query(Refund).filter(Refund.order_id.in_(list(orders))).all() if orders else []
    )
    refund_by_order: dict[str, float] = {}
    for refund in refunds:
        refund_by_order[refund.order_id] = refund_by_order.get(refund.order_id, 0) + refund.amount
    return {
        "payments": [
            {
                "id": row.id,
                "order_code": orders[row.order_id].code,
                "order_id": row.order_id,
                "provider": row.provider,
                "reference": row.provider_payment_id or row.provider_order_id or row.idempotency_key,
                "amount": row.amount,
                "currency": row.currency,
                "status": row.status,
                "method": row.method or orders[row.order_id].payment_method,
                "refunded": round(refund_by_order.get(row.order_id, 0), 2),
                "created_at": row.created_at.isoformat() + "Z",
            }
            for row in rows
        ]
    }


@router.get("/summary")
def summary(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.current_user),
):
    rows = db.query(Order).filter(Order.user_id == viewer.id).all()
    completed = [row for row in rows if row.status == "COMPLETED"]
    active = [
        row
        for row in rows
        if row.status in ("PRE_DELIVERY", "CONFIRMED", "PREPARING", "PACKED", "IN_TRANSIT")
    ]
    return {
        "orders": len(rows),
        "active": len(active),
        "completed": len(completed),
        "total_spend": round(sum(row.total for row in completed), 2),
        "currency": "INR",
        "addresses": db.query(func.count(Address.id)).filter(Address.user_id == viewer.id).scalar() or 0,
        "notifications": db.query(func.count()).select_from(Order).filter(Order.id.is_(None)).scalar() or 0,
    }
