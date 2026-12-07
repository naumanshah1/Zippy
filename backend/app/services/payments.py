"""Payment provider abstraction with a Razorpay implementation.

Online payment is only enabled when `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`
are configured. Orders default to cash-on-delivery, so the platform keeps
working with no payment credentials. An order is never marked paid from a
frontend callback: only a verified webhook signature does that.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import secrets
from typing import Any

from sqlalchemy.orm import Session

from app.core.errors import DomainError, IntegrationUnavailableError, ValidationError
from app.core.settings import settings
from app.db import utcnow
from app.models import Order, Payment, User
from app.services import audit, notifications

logger = logging.getLogger("zippy.payments")
RAZORPAY_API = "https://api.razorpay.com/v1"


def status() -> dict[str, Any]:
    return {
        "online_payments": {
            "configured": settings.payments_configured,
            "provider": "razorpay" if settings.payments_configured else "not configured",
            "currency": settings.payment_currency,
            "mode": "live" if settings.payments_configured else "disabled",
        },
        "webhook_configured": bool(settings.razorpay_webhook_secret),
    }


def _auth_header() -> str:
    raw = f"{settings.razorpay_key_id}:{settings.razorpay_key_secret}".encode()
    return "Basic " + base64.b64encode(raw).decode("ascii")


def create_intent(db: Session, order: Order, *, actor: User | None = None) -> Payment:
    if not settings.payments_configured:
        raise IntegrationUnavailableError(
            "Online payments are not enabled on this deployment. Choose cash on delivery, "
            "or add Razorpay credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET)."
        )
    idempotency_key = f"{order.id}:{order.total:.2f}"
    existing = db.query(Payment).filter(Payment.idempotency_key == idempotency_key).first()
    if existing is not None and existing.status in {"created", "paid"}:
        return existing

    import httpx

    try:
        response = httpx.post(
            f"{RAZORPAY_API}/orders",
            auth=(settings.razorpay_key_id, settings.razorpay_key_secret),
            json={
                "amount": int(round(order.total * 100)),
                "currency": settings.payment_currency,
                "receipt": order.code,
                "notes": {"zippy_order_id": order.id},
            },
            timeout=15,
        )
        response.raise_for_status()
        payload = response.json()
    except Exception as exc:
        logger.warning("razorpay intent failed: %s", exc)
        raise IntegrationUnavailableError(
            "The payment provider is unavailable right now. Please retry or choose cash on delivery."
        ) from exc

    payment = Payment(
        order_id=order.id,
        provider="razorpay",
        provider_order_id=payload.get("id", ""),
        idempotency_key=idempotency_key,
        amount=order.total,
        currency=settings.payment_currency,
        status="created",
        raw={"provider_order": payload},
    )
    order.payment_method = "ONLINE"
    order.payment_status = "pending"
    db.add(payment)
    db.commit()
    db.refresh(payment)
    audit.record(
        db, action="payment.intent_created", actor=actor, entity_type="order", entity_id=order.id
    )
    return payment


def checkout_payload(payment: Payment, order: Order) -> dict[str, Any]:
    return {
        "provider": "razorpay",
        "key_id": settings.razorpay_key_id,
        "provider_order_id": payment.provider_order_id,
        "amount": int(round(payment.amount * 100)),
        "currency": payment.currency,
        "order_code": order.code,
        "customer": {"name": order.customer_name, "contact": order.customer_phone},
    }


def verify_payment_signature(*, provider_order_id: str, payment_id: str, signature: str) -> bool:
    if not settings.razorpay_key_secret:
        return False
    message = f"{provider_order_id}|{payment_id}".encode()
    expected = hmac.new(
        settings.razorpay_key_secret.encode("utf-8"), message, hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(expected, signature or "")


def handle_webhook(db: Session, raw_body: bytes, signature: str) -> dict[str, Any]:
    if not settings.razorpay_webhook_secret:
        raise IntegrationUnavailableError("The payment webhook is not configured on this deployment.")
    expected = hmac.new(
        settings.razorpay_webhook_secret.encode("utf-8"), raw_body, hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(expected, signature or ""):
        raise DomainError("Invalid webhook signature.", code="invalid_signature")

    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValidationError("Malformed webhook payload.") from exc

    event = payload.get("event", "")
    entity = (payload.get("payload") or {}).get("payment", {}).get("entity", {}) or {}
    provider_order_id = entity.get("order_id", "")
    provider_payment_id = entity.get("id", "")
    payment = db.query(Payment).filter(Payment.provider_order_id == provider_order_id).first()

    if payment is None:
        logger.warning("webhook for unknown payment order %s", provider_order_id)
        return {"received": True, "handled": False}

    order = db.get(Order, payment.order_id)
    if order is None:
        return {"received": True, "handled": False}

    if event in {"payment.captured", "order.paid"}:
        if payment.status == "paid":
            return {"received": True, "handled": True, "duplicate": True}
        payment.status = "paid"
        payment.provider_payment_id = provider_payment_id
        payment.verified_at = utcnow()
        payment.raw = {**payment.raw, "webhook": payload}
        order.payment_status = "paid"
        db.commit()
        audit.record(
            db,
            action="payment.captured",
            entity_type="order",
            entity_id=order.id,
            detail={"payment_id": provider_payment_id, "amount": payment.amount},
        )
        notifications.notify_order(
            db,
            order,
            "payment_received",
            subject=f"Payment received for {order.code}",
            body=f"We received ₹{payment.amount:.2f} for order {order.code}.",
            channels=("in_app",),
        )
        return {"received": True, "handled": True}

    if event == "payment.failed":
        payment.status = "failed"
        payment.failure_reason = str(entity.get("error_description", ""))[:240]
        payment.raw = {**payment.raw, "webhook": payload}
        order.payment_status = "failed"
        db.commit()
        return {"received": True, "handled": True}

    return {"received": True, "handled": False}


def ensure_idempotency_key() -> str:
    return secrets.token_urlsafe(16)
