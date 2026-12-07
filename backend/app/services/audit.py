"""Append-only audit trail for privileged and security-relevant actions."""
from __future__ import annotations

from typing import Any

from fastapi import Request
from sqlalchemy.orm import Session

from app.models import AuditLog, User


def record(
    db: Session,
    *,
    action: str,
    actor: User | None = None,
    entity_type: str = "",
    entity_id: str = "",
    request: Request | None = None,
    detail: dict[str, Any] | None = None,
    commit: bool = True,
) -> AuditLog:
    entry = AuditLog(
        actor_id=actor.id if actor else None,
        actor_role=actor.role if actor else "SYSTEM",
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        ip_address=(request.client.host if request and request.client else ""),
        user_agent=(request.headers.get("user-agent", "")[:240] if request else ""),
        detail=detail or {},
    )
    db.add(entry)
    if commit:
        db.commit()
    return entry
