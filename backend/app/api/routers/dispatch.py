"""Dispatcher command-center endpoints."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api import deps
from app.api.ws import publish_order
from app.core.errors import ConflictError
from app.models import ExceptionLog, Order, User
from app.schemas import CourierAssignRequest, ExceptionCreate
from app.services import audit, lifecycle, notifications, telemetry
from app.services import orders as orders_service

router = APIRouter(prefix="/api/dispatch", tags=["dispatch"])


@router.get("/board")
def board(
    limit_per_column: int = Query(default=12, ge=1, le=50),
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    columns: dict[str, list[dict]] = {}
    counts: dict[str, int] = {}
    for status_name in ("PRE_DELIVERY", "IN_TRANSIT", "COMPLETED", "CANCELLED", "FAILED"):
        query = orders_service.order_query(db).filter(Order.status == status_name)
        counts[status_name] = query.with_entities(func.count(Order.id)).scalar() or 0
        rows = query.order_by(Order.created_at.desc()).limit(limit_per_column).all()
        positions = telemetry.latest_positions(db, [row.id for row in rows])
        columns[status_name] = [
            orders_service.serialize_order(row, latest_position=positions.get(row.id)) for row in rows
        ]
    return {
        "columns": columns,
        "counts": counts,
        "labels": lifecycle.STATUS_LABELS,
        "generated_at": __import__("app.db", fromlist=["utcnow"]).utcnow().isoformat() + "Z",
    }


@router.get("/exceptions")
def exceptions(
    limit: int = Query(default=30, ge=1, le=200),
    unresolved_only: bool = Query(default=False),
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    query = db.query(ExceptionLog, Order).join(Order, Order.id == ExceptionLog.order_id)
    if unresolved_only:
        query = query.filter(ExceptionLog.resolved.is_(False))
    rows = query.order_by(ExceptionLog.created_at.desc()).limit(limit).all()
    return {
        "exceptions": [
            {
                "id": entry.id,
                "order_id": entry.order_id,
                "order_code": order.code,
                "zone": order.zone_name,
                "reason": entry.reason,
                "note": entry.note,
                "actor_role": entry.actor_role,
                "resolved": entry.resolved,
                "created_at": entry.created_at.isoformat() + "Z",
                "status": order.status,
            }
            for entry, order in rows
        ]
    }


@router.post("/exceptions/{exception_id}/resolve")
def resolve_exception(
    exception_id: int,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    entry = db.get(ExceptionLog, exception_id)
    if entry is None:
        raise ConflictError("Exception not found.")
    entry.resolved = True
    db.commit()
    audit.record(
        db,
        action="exception.resolved",
        actor=viewer,
        entity_type="exception",
        entity_id=entry.id,
        request=request,
    )
    return {"message": "Exception resolved."}


@router.patch("/orders/{order_ref}/courier")
def reassign(
    order_ref: str,
    payload: CourierAssignRequest,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    order = orders_service.find_order(db, order_ref)
    if order.status in lifecycle.TERMINAL_STATUSES:
        raise ConflictError("Completed or closed orders cannot be reassigned.")
    orders_service.assign_courier(db, order, payload.courier_id, actor=viewer, note=payload.note)
    audit.record(
        db,
        action="order.courier_reassigned",
        actor=viewer,
        entity_type="order",
        entity_id=order.id,
        request=request,
        detail={"courier_id": order.courier_id},
    )
    publish_order(order, "order.reassigned")
    return orders_service.serialize_order(order, include_events=True)


@router.post("/orders/{order_ref}/exception", status_code=201)
def log_exception(
    order_ref: str,
    payload: ExceptionCreate,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    order = orders_service.find_order(db, order_ref)
    entry = ExceptionLog(
        order_id=order.id,
        reason=payload.reason,
        note=payload.note,
        actor_id=viewer.id,
        actor_role=viewer.role,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    notifications.notify_order(
        db,
        order,
        "exception_logged",
        subject=f"Delivery issue on {order.code}",
        body=f"Our team is handling: {payload.reason}.",
        channels=("in_app",),
    )
    audit.record(db, action="order.exception_logged", actor=viewer, entity_type="order", entity_id=order.id, request=request)
    publish_order(order, "order.exception")
    return {"id": entry.id, "message": "Exception logged."}
