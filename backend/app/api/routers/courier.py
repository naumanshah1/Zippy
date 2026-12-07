"""Mobile-first courier application API."""
from __future__ import annotations

from datetime import timedelta
from statistics import mean

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api import deps
from app.api.ws import publish_order
from app.core.errors import ConflictError, ForbiddenError
from app.db import utcnow
from app.models import Courier, Order, User
from app.schemas import ExceptionCreate, TelemetryIn, VerifyRequest
from app.services import audit, catalog, lifecycle, notifications, qr, settings_store, telemetry
from app.services import orders as orders_service

router = APIRouter(prefix="/api/courier", tags=["courier"])


def courier_profile(db: Session, user: User) -> Courier:
    courier = db.query(Courier).filter(Courier.user_id == user.id).first()
    if courier is None:
        raise ForbiddenError("No courier profile is linked to this account. Ask an administrator to link one.")
    return courier


def _owned(db: Session, courier: Courier, order_ref: str) -> Order:
    order = orders_service.find_order(db, order_ref)
    if order.courier_id and order.courier_id != courier.id:
        raise ForbiddenError("This delivery is assigned to a different courier.")
    return order


@router.get("/me")
def profile(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.require_roles("COURIER")),
):
    courier = courier_profile(db, viewer)
    today = utcnow() - timedelta(days=1)
    completed_today = (
        db.query(func.count(Order.id))
        .filter(Order.courier_id == courier.id, Order.status == "COMPLETED", Order.completed_at >= today)
        .scalar()
        or 0
    )
    return {
        "courier": {
            "id": courier.id,
            "name": courier.name,
            "phone": courier.phone,
            "vehicle_type": courier.vehicle_type,
            "vehicle_condition": courier.vehicle_condition,
            "rating": courier.rating,
            "status": courier.status,
            "completed_today": completed_today,
        }
    }


@router.post("/status")
def set_status(
    payload: dict,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.require_roles("COURIER")),
):
    status_value = str(payload.get("status", "")).strip()
    if status_value not in {"available", "off_duty"}:
        raise ConflictError("Status must be 'available' or 'off_duty'.")
    courier = courier_profile(db, viewer)
    courier.status = status_value
    db.commit()
    return {"status": courier.status}


@router.get("/assignments")
def assignments(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.require_roles("COURIER")),
):
    courier = courier_profile(db, viewer)
    rows = (
        orders_service.order_query(db)
        .filter(Order.courier_id == courier.id, Order.status.in_(["PRE_DELIVERY", "IN_TRANSIT"]))
        .order_by(Order.created_at.desc())
        .all()
    )
    positions = telemetry.latest_positions(db, [row.id for row in rows])
    return {
        "assignments": [
            orders_service.serialize_order(
                row, include_qr=True, include_events=True, latest_position=positions.get(row.id)
            )
            for row in rows
        ],
        "courier": {"id": courier.id, "name": courier.name, "status": courier.status},
    }


@router.get("/history")
def history(
    limit: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.require_roles("COURIER")),
):
    courier = courier_profile(db, viewer)
    rows = (
        db.query(Order)
        .filter(Order.courier_id == courier.id, Order.status.in_(list(lifecycle.TERMINAL_STATUSES)))
        .order_by(Order.completed_at.desc().nullslast(), Order.created_at.desc())
        .limit(limit)
        .all()
    )
    return {"history": [orders_service.serialize_order(row) for row in rows]}


@router.get("/performance")
def performance(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.require_roles("COURIER")),
):
    courier = courier_profile(db, viewer)
    rows = db.query(Order).filter(Order.courier_id == courier.id).all()
    completed = [row for row in rows if row.status == "COMPLETED"]
    variances = [float(row.actual_minutes or 0) - row.eta_minutes for row in completed if row.actual_minutes is not None]
    on_time = sum(1 for row in completed if row.sla_met)
    return {
        "courier_id": courier.id,
        "assignments": len(rows),
        "completed": len(completed),
        "on_time_rate": round(on_time / len(completed), 3) if completed else None,
        "avg_delivery_minutes": round(mean([row.actual_minutes or 0 for row in completed]), 2) if completed else None,
        "avg_eta_variance": round(mean(variances), 2) if variances else None,
        "rating": courier.rating,
        "active": sum(1 for row in rows if row.status in ("PRE_DELIVERY", "IN_TRANSIT")),
    }


