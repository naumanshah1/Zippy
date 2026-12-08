"""Customer order lifecycle and proof-of-delivery endpoints."""
from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, Response
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.api import deps
from app.api.ws import publish_order
from app.core.errors import ConflictError, ForbiddenError, IntegrationUnavailableError
from app.core.ratelimit import verify_limiter
from app.core.settings import settings
from app.db import SessionLocal, utcnow
from app.models import Courier, Order, User
from app.schemas import (
    CancelOrderRequest,
    CourierAssignRequest,
    ExceptionCreate,
    FeedbackRequest,
    OrderCreate,
    VerifyRequest,
)
from app.services import audit, lifecycle, notifications, payments, qr, telemetry
from app.services import orders as orders_service

router = APIRouter(prefix="/api/orders", tags=["orders"])

SORTABLE = {"created_at", "eta_minutes", "status", "total", "completed_at"}


def _flush_notifications() -> None:
    db = SessionLocal()
    try:
        notifications.process_pending(db)
    finally:
        db.close()


def _owner_or_staff(order: Order, viewer: User | None, db=None) -> bool:
    """True for the buyer, staff, and the courier actually assigned to this order."""
    if viewer is None:
        return False
    if viewer.role in deps.STAFF_ROLES:
        return True
    if order.user_id is not None and order.user_id == viewer.id:
        return True
    if viewer.role == "COURIER" and db is not None and order.courier_id:
        from app.models import Courier

        courier = db.query(Courier).filter(Courier.user_id == viewer.id).first()
        return bool(courier is not None and courier.id == order.courier_id)
    return False


@router.post("", status_code=201)
def create_order(
    payload: OrderCreate,
    request: Request,
    background: BackgroundTasks,
    viewer: User | None = Depends(deps.current_user_optional),
    db: Session = Depends(deps.get_db),
):
    if payload.payment_method == "ONLINE" and not settings.payments_configured:
        raise IntegrationUnavailableError(
            "Online payment is not enabled on this deployment. Choose cash on delivery."
        )

    if payload.address_id and viewer is not None:
        from app.models import Address

        address = (
            db.query(Address)
            .filter(Address.id == payload.address_id, Address.user_id == viewer.id)
            .first()
        )
        if address is not None:
            payload.address = address.line1
            payload.zone_id = address.zone_id
            payload.customer_phone = payload.customer_phone or address.phone

    order = orders_service.create_order(db, payload, viewer)
    body = orders_service.serialize_order(
        order,
        include_qr=True,
        include_events=True,
        latest_position=None,
        tracking_path=[],
    )
    if payload.payment_method == "ONLINE":
        payment = payments.create_intent(db, order, actor=viewer)
        body["payment_checkout"] = payments.checkout_payload(payment, order)

    audit.record(
        db,
        action="order.created",
        actor=viewer,
        entity_type="order",
        entity_id=order.id,
        request=request,
        detail={"total": order.total, "zone": order.zone_id, "items": order.item_count},
        commit=False,
    )
    background.add_task(_flush_notifications)
    publish_order(order, "order.created")
    return body


