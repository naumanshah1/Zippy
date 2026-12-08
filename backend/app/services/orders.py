"""Order creation, courier assignment and API serialization."""
from __future__ import annotations

import secrets
from datetime import UTC, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import or_
from sqlalchemy.orm import Session, selectinload

from app.core.errors import ConflictError, NotFoundError, ValidationError
from app.db import iso, utcnow
from app.ml.engine import get_engine
from app.models import Courier, Order, OrderEvent, Store, TelemetryEvent, User
from app.services import catalog, inventory, lifecycle, notifications, pricing, qr, settings_store

IST = timezone(timedelta(hours=5, minutes=30))


def assign_courier(
    db: Session,
    order: Order,
    courier_id: str | None = None,
    *,
    actor: User | None = None,
    note: str = "",
) -> Courier:
    if courier_id:
        row = db.get(Courier, courier_id)
        if row is None or not row.is_active:
            raise NotFoundError("That courier is not available.")
    else:
        chosen = catalog.pick_courier(db, vehicle_type=order.vehicle_type)
        row = db.get(Courier, chosen["id"])
        if row is None:
            raise NotFoundError("No courier is available right now.")

    order.courier_id = row.id
    order.courier_name = row.name
    order.courier_age = row.age
    order.courier_rating = row.rating
    order.vehicle_condition = row.vehicle_condition
    order.vehicle_type = row.vehicle_type
    db.commit()
    db.refresh(order)
    lifecycle.stamp_event(
        db,
        order,
        action="courier_assigned",
        actor=actor,
        note=note or f"Assigned to {row.name} ({row.id})",
        detail={"courier_id": row.id, "courier_name": row.name},
    )
    notifications.notify_order(
        db,
        order,
        "courier_assigned",
        subject=f"Courier assigned to {order.code}",
        body=f"{row.name} ({row.vehicle_type}) will pick up your order. Predicted ETA {order.eta_minutes:.0f} min.",
        channels=("in_app",),
    )
    return row


