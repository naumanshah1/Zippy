"""Notification queue with configurable email/SMS providers.

Every event is persisted as an in-app notification. Email and SMS are only
attempted when credentials are configured; otherwise the row is marked
`skipped` with an explicit reason instead of pretending a message was sent.
"""
from __future__ import annotations

import logging
import smtplib
from email.message import EmailMessage
from typing import Any

from sqlalchemy.orm import Session

from app.core.settings import settings
from app.db import utcnow
from app.models import Notification, Order, User
from app.services import settings_store

logger = logging.getLogger("zippy.notifications")
MAX_ATTEMPTS = 3


def enqueue(
    db: Session,
    *,
    kind: str,
    channel: str,
    subject: str,
    body: str,
    recipient: str = "",
    order: Order | None = None,
    user: User | None = None,
    dedupe_key: str | None = None,
    commit: bool = True,
) -> Notification | None:
    if dedupe_key:
        existing = db.query(Notification).filter(Notification.dedupe_key == dedupe_key).first()
        if existing is not None:
            return None
    row = Notification(
        channel=channel,
        kind=kind,
        user_id=user.id if user else (order.user_id if order else None),
        order_id=order.id if order else None,
        recipient=recipient[:240],
        subject=subject[:200],
        body=body,
        dedupe_key=dedupe_key,
        provider={"email": "smtp", "sms": "webhook", "in_app": "database"}.get(channel, ""),
        status="queued",
    )
    db.add(row)
    if commit:
        db.commit()
        db.refresh(row)
    return row


def _email_allowed(db: Session) -> bool:
    return settings.email_configured and bool(settings_store.get_value(db, "ops.email_notifications"))


def _sms_allowed(db: Session) -> bool:
    return settings.sms_configured and bool(settings_store.get_value(db, "ops.sms_notifications"))


def deliver(db: Session, notification: Notification) -> Notification:
    if notification.status in {"sent", "skipped"}:
        return notification

    if notification.channel == "in_app":
        notification.status = "sent"
        notification.sent_at = utcnow()
        db.commit()
        return notification

    if notification.channel == "email":
        if not _email_allowed(db):
            notification.status = "skipped"
            notification.last_error = "Email provider not configured (ZIPPY_SMTP_HOST / ZIPPY_EMAIL_FROM)."
            db.commit()
            return notification
        if not notification.recipient:
            notification.status = "skipped"
            notification.last_error = "No recipient address on file."
            db.commit()
            return notification
        message = EmailMessage()
        message["From"] = settings.smtp_from
        message["To"] = notification.recipient
        message["Subject"] = notification.subject
        message.set_content(notification.body)
        try:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
                smtp.starttls()
                if settings.smtp_user:
                    smtp.login(settings.smtp_user, settings.smtp_password)
                smtp.send_message(message)
            notification.status = "sent"
            notification.sent_at = utcnow()
            notification.last_error = ""
        except Exception as exc:  # pragma: no cover - depends on external SMTP
            notification.attempts += 1
            notification.last_error = str(exc)[:300]
            notification.status = "failed" if notification.attempts >= MAX_ATTEMPTS else "queued"
        db.commit()
        return notification

    if notification.channel == "sms":
        if not _sms_allowed(db):
            notification.status = "skipped"
            notification.last_error = "SMS provider not configured (ZIPPY_SMS_WEBHOOK_URL)."
            db.commit()
            return notification
        if not notification.recipient:
            notification.status = "skipped"
            notification.last_error = "No phone number on file."
            db.commit()
            return notification
        try:
            import httpx

            response = httpx.post(
                settings.sms_webhook_url,
                json={
                    "to": notification.recipient,
                    "message": notification.body,
                    "sender": settings.sms_sender,
                },
                headers={"Authorization": f"Bearer {settings.sms_api_key}"} if settings.sms_api_key else {},
                timeout=10,
            )
            if response.status_code >= 400:
                raise RuntimeError(f"provider responded {response.status_code}")
            notification.status = "sent"
            notification.sent_at = utcnow()
            notification.last_error = ""
        except Exception as exc:
            notification.attempts += 1
            notification.last_error = str(exc)[:300]
            notification.status = "failed" if notification.attempts >= MAX_ATTEMPTS else "queued"
        db.commit()
        return notification

    notification.status = "skipped"
    notification.last_error = f"Unsupported channel '{notification.channel}'."
    db.commit()
    return notification


def process_pending(db: Session, limit: int = 50) -> dict[str, int]:
    rows = (
        db.query(Notification)
        .filter(Notification.status.in_(["queued", "failed"]), Notification.attempts < MAX_ATTEMPTS)
        .order_by(Notification.id)
        .limit(limit)
        .all()
    )
    counts = {"sent": 0, "skipped": 0, "failed": 0, "queued": 0}
    for row in rows:
        deliver(db, row)
        counts[row.status] = counts.get(row.status, 0) + 1
    return counts


def notify_order(
    db: Session,
    order: Order,
    kind: str,
    *,
    subject: str,
    body: str,
    channels: tuple[str, ...] = ("in_app", "email", "sms"),
    email: str = "",
    commit: bool = True,
) -> list[Notification]:
    rows: list[Notification] = []
    for channel in channels:
        recipient = ""
        if channel == "email":
            recipient = email
        elif channel == "sms":
            recipient = order.customer_phone
        row = enqueue(
            db,
            kind=kind,
            channel=channel,
            subject=subject,
            body=body,
            recipient=recipient,
            order=order,
            dedupe_key=f"{kind}:{channel}:{order.id}",
            commit=commit,
        )
        if row is not None:
            rows.append(row)
    return rows


def notify_user(
    db: Session,
    user: User,
    kind: str,
    *,
    subject: str,
    body: str,
    commit: bool = True,
) -> Notification:
    row = enqueue(
        db,
        kind=kind,
        channel="in_app",
        subject=subject,
        body=body,
        recipient=user.email,
        user=user,
        dedupe_key=f"{kind}:in_app:{user.id}:{utcnow().strftime('%Y%m%d%H%M%S%f')}",
        commit=commit,
    )
    assert row is not None
    return row


def unread_count(db: Session, user_id: int) -> int:
    return (
        db.query(Notification)
        .filter(Notification.user_id == user_id, Notification.channel == "in_app", Notification.read_at.is_(None))
        .count()
    )


def integration_status(db: Session) -> dict[str, Any]:
    return {
        "email": {
            "configured": settings.email_configured,
            "enabled": bool(settings_store.get_value(db, "ops.email_notifications")),
            "provider": settings.smtp_host or "not configured",
        },
        "sms": {
            "configured": settings.sms_configured,
            "enabled": bool(settings_store.get_value(db, "ops.sms_notifications")),
            "provider": "webhook" if settings.sms_configured else "not configured",
        },
    }
