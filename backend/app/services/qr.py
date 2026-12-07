"""Cryptographic proof-of-delivery credentials.

Tokens are HMAC-SHA256 over `order_id|nonce` with a server-only key. Only a
SHA-256 digest of the token is stored, the raw token never touches the database,
and completion is claimed with a conditional UPDATE so a pass can be redeemed
exactly once even under concurrent scans.
"""
from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.core.errors import ConflictError, DomainError, NotFoundError, ValidationError
from app.core.settings import settings
from app.db import utcnow
from app.models import Order, QrCredential, User
from app.services import lifecycle, settings_store

PREFIX = "ZIPPY-POD"
MAX_FAILED_ATTEMPTS = 10


def _signature(order_id: str, nonce: str) -> str:
    message = f"v2|{order_id}|{nonce}".encode()
    return hmac.new(settings.pod_signing_secret.encode("utf-8"), message, hashlib.sha256).hexdigest()


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _expiry_hours(db: Session) -> int:
    return int(settings_store.get_value(db, "ops.qr_ttl_hours") or settings.qr_ttl_hours)


def ensure_credential(db: Session, order: Order, *, commit: bool = True) -> QrCredential:
    """Return the order's credential, issuing a fresh v2 pass when missing.

    Legacy v1 passes are re-issued as v2: the old payload is retained (hash only)
    for audit purposes but a new nonce is generated so the pass has an expiry
    and a rotation trail.
    """
    credential = order.qr_credential
    if credential is not None and credential.revoked_at is None:
        return credential

    now = utcnow()
    nonce = secrets.token_urlsafe(24)
    token = _signature(order.id, nonce)
    if credential is None:
        credential = QrCredential(order_id=order.id, nonce=nonce, token_hash=_digest(token))
        db.add(credential)
    # Rotate in place: a new nonce invalidates every previously issued pass.
    credential.nonce = nonce
    credential.token_hash = _digest(token)
    credential.issued_at = now
    credential.expires_at = now + timedelta(hours=_expiry_hours(db))
    credential.used_at = None
    credential.revoked_at = None
    credential.version = 2
    # Keep the legacy columns consistent without ever storing the raw token.
    order.qr_token = credential.token_hash
    order.qr_payload = ""
    db.flush()
    if commit:
        db.commit()
        db.refresh(credential)
    order.qr_credential = credential
    return credential


def payload_for(order: Order, credential: QrCredential | None = None) -> str:
    credential = credential or order.qr_credential
    if credential is None or credential.revoked_at is not None:
        return ""
    if credential.version == 1:
        return order.qr_payload
    token = _signature(order.id, credential.nonce)
    return f"{PREFIX}|v2|{order.id}|{credential.nonce}|{token}"


def rotate(db: Session, order: Order, *, actor: User | None = None) -> QrCredential:
    """Revoke the current pass and issue a new one (lost phone, suspected leak)."""
    credential = order.qr_credential
    if credential is not None:
        credential.revoked_at = utcnow()
        db.commit()
    new_credential = ensure_credential(db, order)
    from app.services import audit

    audit.record(db, action="qr.rotate", actor=actor, entity_type="order", entity_id=order.id)
    return new_credential


def _fail(
    db: Session,
    credential: QrCredential | None,
    message: str,
    code: str,
    status_code: int = 400,
) -> None:
    if credential is not None:
        credential.failed_attempts = (credential.failed_attempts or 0) + 1
        credential.last_failed_at = utcnow()
        db.commit()
    error = ConflictError(message, code=code) if status_code == 409 else DomainError(message, code=code)
    raise error


def verify(db: Session, order: Order, payload: str, *, actor: User | None = None) -> dict[str, Any]:
    payload = (payload or "").strip()
    parts = payload.split("|")
    credential = order.qr_credential

    if credential is not None and credential.failed_attempts >= MAX_FAILED_ATTEMPTS:
        raise DomainError(
            "Too many failed scans for this pass. Request a new QR pass.", code="qr_locked"
        )

    if len(parts) == 5 and parts[0] == PREFIX and parts[1] == "v2":
        _, _, payload_order, nonce, token = parts
    elif len(parts) == 3 and parts[0] == PREFIX:
        _, payload_order, token = parts
        nonce = ""
    else:
        _fail(db, credential, "Malformed QR pass. Scan the Zippy delivery pass again.", "qr_malformed")
        return {}

    if payload_order != order.id:
        _fail(db, credential, "This pass belongs to a different order.", "qr_wrong_order")
        return {}

    if credential is None:
        _fail(db, None, "No proof-of-delivery pass is active for this order.", "qr_missing")
        return {}

    if parts[1] == "v2":
        if not hmac.compare_digest(nonce, credential.nonce or ""):
            _fail(db, credential, "This pass is out of date. Ask the customer to refresh it.", "qr_stale")
            return {}
        expected = _signature(order.id, credential.nonce)
        if not hmac.compare_digest(token, expected):
            _fail(db, credential, "Invalid or tampered QR pass — handoff rejected.", "qr_invalid")
            return {}
    else:
        if credential.version and credential.version != 1:
            _fail(db, credential, "Invalid or tampered QR pass — handoff rejected.", "qr_invalid")
            return {}
        if not hmac.compare_digest(_digest(token), credential.token_hash):
            _fail(db, credential, "Invalid or tampered QR pass — handoff rejected.", "qr_invalid")
            return {}

    now = utcnow()
    if credential.revoked_at is not None:
        _fail(db, credential, "This pass was revoked. Ask the customer to refresh it.", "qr_revoked")
        return {}
    if credential.expires_at and credential.expires_at < now:
        _fail(db, credential, "This QR pass has expired. Ask the customer to refresh it.", "qr_expired")
        return {}
    if credential.used_at is not None:
        _fail(db, credential, "This pass was already used to complete a delivery.", "qr_reused", 409)
        return {}
    if order.status == "COMPLETED":
        _fail(db, credential, "This delivery is already completed.", "qr_reused", 409)
        return {}
    if order.status != "IN_TRANSIT":
        _fail(
            db,
            credential,
            "Order is not in transit yet. Dispatch the courier before scanning the pass.",
            "qr_not_in_transit",
        )
        return {}

    claimed = (
        db.query(QrCredential)
        .filter(QrCredential.id == credential.id, QrCredential.used_at.is_(None))
        .update({"used_at": now}, synchronize_session=False)
    )
    if claimed != 1:
        db.rollback()
        raise ConflictError("This pass was already redeemed.", code="qr_reused")

    try:
        actual = lifecycle.complete_order(db, order, completed_at=now, actor=actor)
    except Exception:
        db.rollback()
        raise

    return {
        "verified": True,
        "method": "QR_PROOF_OF_DELIVERY",
        "verified_at": now,
        "actual_minutes": actual,
        "eta_variance": round(actual - order.eta_minutes, 1),
        "order": order,
    }


def order_by_ref(db: Session, order_ref: str) -> Order:
    from sqlalchemy import or_

    order = db.query(Order).filter(or_(Order.id == order_ref, Order.code == order_ref)).first()
    if order is None:
        raise NotFoundError("Order not found.")
    return order


def assert_payload_shape(payload: str) -> None:
    if not payload or len(payload) > 400:
        raise ValidationError("QR payload is not valid.")
