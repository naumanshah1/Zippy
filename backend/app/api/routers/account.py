"""Customer account: order history and spend summary."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api import deps
from app.models import Address, Order, User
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


@router.get("/summary")
def summary(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.current_user),
):
    rows = db.query(Order).filter(Order.user_id == viewer.id).all()
    completed = [row for row in rows if row.status == "COMPLETED"]
    active = [row for row in rows if row.status in ("PRE_DELIVERY", "IN_TRANSIT")]
    return {
        "orders": len(rows),
        "active": len(active),
        "completed": len(completed),
        "total_spend": round(sum(row.total for row in completed), 2),
        "currency": "INR",
        "addresses": db.query(func.count(Address.id)).filter(Address.user_id == viewer.id).scalar() or 0,
        "notifications": db.query(func.count()).select_from(Order).filter(Order.id.is_(None)).scalar() or 0,
    }
