"""Authentication, sessions, profile, addresses and notifications."""
from __future__ import annotations

import hashlib
import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session

from app.api import deps
from app.core.errors import AuthError, ConflictError, NotFoundError, ValidationError
from app.core.logging import get_request_id
from app.core.ratelimit import login_limiter, register_limiter
from app.core.security import (
    ROLE_CUSTOMER,
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    needs_rehash,
    password_problems,
    verify_password,
)
from app.core.settings import settings
from app.db import utcnow
from app.models import Address, Notification, PasswordResetToken, RefreshToken, User
from app.schemas import (
    AddressCreate,
    AddressUpdate,
    ChangePasswordRequest,
    LoginRequest,
    PasswordResetConfirm,
    PasswordResetRequest,
    ProfileUpdate,
    RegisterRequest,
)
from app.services import audit, catalog, notifications

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _user_payload(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "name": user.name,
        "phone": user.phone,
        "role": user.role,
        "is_active": user.is_active,
        "must_change_password": user.must_change_password,
        "created_at": user.created_at.isoformat() + "Z" if user.created_at else None,
        "last_login_at": user.last_login_at.isoformat() + "Z" if user.last_login_at else None,
    }


def _set_cookies(response: Response, access: str, refresh: str, access_exp, refresh_exp) -> None:
    common = {
        "httponly": True,
        "samesite": "lax",
        "secure": settings.cookie_secure,
        "domain": settings.cookie_domain or None,
    }
    response.set_cookie(deps.ACCESS_COOKIE, access, max_age=max(60, int((access_exp - utcnow()).total_seconds())), path="/", **common)
    response.set_cookie(
        deps.REFRESH_COOKIE,
        refresh,
        max_age=max(60, int((refresh_exp - utcnow()).total_seconds())),
        path="/api/auth",
        **common,
    )


def _clear_cookies(response: Response) -> None:
    response.delete_cookie(deps.ACCESS_COOKIE, path="/")
    response.delete_cookie(deps.REFRESH_COOKIE, path="/api/auth")


def _issue_session(db: Session, user: User, request: Request, response: Response) -> dict:
    access, access_exp = create_access_token(user_id=user.id, role=user.role, email=user.email)
    refresh, refresh_exp, jti = create_refresh_token(user_id=user.id, role=user.role)
    db.add(
        RefreshToken(
            jti=jti,
            user_id=user.id,
            expires_at=refresh_exp.replace(tzinfo=None),
            user_agent=request.headers.get("user-agent", "")[:240],
            ip_address=deps.client_ip(request),
        )
    )
    db.commit()
    _set_cookies(response, access, refresh, access_exp.replace(tzinfo=None), refresh_exp.replace(tzinfo=None))
    return {
        "user": _user_payload(user),
        "access_token": access,
        "token_type": "bearer",
        "expires_in": settings.access_token_minutes * 60,
    }


@router.post("/register", status_code=201)
def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    db: Session = Depends(deps.get_db),
):
    register_limiter.check(f"register:{deps.client_ip(request)}")
    email = payload.email.lower().strip()
    if db.query(User).filter(User.email == email).first():
        raise ConflictError("An account with that email already exists.", code="email_taken")
    user = User(
        email=email,
        name=payload.name.strip(),
        phone=payload.phone.strip(),
        password_hash=hash_password(payload.password),
        role=ROLE_CUSTOMER,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    audit.record(db, action="auth.register", actor=user, request=request, entity_type="user", entity_id=user.id)
    return _issue_session(db, user, request, response)


@router.post("/login")
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(deps.get_db),
):
    email = payload.email.lower().strip()
    key = f"login:{deps.client_ip(request)}:{email}"
    login_limiter.check(key)
    user = db.query(User).filter(User.email == email).first()
    if user is None or not verify_password(payload.password, user.password_hash):
        audit.record(
            db,
            action="auth.login_failed",
            request=request,
            detail={"email": email, "request_id": get_request_id()},
        )
        raise AuthError("Email or password is incorrect.", code="invalid_credentials")
    if not user.is_active:
        raise AuthError("This account has been disabled. Contact your administrator.", code="account_inactive")
    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(payload.password)
    user.last_login_at = utcnow()
    db.commit()
    login_limiter.reset(key)
    audit.record(db, action="auth.login", actor=user, request=request, entity_type="user", entity_id=user.id)
    return _issue_session(db, user, request, response)