@router.get("")
def list_orders(
    status_filter: str | None = Query(default=None, alias="status"),
    zone: str | None = Query(default=None),
    search: str | None = Query(default=None),
    courier_id: str | None = Query(default=None),
    sort: str = Query(default="created_at"),
    direction: str = Query(default="desc", pattern="^(asc|desc)$"),
    limit: int = Query(default=25, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    query = orders_service.order_query(db)
    if status_filter and status_filter != "ALL":
        query = query.filter(Order.status == status_filter)
    if zone and zone != "ALL":
        query = query.filter(Order.zone_id == zone)
    if courier_id:
        query = query.filter(Order.courier_id == courier_id)
    if search:
        needle = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Order.code.ilike(needle),
                Order.customer_name.ilike(needle),
                Order.address.ilike(needle),
                Order.courier_name.ilike(needle),
                Order.zone_name.ilike(needle),
            )
        )
    total = query.with_entities(func.count(Order.id)).scalar() or 0
    column = getattr(Order, sort if sort in SORTABLE else "created_at")
    ordering = column.desc() if direction == "desc" else column.asc()
    rows = query.order_by(ordering).offset(offset).limit(limit).all()
    positions = telemetry.latest_positions(db, [row.id for row in rows])
    return {
        "orders": [
            orders_service.serialize_order(row, latest_position=positions.get(row.id)) for row in rows
        ],
        "total": total,
        "limit": limit,
        "offset": offset,
        "pages": max(1, -(-total // limit)),
    }


@router.get("/{order_ref}")
def get_order(
    order_ref: str,
    viewer: User | None = Depends(deps.current_user_optional),
    db: Session = Depends(deps.get_db),
):
    order = orders_service.find_order(db, order_ref)
    latest = telemetry.latest_for_order(db, order.id)
    path = telemetry.path_for_order(db, order.id)
    public = not _owner_or_staff(order, viewer, db)
    return orders_service.serialize_order(
        order,
        include_qr=not public,
        include_events=not public,
        public_view=public,
        latest_position=latest,
        tracking_path=path,
    )


@router.get("/{order_ref}/track")
def track_order(order_ref: str, db: Session = Depends(deps.get_db)):
    order = orders_service.find_order(db, order_ref)
    latest = telemetry.latest_for_order(db, order.id)
    path = telemetry.path_for_order(db, order.id)
    return {
        "order_id": order.id,
        "code": order.code,
        "status": order.status,
        "status_label": lifecycle.STATUS_LABELS.get(order.status, order.status),
        "eta_minutes": order.eta_minutes,
        "position": orders_service._position(latest),
        "path": [orders_service._position(point) for point in path],
        "updated_at": utcnow().isoformat() + "Z",
        "source": "telemetry" if latest else "none",
    }


@router.get("/{order_ref}/events")
def order_events(
    order_ref: str,
    viewer: User | None = Depends(deps.current_user_optional),
    db: Session = Depends(deps.get_db),
):
    order = orders_service.find_order(db, order_ref)
    if not _owner_or_staff(order, viewer):
        raise ForbiddenError("Sign in to view the delivery history.")
    return {
        "events": [
            {
                "id": event.id,
                "from_status": event.from_status,
                "to_status": event.to_status,
                "action": event.action,
                "actor_role": event.actor_role,
                "source": event.source,
                "note": event.note,
                "created_at": event.created_at.isoformat() + "Z",
            }
            for event in order.events
        ]
    }


@router.post("/{order_ref}/dispatch")
def dispatch_order(
    order_ref: str,
    payload: CourierAssignRequest | None = None,
    request: Request = None,  # type: ignore[assignment]
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    order = orders_service.find_order(db, order_ref)
    if order.status != "PRE_DELIVERY":
        raise ConflictError(
            f"Only pre-delivery orders can be dispatched (this one is {lifecycle.STATUS_LABELS.get(order.status, order.status)}).",
            code="invalid_transition",
        )
    if payload and payload.courier_id:
        orders_service.assign_courier(db, order, payload.courier_id, actor=viewer, note=payload.note)
    order = orders_service.find_order(db, order_ref)
    lifecycle.transition(
        db,
        order,
        "IN_TRANSIT",
        actor=viewer,
        action="courier_dispatched",
        note="Courier departed the dark-store hub",
        values={"dispatched_at": utcnow()},
    )
    notifications.notify_order(
        db,
        order,
        "out_for_delivery",
        subject=f"Order {order.code} is on the way",
        body=f"{order.courier_name} is delivering your order. ETA {order.eta_minutes:.0f} minutes.",
        channels=("in_app", "email", "sms"),
    )
    audit.record(db, action="order.dispatched", actor=viewer, entity_type="order", entity_id=order.id, request=request)
    publish_order(order, "order.dispatched")
    return orders_service.serialize_order(order, include_qr=True, include_events=True)


@router.post("/{order_ref}/verify")
def verify_qr(
    order_ref: str,
    payload: VerifyRequest,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.courier_user),
):
    verify_limiter.check(f"verify:{deps.client_ip(request)}:{order_ref}")
    order = orders_service.find_order(db, order_ref)
    if viewer.role == "COURIER":
        courier = db.query(Courier).filter(Courier.user_id == viewer.id).first()
        if courier is None or (order.courier_id and order.courier_id != courier.id):
            raise ForbiddenError("This delivery is assigned to a different courier.")
    result = qr.verify(db, order, payload.payload, actor=viewer)
    order = orders_service.find_order(db, order_ref)
    notifications.notify_order(
        db,
        order,
        "delivered",
        subject=f"Order {order.code} delivered",
        body=(
            f"Delivered in {order.actual_minutes:.1f} minutes "
            f"(predicted {order.eta_minutes:.1f}). Thank you for using Zippy."
        ),
        channels=("in_app", "email", "sms"),
    )
    audit.record(
        db,
        action="order.proof_of_delivery",
        actor=viewer,
        entity_type="order",
        entity_id=order.id,
        request=request,
        detail={"method": "QR", "eta_variance": result["eta_variance"]},
    )
    publish_order(order, "order.completed")
    serialized = orders_service.serialize_order(order, include_qr=True, include_events=True)
    serialized["verification"] = {
        "verified": True,
        "method": "QR_PROOF_OF_DELIVERY",
        "verified_at": result["verified_at"].isoformat() + "Z",
        "eta_variance": result["eta_variance"],
        "message": (
            f"Doorstep handoff verified in {result['actual_minutes']:.1f} min "
            f"(predicted {order.eta_minutes:.1f} min)."
        ),
    }
    return serialized


@router.post("/{order_ref}/exception", status_code=201)
def log_exception(
    order_ref: str,
    payload: ExceptionCreate,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.courier_user),
):
    from app.models import ExceptionLog

    order = orders_service.find_order(db, order_ref)
    if viewer.role == "COURIER":
        courier = db.query(Courier).filter(Courier.user_id == viewer.id).first()
        if courier is None or (order.courier_id and order.courier_id != courier.id):
            raise ForbiddenError("You can only report exceptions for your own deliveries.")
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
    audit.record(db, action="order.exception_logged", actor=viewer, entity_type="order", entity_id=order.id, request=request)
    publish_order(order, "order.exception")
    return {
        "exception": {
            "id": entry.id,
            "order_id": order.id,
            "reason": entry.reason,
            "note": entry.note,
            "created_at": entry.created_at.isoformat() + "Z",
        }
    }


@router.post("/{order_ref}/cancel")
def cancel_order(
    order_ref: str,
    payload: CancelOrderRequest,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.current_user),
):
    order = orders_service.find_order(db, order_ref)
    if not _owner_or_staff(order, viewer):
        raise ForbiddenError("You can only cancel your own orders.")
    if order.status == "IN_TRANSIT" and viewer.role not in deps.STAFF_ROLES:
        raise ConflictError("This order is already on the way. Please contact support.")
    orders_service.cancel_order(db, order, reason=payload.reason, actor=viewer)
    notifications.notify_order(
        db,
        order,
        "order_cancelled",
        subject=f"Order {order.code} cancelled",
        body=f"Your order was cancelled: {payload.reason}",
        channels=("in_app", "email", "sms"),
    )
    audit.record(db, action="order.cancelled", actor=viewer, entity_type="order", entity_id=order.id, request=request)
    publish_order(order, "order.cancelled")
    return orders_service.serialize_order(order, include_qr=True, include_events=True)


