"""Payment initiation and verified webhooks."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Header, Request
from sqlalchemy.orm import Session

from app.api import deps
from app.core.errors import ForbiddenError
from app.models import User
from app.services import audit, payments
from app.services import orders as orders_service

router = APIRouter(prefix="/api/payments", tags=["payments"])


@router.get("/status")
def payment_status():
    return payments.status()


@router.post("/intent/{order_ref}")
def create_intent(
    order_ref: str,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.current_user),
):
    order = orders_service.find_order(db, order_ref)
    if order.user_id != viewer.id and viewer.role not in deps.STAFF_ROLES:
        raise ForbiddenError("You can only pay for your own orders.")
    payment = payments.create_intent(db, order, actor=viewer)
    audit.record(
        db,
        action="payment.intent_requested",
        actor=viewer,
        entity_type="order",
        entity_id=order.id,
        request=request,
    )
    return {
        "payment": {
            "id": payment.id,
            "status": payment.status,
            "amount": payment.amount,
            "currency": payment.currency,
        },
        "checkout": payments.checkout_payload(payment, order),
    }


@router.post("/webhook/razorpay")
async def razorpay_webhook(
    request: Request,
    x_razorpay_signature: str | None = Header(default=None),
    db: Session = Depends(deps.get_db),
):
    raw = await request.body()
    return payments.handle_webhook(db, raw, x_razorpay_signature or "")