@router.post("/refresh")
def refresh(
    request: Request,
    response: Response,
    db: Session = Depends(deps.get_db),
):
    token = request.cookies.get(deps.REFRESH_COOKIE)
    if not token:
        body_token = request.headers.get("x-refresh-token", "")
        token = body_token or None
    if not token:
        raise AuthError("No session to refresh.", code="not_authenticated")
    payload = decode_token(token, "refresh")
    row = db.query(RefreshToken).filter(RefreshToken.jti == payload["jti"]).first()
    if row is None:
        raise AuthError("Session not recognised. Please sign in again.", code="invalid_session")
    if row.revoked_at is not None:
        # Reuse of a rotated refresh token: revoke the whole family.
        db.query(RefreshToken).filter(RefreshToken.user_id == row.user_id, RefreshToken.revoked_at.is_(None)).update(
            {"revoked_at": utcnow()}
        )
        db.commit()
        _clear_cookies(response)
        audit.record(db, action="auth.refresh_reuse_detected", entity_type="user", entity_id=row.user_id, request=request)
        raise AuthError("This session was already refreshed. Please sign in again.", code="session_reuse")
    if row.expires_at < utcnow():
        raise AuthError("Your session has expired. Please sign in again.", code="session_expired")
    user = db.get(User, row.user_id)
    if user is None or not user.is_active:
        raise AuthError("This account is no longer active.", code="account_inactive")

    row.revoked_at = utcnow()
    db.commit()
    return _issue_session(db, user, request, response)


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(deps.get_db)):
    token = request.cookies.get(deps.REFRESH_COOKIE)
    if token:
        try:
            payload = decode_token(token, "refresh")
            db.query(RefreshToken).filter(RefreshToken.jti == payload["jti"]).update({"revoked_at": utcnow()})
            db.commit()
        except AuthError:
            pass
    _clear_cookies(response)
    return {"message": "Signed out."}


@router.get("/me")
def me(user: User = Depends(deps.current_user), db: Session = Depends(deps.get_db)):
    unread = notifications.unread_count(db, user.id)
    payload = _user_payload(user)
    payload["unread_notifications"] = unread
    if user.role == "COURIER":
        from app.models import Courier

        courier = db.query(Courier).filter(Courier.user_id == user.id).first()
        payload["courier"] = {"id": courier.id, "status": courier.status} if courier else None
    return {"user": payload}


@router.patch("/me")
def update_profile(
    payload: ProfileUpdate,
    request: Request,
    user: User = Depends(deps.current_user),
    db: Session = Depends(deps.get_db),
):
    if payload.name is not None:
        user.name = payload.name.strip()
    if payload.phone is not None:
        user.phone = payload.phone.strip()
    db.commit()
    audit.record(db, action="profile.updated", actor=user, request=request, entity_type="user", entity_id=user.id)
    return {"user": _user_payload(user)}


@router.post("/password")
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    user: User = Depends(deps.current_user),
    db: Session = Depends(deps.get_db),
):
    if not verify_password(payload.current_password, user.password_hash):
        raise AuthError("Your current password is incorrect.", code="invalid_credentials")
    problems = password_problems(payload.new_password)
    if problems:
        raise ValidationError(" ".join(problems))
    user.password_hash = hash_password(payload.new_password)
    user.must_change_password = False
    db.query(RefreshToken).filter(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None)).update(
        {"revoked_at": utcnow()}
    )
    db.commit()
    audit.record(db, action="auth.password_changed", actor=user, request=request, entity_type="user", entity_id=user.id)
    return {"message": "Password updated. Please sign in again on other devices."}


@router.post("/password-reset/request", status_code=202)
def request_password_reset(
    payload: PasswordResetRequest,
    request: Request,
    db: Session = Depends(deps.get_db),
):
    email = payload.email.lower().strip()
    user = db.query(User).filter(User.email == email).first()
    if user is None or not user.is_active:
        return {"message": "If that email exists, a reset link has been sent."}
    token = secrets.token_urlsafe(32)
    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=hashlib.sha256(token.encode("utf-8")).hexdigest(),
            expires_at=(utcnow() + timedelta(minutes=45)),
        )
    )
    db.commit()
    body = (
        f"Use this one-time code to reset your Zippy password: {token}\n"
        "The code expires in 45 minutes. If you did not request it, ignore this email."
    )
    notifications.enqueue(
        db,
        kind="password_reset",
        channel="email",
        subject="Reset your Zippy password",
        body=body,
        recipient=user.email,
        user=user,
        dedupe_key=f"password_reset:{user.id}:{token[:8]}",
    )
    audit.record(db, action="auth.password_reset_requested", actor=user, request=request, entity_type="user", entity_id=user.id)
    response = {"message": "If that email exists, a reset link has been sent."}
    if not settings.email_configured and not settings.is_production:
        # No mail provider on this deployment: return the one-time code so the
        # reset flow can actually be completed instead of dead-ending.
        response["dev_code"] = token
    return response


@router.post("/password-reset/confirm")
def confirm_password_reset(
    payload: PasswordResetConfirm,
    request: Request,
    db: Session = Depends(deps.get_db),
):
    digest = hashlib.sha256(payload.token.strip().encode("utf-8")).hexdigest()
    row = db.query(PasswordResetToken).filter(PasswordResetToken.token_hash == digest).first()
    if row is None or row.used_at is not None or row.expires_at < utcnow():
        raise AuthError("That reset code is invalid or has expired.", code="invalid_reset_token")
    user = db.get(User, row.user_id)
    if user is None or not user.is_active:
        raise AuthError("That reset code is invalid or has expired.", code="invalid_reset_token")
    problems = password_problems(payload.new_password)
    if problems:
        raise ValidationError(" ".join(problems))
    user.password_hash = hash_password(payload.new_password)
    user.must_change_password = False
    row.used_at = utcnow()
    db.query(RefreshToken).filter(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None)).update(
        {"revoked_at": utcnow()}
    )
    db.commit()
    audit.record(db, action="auth.password_reset", actor=user, request=request, entity_type="user", entity_id=user.id)
    return {"message": "Password reset. You can sign in now."}