def build_order(
    db: Session,
    *,
    items: list[dict[str, Any]],
    zone: dict[str, Any],
    traffic_density: str,
    weather: str,
    vehicle_type: str,
    festival: bool,
    multiple_deliveries: int,
    customer: dict[str, Any],
    courier: dict[str, Any],
    user: User | None = None,
    created_at: datetime | None = None,
    payment_method: str = "COD",
    store: Store | None = None,
) -> Order:
    quote = pricing.quote_cart(db, items, zone, store_id=store.id if store else None)
    now = created_at or utcnow()
    now_ist = now.replace(tzinfo=UTC).astimezone(IST)
    festival_active = bool(festival or settings_store.get_value(db, "ops.festival_mode"))
    sla_buffer = int(settings_store.get_value(db, "ops.sla_buffer_minutes") or 0)

    pickup_lat = store.lat if store is not None else zone["hub_lat"]
    pickup_lon = store.lon if store is not None else zone["hub_lon"]
    features = {
        "courier_age": courier["age"],
        "courier_rating": courier["rating"],
        "pickup_lat": pickup_lat,
        "pickup_lon": pickup_lon,
        "dropoff_lat": zone["lat"],
        "dropoff_lon": zone["lon"],
        "order_date": now_ist.strftime("%Y-%m-%d"),
        "order_time": now_ist.strftime("%H:%M"),
        "pickup_time": (now_ist + timedelta(minutes=quote.prep_time_min)).strftime("%H:%M"),
        "weather": weather,
        "traffic_density": traffic_density,
        "vehicle_condition": courier["vehicle_condition"],
        "order_type": quote.order_type,
        "vehicle_type": vehicle_type,
        "multiple_deliveries": multiple_deliveries,
        "festival": int(festival_active),
        "city_type": zone["city_type"],
        "prep_time_min": quote.prep_time_min,
    }
    prediction = get_engine().predict(features, sla_minutes=int(zone["sla_minutes"]) + sla_buffer)

    order = Order(
        id=f"ZPY{secrets.token_hex(5).upper()}",
        code=f"ZPY-{now_ist.strftime('%y%m%d')}-{secrets.token_hex(2).upper()}",
        status="PRE_DELIVERY",
        user_id=user.id if user else None,
        customer_name=customer.get("name") or "Guest Customer",
        customer_phone=customer.get("phone") or "",
        address=customer.get("address") or f"{zone['name']}, Bengaluru",
        notes=customer.get("notes") or "",
        store_id=store.id if store else "",
        store_name=store.name if store else "Zippy Express",
        zone_id=zone["id"],
        zone_name=zone["name"],
        city_type=zone["city_type"],
        pickup_label=store.name if store else zone["hub"],
        pickup_lat=pickup_lat,
        pickup_lon=pickup_lon,
        dropoff_lat=zone["lat"],
        dropoff_lon=zone["lon"],
        items=quote.items,
        item_count=quote.item_count,
        subtotal=quote.subtotal,
        discount=quote.discount,
        offer_code=quote.offer_code,
        delivery_fee=quote.delivery_fee,
        tax=quote.tax,
        total=quote.total,
        weight_g=quote.weight_g,
        order_type=quote.order_type,
        prep_time_min=quote.prep_time_min,
        traffic_density=traffic_density,
        weather=weather,
        vehicle_type=vehicle_type,
        festival=int(festival_active),
        multiple_deliveries=multiple_deliveries,
        courier_id=courier["id"],
        courier_name=courier["name"],
        courier_age=courier["age"],
        courier_rating=courier["rating"],
        vehicle_condition=courier["vehicle_condition"],
        eta_minutes=prediction["eta_minutes"],
        distance_km=prediction["distance_km"],
        confidence_low=prediction["confidence_low"],
        confidence_high=prediction["confidence_high"],
        sla_minutes=prediction["sla_minutes"],
        delay_risk=prediction["delay_risk"],
        risk_level=prediction["risk_level"],
        risk_probability=prediction["risk_probability"],
        risk_summary=prediction["summary"],
        factors=prediction["factors"],
        model_name=prediction.get("model") or "",
        model_version=prediction.get("model_version") or "",
        features=features,
        payment_method=payment_method,
        payment_status="pending" if payment_method == "ONLINE" else "cod_pending",
        created_at=now,
    )
    db.add(order)
    db.flush()
    inventory.reserve_for_order(db, quote.items, order.id, actor=user)
    qr.ensure_credential(db, order, commit=False)
    db.add(
        OrderEvent(
            order_id=order.id,
            from_status="",
            to_status="PRE_DELIVERY",
            action="order_created",
            actor_id=user.id if user else None,
            actor_role=user.role if user else "CUSTOMER",
            source="storefront",
            note=f"{quote.item_count} item(s) for {zone['name']}",
            detail={
                "total": quote.total,
                "payment_method": payment_method,
                "store_id": order.store_id,
                "discount": quote.discount,
            },
        )
    )
    db.commit()
    db.refresh(order)
    return order


def resolve_store(db: Session, store_id: str) -> Store:
    store = db.get(Store, store_id)
    if store is None or store.status != "APPROVED":
        raise NotFoundError("That store is not available on Zippy yet.")
    if not store.is_accepting_orders or store.temporarily_closed:
        raise ConflictError("This store has paused new orders. Try again shortly.", code="store_closed")
    return store