@router.post("/orders/{order_ref}/accept")
def accept(
    order_ref: str,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.require_roles("COURIER")),
):
    courier = courier_profile(db, viewer)
    order = _owned(db, courier, order_ref)
    if order.status != "PRE_DELIVERY":
        raise ConflictError("This assignment has already started.")
    if not order.courier_id:
        order.courier_id = courier.id
        order.courier_name = courier.name
        db.commit()
    lifecycle.stamp_event(db, order, action="assignment_accepted", actor=viewer, source="courier_app")
    audit.record(db, action="courier.accepted", actor=viewer, entity_type="order", entity_id=order.id, request=request)
    publish_order(order, "order.accepted")
    return {"message": "Assignment accepted.", "order": orders_service.serialize_order(order, include_events=True)}


@router.post("/orders/{order_ref}/reject")
def reject(
    order_ref: str,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.require_roles("COURIER")),
):
    courier = courier_profile(db, viewer)
    order = _owned(db, courier, order_ref)
    if order.status != "PRE_DELIVERY":
        raise ConflictError("You cannot reject an order that is already in transit.")
    lifecycle.stamp_event(
        db,
        order,
        action="assignment_rejected",
        actor=viewer,
        source="courier_app",
        note=f"Rejected by {courier.id}",
    )
    if bool(settings_store.get_value(db, "ops.auto_assign_courier")):
        replacement = catalog.pick_courier(db, vehicle_type=order.vehicle_type)
        if replacement["id"] != courier.id:
            orders_service.assign_courier(db, order, replacement["id"], actor=viewer, note="Reassigned after rejection")
    else:
        order.courier_id = ""
        order.courier_name = ""
        db.commit()
    audit.record(db, action="courier.rejected", actor=viewer, entity_type="order", entity_id=order.id, request=request)
    publish_order(order, "order.rejected")
    return {"message": "Assignment released.", "reassigned_to": order.courier_name or None}


@router.post("/orders/{order_ref}/pickup")
def pickup(
    order_ref: str,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.require_roles("COURIER")),
):
    courier = courier_profile(db, viewer)
    order = _owned(db, courier, order_ref)
    lifecycle.transition(
        db,
        order,
        "IN_TRANSIT",
        actor=viewer,
        action="pickup_confirmed",
        source="courier_app",
        note="Pickup confirmed at the hub",
        values={"dispatched_at": utcnow()},
    )
    notifications.notify_order(
        db,
        order,
        "picked_up",
        subject=f"Order {order.code} picked up",
        body=f"{courier.name} has your order and is on the way. ETA {order.eta_minutes:.0f} min.",
        channels=("in_app", "email", "sms"),
    )
    audit.record(db, action="courier.pickup", actor=viewer, entity_type="order", entity_id=order.id, request=request)
    publish_order(order, "order.picked_up")
    return {"message": "Pickup confirmed.", "order": orders_service.serialize_order(order, include_qr=True, include_events=True)}


@router.post("/orders/{order_ref}/start")
def start_delivery(
    order_ref: str,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.require_roles("COURIER")),
):
    return pickup(order_ref, request, db, viewer)


@router.post("/orders/{order_ref}/arrive")
def arrive(
    order_ref: str,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.require_roles("COURIER")),
):
    courier = courier_profile(db, viewer)
    order = _owned(db, courier, order_ref)
    lifecycle.stamp_event(
        db,
        order,
        action="courier_arrived",
        actor=viewer,
        source="courier_app",
        note="Courier reached the drop-off location",
    )
    notifications.notify_order(
        db,
        order,
        "courier_arriving",
        subject=f"Courier is at your door for {order.code}",
        body="Please have your Zippy QR pass ready for scanning.",
        channels=("in_app",),
    )
    publish_order(order, "order.arrived")
    return {"message": "Arrival recorded. Scan the customer's QR pass to complete."}


