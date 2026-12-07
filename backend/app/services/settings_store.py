"""Operational settings persisted in the database (admin editable)."""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.models import Setting

DEFAULTS: dict[str, dict[str, Any]] = {
    "ops.auto_assign_courier": {"value": True, "description": "Assign the least-loaded courier on order creation"},
    "ops.festival_mode": {"value": False, "description": "Apply festival demand uplift to new ETAs"},
    "ops.sla_buffer_minutes": {"value": 0, "description": "Extra minutes added to every zone SLA"},
    "ops.qr_ttl_hours": {"value": 72, "description": "Proof-of-delivery QR lifetime"},
    "ops.telemetry_retention_days": {"value": 30, "description": "Telemetry history retention"},
    "ops.email_notifications": {"value": True, "description": "Send transactional email when configured"},
    "ops.sms_notifications": {"value": True, "description": "Send SMS when configured"},
    "finance.tax_rate": {"value": 0.05, "description": "GST applied to the item subtotal"},
    "finance.free_delivery_threshold": {"value": 499, "description": "Subtotal above which delivery is free"},
}


def get_value(db: Session, key: str) -> Any:
    row = db.get(Setting, key)
    if row is not None and isinstance(row.value, dict) and "value" in row.value:
        return row.value["value"]
    return DEFAULTS.get(key, {}).get("value")


def all_settings(db: Session) -> list[dict[str, Any]]:
    rows = {row.key: row for row in db.query(Setting).all()}
    result = []
    for key, default in DEFAULTS.items():
        row = rows.get(key)
        result.append(
            {
                "key": key,
                "value": row.value.get("value") if row else default["value"],
                "description": (row.description if row and row.description else default["description"]),
                "updated_at": row.updated_at.isoformat() if row and row.updated_at else None,
            }
        )
    return result


def set_value(db: Session, key: str, value: Any, *, updated_by: int | None = None) -> Setting:
    row = db.get(Setting, key)
    description = DEFAULTS.get(key, {}).get("description", "")
    if row is None:
        row = Setting(key=key, value={"value": value}, description=description, updated_by=updated_by)
        db.add(row)
    else:
        row.value = {"value": value}
        row.updated_by = updated_by
    db.commit()
    db.refresh(row)
    return row