# ------------------------------------------------------------------ addresses
@router.get("/addresses")
def list_addresses(user: User = Depends(deps.current_user), db: Session = Depends(deps.get_db)):
    rows = db.query(Address).filter(Address.user_id == user.id).order_by(Address.id).all()
    return {
        "addresses": [
            {
                "id": row.id,
                "label": row.label,
                "line1": row.line1,
                "zone_id": row.zone_id,
                "phone": row.phone,
                "instructions": row.instructions,
                "is_default": row.is_default,
            }
            for row in rows
        ]
    }


@router.post("/addresses", status_code=201)
def create_address(
    payload: AddressCreate,
    user: User = Depends(deps.current_user),
    db: Session = Depends(deps.get_db),
):
    zone = catalog.get_zone(db, payload.zone_id)
    if payload.is_default:
        db.query(Address).filter(Address.user_id == user.id).update({"is_default": False})
    row = Address(
        user_id=user.id,
        label=payload.label,
        line1=payload.line1,
        zone_id=zone["id"],
        phone=payload.phone or user.phone,
        instructions=payload.instructions,
        is_default=payload.is_default,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"id": row.id, "message": "Address saved."}


@router.patch("/addresses/{address_id}")
def update_address(
    address_id: int,
    payload: AddressUpdate,
    user: User = Depends(deps.current_user),
    db: Session = Depends(deps.get_db),
):
    row = db.query(Address).filter(Address.id == address_id, Address.user_id == user.id).first()
    if row is None:
        raise NotFoundError("Address not found.")
    data = payload.model_dump(exclude_unset=True)
    if data.get("zone_id"):
        catalog.get_zone(db, data["zone_id"])
    if data.get("is_default"):
        db.query(Address).filter(Address.user_id == user.id, Address.id != row.id).update({"is_default": False})
    for key, value in data.items():
        setattr(row, key, value)
    db.commit()
    db.refresh(row)
    return {
        "address": {
            "id": row.id,
            "label": row.label,
            "line1": row.line1,
            "zone_id": row.zone_id,
            "phone": row.phone,
            "instructions": row.instructions,
            "landmark": row.landmark,
            "pincode": row.pincode,
            "is_default": row.is_default,
        }
    }


@router.delete("/addresses/{address_id}", status_code=204)
def delete_address(
    address_id: int,
    user: User = Depends(deps.current_user),
    db: Session = Depends(deps.get_db),
):
    row = db.query(Address).filter(Address.id == address_id, Address.user_id == user.id).first()
    if row is None:
        raise NotFoundError("Address not found.")
    db.delete(row)
    db.commit()
    return Response(status_code=204)


# -------------------------------------------------------------- notifications
@router.get("/notifications")
def list_notifications(
    unread: bool = Query(default=False),
    limit: int = Query(default=20, ge=1, le=100),
    user: User = Depends(deps.current_user),
    db: Session = Depends(deps.get_db),
):
    query = db.query(Notification).filter(Notification.user_id == user.id, Notification.channel == "in_app")
    if unread:
        query = query.filter(Notification.read_at.is_(None))
    rows = query.order_by(Notification.created_at.desc()).limit(limit).all()
    return {
        "notifications": [
            {
                "id": row.id,
                "kind": row.kind,
                "subject": row.subject,
                "body": row.body,
                "order_id": row.order_id,
                "read_at": row.read_at.isoformat() + "Z" if row.read_at else None,
                "created_at": row.created_at.isoformat() + "Z",
            }
            for row in rows
        ],
        "unread": notifications.unread_count(db, user.id),
    }


@router.post("/notifications/{notification_id}/read", status_code=204)
def mark_read(
    notification_id: int,
    user: User = Depends(deps.current_user),
    db: Session = Depends(deps.get_db),
):
    row = (
        db.query(Notification)
        .filter(Notification.id == notification_id, Notification.user_id == user.id)
        .first()
    )
    if row is None:
        raise NotFoundError("Notification not found.")
    row.read_at = utcnow()
    db.commit()
    return Response(status_code=204)


@router.post("/notifications/read-all")
def mark_all_read(user: User = Depends(deps.current_user), db: Session = Depends(deps.get_db)):
    db.query(Notification).filter(
        Notification.user_id == user.id, Notification.channel == "in_app", Notification.read_at.is_(None)
    ).update({"read_at": utcnow()})
    db.commit()
    return {"message": "All notifications marked read."}