def create_order(db: Session, request: Any, user: User | None) -> Order:
    zone = catalog.get_zone(db, request.zone_id)
    items = [item.model_dump() for item in request.items]
    store = None
    store_id = (getattr(request, "store_id", "") or "").strip()
    if store_id:
        store = resolve_store(db, store_id)
        from app.models import Product

        for item in items:
            row = db.get(Product, item["product_id"])
            if row is None or row.store_id != store.id:
                raise ValidationError("Every item in the cart must come from the selected store.")
    courier = catalog.pick_courier(db, vehicle_type=request.vehicle_type)
    order = build_order(
        db,
        items=items,
        zone=zone,
        traffic_density=request.traffic_density,
        weather=request.weather,
        vehicle_type=request.vehicle_type,
        festival=request.festival,
        multiple_deliveries=request.multiple_deliveries,
        customer={
            "name": request.customer_name or (user.name if user else "Guest Customer"),
            "phone": request.customer_phone,
            "address": request.address,
            "notes": getattr(request, "delivery_instructions", "") or request.notes,
        },
        courier=courier,
        user=user,
        payment_method=request.payment_method,
        store=store,
    )
    notifications.notify_order(
        db,
        order,
        "order_confirmed",
        subject=f"Zippy order {order.code} confirmed",
        body=(
            f"Your order of ₹{order.total:.2f} is confirmed for {order.zone_name}. "
            f"Predicted delivery in {order.eta_minutes:.0f} minutes."
        ),
        email=getattr(request, "customer_email", "") or (user.email if user else ""),
        channels=("in_app", "email", "sms"),
    )
    lifecycle.stamp_event(
        db,
        order,
        action="order_validated",
        note="Pricing, stock and zone validated server-side",
        source="system",
        detail={"subtotal": order.subtotal, "delivery_fee": order.delivery_fee, "tax": order.tax},
    )
    return order


def find_order(db: Session, order_ref: str) -> Order:
    order = (
        db.query(Order)
        .options(selectinload(Order.exceptions), selectinload(Order.events), selectinload(Order.qr_credential))
        .filter(or_(Order.id == order_ref, Order.code == order_ref))
        .first()
    )
    if order is None:
        raise NotFoundError("We could not find an order with that reference.")
    return order


def order_query(db: Session):
    return db.query(Order).options(
        selectinload(Order.exceptions),
        selectinload(Order.qr_credential),
        selectinload(Order.events),
    )


def elapsed_minutes(order: Order) -> float | None:
    if order.status == "CANCELLED" and order.cancelled_at is None:
        return None
    end = order.completed_at or order.cancelled_at or utcnow()
    return round(max(0.0, (end - order.created_at).total_seconds() / 60), 1)


def _mask_phone(phone: str) -> str:
    digits = "".join(char for char in phone if char.isdigit())
    if len(digits) < 4:
        return phone
    return f"{phone[:4]}••••{digits[-3:]}"