@router.post("/orders/{order_ref}/verify")
def verify(
    order_ref: str,
    payload: VerifyRequest,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.require_roles("COURIER")),
):
    courier = courier_profile(db, viewer)
    order = _owned(db, courier, order_ref)
    result = qr.verify(db, order, payload.payload, actor=viewer)
    order = orders_service.find_order(db, order_ref)
    notifications.notify_order(
        db,
        order,
        "delivered",
        subject=f"Order {order.code} delivered",
        body=f"Delivered in {order.actual_minutes:.1f} min (predicted {order.eta_minutes:.1f} min).",
        channels=("in_app", "email", "sms"),
    )
    audit.record(
        db,
        action="courier.proof_of_delivery",
        actor=viewer,
        entity_type="order",
        entity_id=order.id,
        request=request,
        detail={"eta_variance": result["eta_variance"]},
    )
    publish_order(order, "order.completed")
    body = orders_service.serialize_order(order, include_qr=True, include_events=True)
    body["verification"] = {
        "verified": True,
        "method": "QR_PROOF_OF_DELIVERY",
        "verified_at": result["verified_at"].isoformat() + "Z",
        "eta_variance": result["eta_variance"],
        "message": "Handoff verified. Delivery completed.",
    }
    return body


@router.post("/orders/{order_ref}/location")
def location(
    order_ref: str,
    payload: TelemetryIn,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.require_roles("COURIER")),
):
    courier = courier_profile(db, viewer)
    _owned(db, courier, order_ref)
    event, duplicate = telemetry.ingest(
        db,
        courier_id=courier.id,
        order_ref=order_ref,
        lat=payload.lat,
        lon=payload.lon,
        recorded_at=payload.recorded_at,
        device_id=payload.device_id,
        speed_kph=payload.speed_kph,
        heading=payload.heading,
        battery_pct=payload.battery_pct,
        accuracy_m=payload.accuracy_m,
        source=payload.source,
        event_key=payload.event_key,
        actor=viewer,
    )
    if not duplicate:
        publish_order(_owned(db, courier, order_ref), "telemetry.updated")
    return {"accepted": True, "duplicate": duplicate, "id": event.id}


@router.post("/orders/{order_ref}/exception", status_code=201)
def report_exception(
    order_ref: str,
    payload: ExceptionCreate,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.require_roles("COURIER")),
):
    from app.models import ExceptionLog

    courier = courier_profile(db, viewer)
    order = _owned(db, courier, order_ref)
    entry = ExceptionLog(
        order_id=order.id,
        reason=payload.reason,
        note=payload.note,
        actor_id=viewer.id,
        actor_role=viewer.role,
    )
    db.add(entry)
    db.commit()
    notifications.notify_order(
        db,
        order,
        "exception_logged",
        subject=f"Delivery issue on {order.code}",
        body=f"{courier.name} reported: {payload.reason}. Our team is on it.",
        channels=("in_app",),
    )
    audit.record(db, action="courier.exception", actor=viewer, entity_type="order", entity_id=order.id, request=request)
    publish_order(order, "order.exception")
    return {"id": entry.id, "message": "Exception reported to operations."}


@router.post("/orders/{order_ref}/fail")
def fail_delivery(
    order_ref: str,
    payload: dict,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.require_roles("COURIER")),
):
    courier = courier_profile(db, viewer)
    order = _owned(db, courier, order_ref)
    reason = str(payload.get("reason", "Delivery could not be completed"))[:200]
    lifecycle.transition(
        db,
        order,
        "FAILED",
        actor=viewer,
        action="delivery_failed",
        source="courier_app",
        note=reason,
        values={"cancel_reason": reason},
    )
    audit.record(db, action="courier.delivery_failed", actor=viewer, entity_type="order", entity_id=order.id, request=request)
    publish_order(order, "order.failed")
    return {"message": "Delivery marked failed.", "order": orders_service.serialize_order(order, include_events=True)}
