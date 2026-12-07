"""IoT telemetry ingestion with validation, dedupe and retention."""
from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import NotFoundError, ValidationError
from app.db import utcnow
from app.models import Device, Order, TelemetryEvent, User

VALID_SOURCES = {"gps", "network", "simulated", "device"}


def _parse_timestamp(raw: str | datetime | None) -> datetime:
    if raw is None:
        return utcnow()
    if isinstance(raw, datetime):
        stamp = raw
    else:
        try:
            stamp = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        except ValueError as exc:
            raise ValidationError("recorded_at must be an ISO-8601 timestamp.") from exc
    if stamp.tzinfo is not None:
        stamp = stamp.astimezone(UTC).replace(tzinfo=None)
    now = utcnow()
    if stamp > now + timedelta(minutes=5):
        raise ValidationError("recorded_at cannot be in the future.")
    if stamp < now - timedelta(days=7):
        raise ValidationError("recorded_at is too old to accept.")
    return stamp


def ingest(
    db: Session,
    *,
    courier_id: str,
    order_ref: str | None,
    lat: float,
    lon: float,
    recorded_at: str | datetime | None,
    device_id: str = "",
    speed_kph: float | None = None,
    heading: float | None = None,
    battery_pct: int | None = None,
    accuracy_m: float | None = None,
    source: str = "courier_app",
    event_key: str | None = None,
    actor: User | None = None,
) -> tuple[TelemetryEvent, bool]:
    if not -90 <= lat <= 90 or not -180 <= lon <= 180:
        raise ValidationError("Coordinates are outside the valid range.")
    if source not in VALID_SOURCES and source != "courier_app":
        raise ValidationError("Unsupported telemetry source.")
    stamp = _parse_timestamp(recorded_at)
    order = None
    if order_ref:
        order = db.query(Order).filter(or_(Order.id == order_ref, Order.code == order_ref)).first()
        if order is None:
            raise NotFoundError("Order not found for this telemetry reading.")
        if order.courier_id and order.courier_id != courier_id:
            raise ValidationError("This order is assigned to a different courier.")
        if actor is not None and actor.role == "COURIER" and order.courier_id != courier_id:
            raise ValidationError("You can only report telemetry for your assigned orders.")

    if event_key:
        existing = db.query(TelemetryEvent).filter(TelemetryEvent.event_key == event_key).first()
        if existing is not None:
            return existing, True
    else:
        event_key = f"{device_id or courier_id}:{stamp.isoformat()}:{round(lat, 5)}:{round(lon, 5)}"

    event = TelemetryEvent(
        order_id=order.id if order else None,
        courier_id=courier_id,
        device_id=device_id,
        lat=float(lat),
        lon=float(lon),
        accuracy_m=accuracy_m,
        speed_kph=speed_kph,
        heading=heading,
        battery_pct=battery_pct,
        source=source,
        event_key=event_key,
        recorded_at=stamp,
        received_at=utcnow(),
    )
    db.add(event)
    if device_id:
        device = db.query(Device).filter(Device.device_key == device_id).first()
        if device is not None:
            device.last_seen_at = utcnow()
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.query(TelemetryEvent).filter(TelemetryEvent.event_key == event_key).first()
        if existing is None:
            raise
        return existing, True
    db.refresh(event)
    return event, False


def latest_for_order(db: Session, order_id: str) -> TelemetryEvent | None:
    return (
        db.query(TelemetryEvent)
        .filter(TelemetryEvent.order_id == order_id)
        .order_by(TelemetryEvent.recorded_at.desc())
        .first()
    )


def path_for_order(db: Session, order_id: str, limit: int = 60) -> list[TelemetryEvent]:
    rows = (
        db.query(TelemetryEvent)
        .filter(TelemetryEvent.order_id == order_id)
        .order_by(TelemetryEvent.recorded_at.desc())
        .limit(limit)
        .all()
    )
    return list(reversed(rows))


def latest_positions(db: Session, order_ids: list[str]) -> dict[str, TelemetryEvent]:
    if not order_ids:
        return {}
    rows = (
        db.query(TelemetryEvent)
        .filter(TelemetryEvent.order_id.in_(order_ids))
        .order_by(TelemetryEvent.recorded_at.desc())
        .all()
    )
    latest: dict[str, TelemetryEvent] = {}
    for row in rows:
        if row.order_id and row.order_id not in latest:
            latest[row.order_id] = row
    return latest


def serialise(event: TelemetryEvent) -> dict[str, Any]:
    return {
        "id": event.id,
        "order_id": event.order_id,
        "courier_id": event.courier_id,
        "device_id": event.device_id,
        "lat": event.lat,
        "lon": event.lon,
        "speed_kph": event.speed_kph,
        "heading": event.heading,
        "battery_pct": event.battery_pct,
        "accuracy_m": event.accuracy_m,
        "source": event.source,
        "simulated": event.source != "gps",
        "recorded_at": event.recorded_at.isoformat() + "Z",
        "received_at": event.received_at.isoformat() + "Z",
    }


def purge(db: Session, *, days: int | None = None) -> int:
    cutoff = utcnow() - timedelta(days=days or 30)
    deleted = db.query(TelemetryEvent).filter(TelemetryEvent.recorded_at < cutoff).delete()
    db.commit()
    return int(deleted)