def serialize_order(
    order: Order,
    *,
    include_qr: bool = False,
    include_events: bool = False,
    public_view: bool = False,
    latest_position: TelemetryEvent | None = None,
    tracking_path: list[TelemetryEvent] | None = None,
) -> dict[str, Any]:
    credential = order.qr_credential
    # The pass is a bearer credential: it is only ever returned to the owning
    # customer, the assigned courier or staff — never to a public viewer.
    reveal_qr = include_qr or not public_view
    qr_payload = qr.payload_for(order, credential) if (credential and reveal_qr) else ""
    payload: dict[str, Any] = {
        "id": order.id,
        "code": order.code,
        "status": order.status,
        "status_label": lifecycle.STATUS_LABELS.get(order.status, order.status),
        "customer": {
            "name": order.customer_name,
            "phone": _mask_phone(order.customer_phone) if public_view else order.customer_phone,
            "address": order.address,
            "notes": "" if public_view else order.notes,
        },
        "zone": {"id": order.zone_id, "name": order.zone_name, "city_type": order.city_type},
        "store": {
            "id": order.store_id,
            "name": order.store_name or "Zippy Express",
        },
        "pickup": {"label": order.pickup_label, "lat": order.pickup_lat, "lon": order.pickup_lon},
        "dropoff": {"lat": order.dropoff_lat, "lon": order.dropoff_lon},
        "items": order.items or [],
        "item_count": order.item_count,
        "subtotal": order.subtotal,
        "weight_g": order.weight_g,
        "order_type": order.order_type,
        "prep_time_min": order.prep_time_min,
        "pricing": {
            "subtotal": order.subtotal,
            "discount": order.discount or 0,
            "offer_code": order.offer_code or "",
            "delivery_fee": order.delivery_fee,
            "tax": order.tax,
            "total": order.total,
            "currency": "INR",
        },
        "payment": {"method": order.payment_method, "status": order.payment_status},
        "conditions": {
            "traffic_density": order.traffic_density,
            "weather": order.weather,
            "vehicle_type": order.vehicle_type,
            "festival": bool(order.festival),
            "multiple_deliveries": order.multiple_deliveries,
        },
        "courier": {
            "id": order.courier_id,
            "name": order.courier_name,
            "age": order.courier_age,
            "rating": order.courier_rating,
            "vehicle_condition": order.vehicle_condition,
            "vehicle_type": order.vehicle_type,
        },
        "prediction": {
            "eta_minutes": order.eta_minutes,
            "distance_km": order.distance_km,
            "confidence_low": order.confidence_low,
            "confidence_high": order.confidence_high,
            "sla_minutes": order.sla_minutes,
            "delay_risk": bool(order.delay_risk),
            "risk_level": order.risk_level,
            "risk_probability": order.risk_probability,
            "summary": order.risk_summary,
            "factors": order.factors or [],
            "model": order.model_name,
            "model_version": order.model_version,
        },
        "timeline": {
            "created_at": iso(order.created_at),
            "dispatched_at": iso(order.dispatched_at),
            "completed_at": iso(order.completed_at),
            "cancelled_at": iso(order.cancelled_at),
        },
        "elapsed_minutes": elapsed_minutes(order),
        "actual_minutes": order.actual_minutes,
        "sla_met": order.sla_met,
        "feedback": {
            "rating": order.customer_rating,
            "comment": order.customer_feedback,
        },
        "exceptions": [
            {
                "id": log.id,
                "reason": log.reason,
                "note": log.note,
                "actor_role": log.actor_role,
                "resolved": log.resolved,
                "created_at": iso(log.created_at),
            }
            for log in (order.exceptions or [])
        ],
        "qr": {
            "payload": qr_payload,
            "status": "used" if credential and credential.used_at else "active" if credential else "missing",
            "expires_at": iso(credential.expires_at) if credential else None,
        },
        "tracking": {
            "latest": _position(latest_position),
            "path": [_position(point) for point in (tracking_path or [])],
            "source": "courier_app" if latest_position else "none",
        },
    }
    if include_qr:
        payload["qr"]["image"] = _qr_image(qr_payload) if qr_payload else ""
        payload["qr"]["share_url"] = f"/track/{order.code}"
    if include_events:
        payload["events"] = [_event(event) for event in (order.events or [])]
    if order.user_id:
        payload["customer"]["account"] = True
    return payload


def _position(point: TelemetryEvent | None) -> dict[str, Any] | None:
    if point is None:
        return None
    return {
        "lat": point.lat,
        "lon": point.lon,
        "speed_kph": point.speed_kph,
        "heading": point.heading,
        "battery_pct": point.battery_pct,
        "source": point.source,
        "recorded_at": iso(point.recorded_at),
        "simulated": point.source != "gps",
    }


def _event(event: OrderEvent) -> dict[str, Any]:
    return {
        "id": event.id,
        "from_status": event.from_status,
        "to_status": event.to_status,
        "action": event.action,
        "actor_role": event.actor_role,
        "source": event.source,
        "note": event.note,
        "detail": event.detail,
        "created_at": iso(event.created_at),
    }


def _qr_image(payload: str) -> str:
    import base64
    import io

    import qrcode

    code = qrcode.QRCode(version=None, error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=9, border=2)
    code.add_data(payload)
    code.make(fit=True)
    image = code.make_image(fill_color="#0f172a", back_color="#ffffff")
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")


def cancel_order(db: Session, order: Order, *, reason: str, actor: User | None = None) -> Order:
    if order.status == "COMPLETED":
        raise ConflictError("A completed delivery cannot be cancelled.")
    lifecycle.transition(
        db,
        order,
        "CANCELLED",
        actor=actor,
        action="order_cancelled",
        note=reason,
        values={"cancelled_at": utcnow(), "cancel_reason": reason[:200]},
    )
    return order