@router.post("/{order_ref}/feedback")
def submit_feedback(
    order_ref: str,
    payload: FeedbackRequest,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.current_user),
):
    order = orders_service.find_order(db, order_ref)
    if not _owner_or_staff(order, viewer):
        raise ForbiddenError("You can only rate your own deliveries.")
    if order.status != "COMPLETED":
        raise ConflictError("You can rate a delivery once it is completed.")
    order.customer_rating = payload.rating
    order.customer_feedback = payload.comment
    db.commit()
    lifecycle.stamp_event(db, order, action="feedback_received", actor=viewer, note=f"{payload.rating}/5")
    return {"message": "Thanks for the feedback.", "rating": payload.rating}


@router.post("/{order_ref}/qr/rotate")
def rotate_qr(
    order_ref: str,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.current_user),
):
    order = orders_service.find_order(db, order_ref)
    courier = db.query(Courier).filter(Courier.user_id == viewer.id).first() if viewer.role == "COURIER" else None
    if not _owner_or_staff(order, viewer) and (courier is None or order.courier_id != courier.id):
        raise ForbiddenError("You can only refresh your own delivery pass.")
    if order.status != "IN_TRANSIT":
        raise ConflictError("A new pass can be issued once the order is in transit.")
    qr.rotate(db, order, actor=viewer)
    order = orders_service.find_order(db, order_ref)
    return orders_service.serialize_order(order, include_qr=True)


@router.get("/{order_ref}/receipt")
def receipt(
    order_ref: str,
    viewer: User | None = Depends(deps.current_user_optional),
    db: Session = Depends(deps.get_db),
):
    order = orders_service.find_order(db, order_ref)
    if not _owner_or_staff(order, viewer):
        raise ForbiddenError("Sign in with the ordering account to download this receipt.")
    if order.status != "COMPLETED":
        raise ConflictError("A receipt is available after delivery is completed.")
    return {
        "receipt": {
            "order_code": order.code,
            "issued_at": (order.completed_at or utcnow()).isoformat() + "Z",
            "customer": {"name": order.customer_name, "address": order.address},
            "items": order.items,
            "pricing": {
                "subtotal": order.subtotal,
                "delivery_fee": order.delivery_fee,
                "tax": order.tax,
                "total": order.total,
                "currency": "INR",
            },
            "payment": {"method": order.payment_method, "status": order.payment_status},
            "delivered_at": order.completed_at.isoformat() + "Z" if order.completed_at else None,
            "actual_minutes": order.actual_minutes,
            "predicted_minutes": order.eta_minutes,
            "courier": {"id": order.courier_id, "name": order.courier_name},
            "verified_by": "QR proof-of-delivery",
        }
    }


@router.delete("/{order_ref}", status_code=204)
def delete_order(
    order_ref: str,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.admin_user),
):
    order = orders_service.find_order(db, order_ref)
    db.delete(order)
    db.commit()
    return Response(status_code=204)
