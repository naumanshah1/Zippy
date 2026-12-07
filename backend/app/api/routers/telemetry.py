"""Authenticated IoT telemetry ingestion."""
from __future__ import annotations

import secrets

from fastapi import APIRouter, Depends, Header, Request
from sqlalchemy.orm import Session

from app.api import deps
from app.core.errors import AuthError, ForbiddenError
from app.core.ratelimit import telemetry_limiter
from app.db import utcnow
from app.models import Courier, Device, User
from app.schemas import TelemetryIn
from app.services import telemetry

router = APIRouter(prefix="/api/telemetry", tags=["telemetry"])


@router.post("", status_code=201)
def ingest(
    payload: TelemetryIn,
    request: Request,
    x_device_key: str | None = Header(default=None),
    db: Session = Depends(deps.get_db),
    viewer: User | None = Depends(deps.current_user_optional),
):
    telemetry_limiter.check(f"telemetry:{deps.client_ip(request)}")
    courier_id = ""
    if viewer is not None and viewer.role == "COURIER":
        courier = db.query(Courier).filter(Courier.user_id == viewer.id).first()
        if courier is None:
            raise ForbiddenError("No courier profile is linked to this account.")
        courier_id = courier.id
    elif viewer is not None and viewer.role in deps.STAFF_ROLES:
        courier_id = ""
    else:
        device = db.query(Device).filter(Device.device_key == x_device_key, Device.is_active.is_(True)).first() if x_device_key else None
        if device is None:
            raise AuthError("Telemetry requires a courier session or a registered device key.", code="device_unauthenticated")
        courier_id = device.courier_id
        if not payload.device_id:
            payload.device_id = device.device_key
        device.last_seen_at = utcnow()

    event, duplicate = telemetry.ingest(
        db,
        courier_id=courier_id,
        order_ref=payload.order_ref,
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
    return {"accepted": True, "duplicate": duplicate, "event": telemetry.serialise(event)}


@router.get("/{order_ref}")
def history(
    order_ref: str,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    from app.services import orders as orders_service

    order = orders_service.find_order(db, order_ref)
    return {
        "order_id": order.id,
        "latest": telemetry.serialise(telemetry.latest_for_order(db, order.id))
        if telemetry.latest_for_order(db, order.id)
        else None,
        "path": [telemetry.serialise(point) for point in telemetry.path_for_order(db, order.id)],
    }


@router.post("/purge")
def purge(
    days: int = 30,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.admin_user),
):
    deleted = telemetry.purge(db, days=days)
    return {"deleted": deleted, "older_than_days": days}


@router.post("/devices", status_code=201)
def register_device(
    payload: dict,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.admin_user),
):
    label = str(payload.get("label", "Courier device"))[:120]
    courier_id = str(payload.get("courier_id", ""))[:24]
    device_key = payload.get("device_key") or f"zip_{secrets.token_urlsafe(24)}"
    device = Device(device_key=device_key, label=label, courier_id=courier_id, kind=str(payload.get("kind", "mobile")))
    db.add(device)
    db.commit()
    db.refresh(device)
    return {"id": device.id, "device_key": device_key, "label": device.label, "courier_id": device.courier_id}


@router.get("/devices")
def list_devices(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    rows = db.query(Device).order_by(Device.id.desc()).all()
    return {
        "devices": [
            {
                "id": row.id,
                "label": row.label,
                "kind": row.kind,
                "courier_id": row.courier_id,
                "is_active": row.is_active,
                "last_seen_at": row.last_seen_at.isoformat() + "Z" if row.last_seen_at else None,
            }
            for row in rows
        ]
    }
