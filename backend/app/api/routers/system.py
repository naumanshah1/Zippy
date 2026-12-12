"""Public configuration, catalog and health endpoints."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func, text
from sqlalchemy.orm import Session

from app.api import deps
from app.config import (
    CATEGORIES,
    COURIERS,
    EXCEPTION_REASONS,
    TRAFFIC_OPTIONS,
    VEHICLE_OPTIONS,
    WEATHER_OPTIONS,
)
from app.core.readiness import is_ready
from app.core.settings import settings
from app.db import utcnow
from app.ml.engine import get_engine
from app.models import Order, User
from app.schemas import ContactMessage
from app.services import audit, catalog, notifications, payments

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/health")
def health(db: Session = Depends(deps.get_db)):
    """Always answers 200 while booting, so a platform health check can pass
    before migrations finish. `ready` and `database` report the real state."""
    try:
        metadata = get_engine().metadata
    except Exception:  # pragma: no cover - model artifacts missing
        metadata = {}
    orders = 0
    try:
        db.execute(text("SELECT 1"))
        database_ok = True
        orders = db.query(func.count(Order.id)).scalar() or 0
    except Exception:  # pragma: no cover - schema not migrated yet, or db down
        database_ok = False
    return {
        "status": "ok" if database_ok and is_ready() else "starting",
        "ready": is_ready(),
        "environment": settings.env,
        "version": settings.app_version,
        "database": "ok" if database_ok else "unavailable",
        "model": {
            "algorithm": metadata.get("best_model"),
            "version": metadata.get("version"),
            "trained_at": metadata.get("trained_at"),
        },
        "orders": orders,
        "time": utcnow().isoformat() + "Z",
    }


@router.get("/config")
def get_config(db: Session = Depends(deps.get_db)):
    zones = catalog.list_zones(db)
    products = catalog.list_products(db)
    couriers = [
        {"id": row["id"], "name": row["name"], "vehicle_type": row.get("vehicle_type")}
        for row in catalog.list_couriers(db)
    ]
    return {
        "products": products,
        "zones": zones,
        "categories": CATEGORIES or sorted({product["category"] for product in products}),
        "traffic_options": TRAFFIC_OPTIONS,
        "weather_options": WEATHER_OPTIONS,
        "vehicle_options": VEHICLE_OPTIONS,
        "couriers": couriers or COURIERS,
        "exception_reasons": EXCEPTION_REASONS,
        "sla_minutes": 40,
        "payments": {
            "online_enabled": settings.payments_configured,
            "provider": "razorpay" if settings.payments_configured else None,
            "currency": settings.payment_currency,
            "methods": ["COD"] + (["ONLINE"] if settings.payments_configured else []),
        },
        "maps": {
            "provider": settings.map_provider or None,
            "enabled": settings.maps_configured,
            "note": "Courier positions come from persisted telemetry; demo points are labelled simulated.",
        },
        "brand": {
            "name": "Zippy Delivery",
            "tagline": "Intelligent last-mile delivery. Predictable. Secure. Connected.",
        },
    }


@router.get("/products")
def products(
    category: str | None = Query(default=None),
    search: str | None = Query(default=None, max_length=80),
    db: Session = Depends(deps.get_db),
):
    rows = catalog.list_products(db)
    if category and category != "ALL":
        rows = [row for row in rows if row["category"] == category]
    if search:
        needle = search.strip().lower()
        rows = [
            row
            for row in rows
            if needle in row["name"].lower() or needle in row["description"].lower()
        ]
    return {"products": rows, "total": len(rows)}


@router.get("/zones")
def zones(db: Session = Depends(deps.get_db)):
    return {"zones": catalog.list_zones(db)}


@router.post("/contact", status_code=202)
def contact(payload: ContactMessage, request: Request, db: Session = Depends(deps.get_db)):
    """Sales/contact enquiry: stored in the notification queue and audit trail."""
    body = (
        f"Name: {payload.name}\nEmail: {payload.email}\nCompany: {payload.company or '-'}\n"
        f"Phone: {payload.phone or '-'}\n\n{payload.message}"
    )
    notifications.enqueue(
        db,
        kind="sales_inquiry",
        channel="email",
        subject=f"Zippy enquiry from {payload.name}",
        body=body,
        recipient=payload.email,
        dedupe_key=f"contact:{payload.email}:{utcnow().isoformat()}",
    )
    audit.record(
        db,
        action="contact.enquiry",
        entity_type="lead",
        entity_id=payload.email,
        request=request,
        detail={"company": payload.company},
    )
    return {
        "message": "Thanks — your enquiry is logged. Our team replies from the operations mailbox.",
        "integration": "email" if settings.email_configured else "queued_email_unconfigured",
    }


@router.get("/integrations")
def integrations(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    status = payments.status()
    status.update(notifications.integration_status(db))
    status["maps"] = {
        "configured": settings.maps_configured,
        "provider": settings.map_provider or "not configured",
    }
    status["environment"] = settings.env
    return status
