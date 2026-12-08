"""Explicit order state machine.

Every transition is validated, persisted with a conditional UPDATE (so two
concurrent requests cannot both advance an order) and recorded as an
OrderEvent with the acting user and role.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from app.core.errors import ConflictError
from app.db import utcnow
from app.models import Order, OrderEvent, User

STATUS_LABELS = {
    "PRE_DELIVERY": "Placed",
    "CONFIRMED": "Confirmed by store",
    "PREPARING": "Preparing",
    "PACKED": "Packed · awaiting pickup",
    "IN_TRANSIT": "Out for delivery",
    "COMPLETED": "Delivered",
    "CANCELLED": "Cancelled",
    "FAILED": "Delivery failed",
}

# PRE_DELIVERY -> IN_TRANSIT stays valid so couriers and dispatch keep working
# on orders that a store has not stepped through the merchant flow.
ALLOWED_TRANSITIONS: dict[str, set[str]] = {
    "PRE_DELIVERY": {"CONFIRMED", "IN_TRANSIT", "CANCELLED", "FAILED"},
    "CONFIRMED": {"PREPARING", "PACKED", "IN_TRANSIT", "CANCELLED"},
    "PREPARING": {"PACKED", "IN_TRANSIT", "CANCELLED"},
    "PACKED": {"IN_TRANSIT", "CANCELLED"},
    "IN_TRANSIT": {"COMPLETED", "CANCELLED", "FAILED"},
    "COMPLETED": set(),
    "CANCELLED": set(),
    "FAILED": set(),
}

TERMINAL_STATUSES = {"COMPLETED", "CANCELLED", "FAILED"}
ACTIVE_STATUSES = ("PRE_DELIVERY", "CONFIRMED", "PREPARING", "PACKED", "IN_TRANSIT")


def can_transition(current: str, target: str) -> bool:
    return target in ALLOWED_TRANSITIONS.get(current, set())


def transition(
    db: Session,
    order: Order,
    target: str,
    *,
    actor: User | None = None,
    action: str = "status_change",
    note: str = "",
    source: str = "api",
    values: dict[str, Any] | None = None,
    detail: dict[str, Any] | None = None,
) -> bool:
    """Advance an order. Returns False when it is already in the target state."""
    if order.status == target:
        return False
    if not can_transition(order.status, target):
        raise ConflictError(
            f"Cannot move this order from {STATUS_LABELS.get(order.status, order.status)} "
            f"to {STATUS_LABELS.get(target, target)}.",
            code="invalid_transition",
        )

    previous = order.status
    update_values: dict[str, Any] = {"status": target, **(values or {})}
    changed = (
        db.query(Order)
        .filter(Order.id == order.id, Order.status == previous)
        .update(update_values, synchronize_session=False)
    )
    if changed != 1:
        db.rollback()
        db.refresh(order)
        raise ConflictError(
            "This order changed while you were working on it. Refresh and try again.",
            code="concurrent_update",
        )

    db.add(
        OrderEvent(
            order_id=order.id,
            from_status=previous,
            to_status=target,
            action=action,
            actor_id=actor.id if actor else None,
            actor_role=actor.role if actor else "SYSTEM",
            source=source,
            note=note[:300],
            detail=detail or {},
        )
    )
    db.commit()
    db.refresh(order)
    return True


def stamp_event(
    db: Session,
    order: Order,
    *,
    action: str,
    actor: User | None = None,
    note: str = "",
    source: str = "api",
    detail: dict[str, Any] | None = None,
    commit: bool = True,
) -> OrderEvent:
    event = OrderEvent(
        order_id=order.id,
        from_status=order.status,
        to_status=order.status,
        action=action,
        actor_id=actor.id if actor else None,
        actor_role=actor.role if actor else "SYSTEM",
        source=source,
        note=note[:300],
        detail=detail or {},
    )
    db.add(event)
    if commit:
        db.commit()
    return event


def complete_order(
    db: Session,
    order: Order,
    *,
    completed_at: datetime | None = None,
    actor: User | None = None,
) -> float:
    """Close an order with an exact timestamp and actual-vs-predicted variance."""
    stamp = completed_at or utcnow()
    actual = round(max(0.5, (stamp - order.created_at).total_seconds() / 60), 1)
    transition(
        db,
        order,
        "COMPLETED",
        actor=actor,
        action="proof_of_delivery",
        source="qr_verification",
        values={
            "completed_at": stamp,
            "actual_minutes": actual,
            "sla_met": actual <= order.sla_minutes,
        },
    )
    return actual
