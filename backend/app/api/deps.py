"""Shared FastAPI dependencies: database sessions and authentication."""
from __future__ import annotations

from collections.abc import Iterable

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.errors import AuthError, ForbiddenError
from app.core.security import ROLE_RANK, decode_token
from app.db import SessionLocal
from app.models import User

ACCESS_COOKIE = "zippy_access"
REFRESH_COOKIE = "zippy_refresh"
STAFF_ROLES = ("DISPATCHER", "OPS_MANAGER", "SUPER_ADMIN")
OPS_ROLES = ("OPS_MANAGER", "SUPER_ADMIN")
ADMIN_ROLES = ("SUPER_ADMIN",)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _token_from_request(request: Request) -> str | None:
    header = request.headers.get("authorization", "")
    if header.lower().startswith("bearer "):
        return header[7:].strip()
    return request.cookies.get(ACCESS_COOKIE)


def current_user_optional(request: Request, db: Session = Depends(get_db)) -> User | None:
    token = _token_from_request(request)
    if not token:
        return None
    try:
        payload = decode_token(token, "access")
    except AuthError:
        return None
    user = db.get(User, int(payload["sub"]))
    if user is None or not user.is_active:
        return None
    return user


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token = _token_from_request(request)
    if not token:
        raise AuthError("Please sign in to continue.", code="not_authenticated")
    payload = decode_token(token, "access")
    user = db.get(User, int(payload["sub"]))
    if user is None or not user.is_active:
        raise AuthError("This account is no longer active.", code="account_inactive")
    return user


def require_roles(*roles: str):
    def dependency(user: User = Depends(current_user)) -> User:
        if user.role not in roles:
            raise ForbiddenError("You do not have permission to perform this action.")
        return user

    return dependency


def require_min_role(minimum: str):
    def dependency(user: User = Depends(current_user)) -> User:
        if ROLE_RANK.get(user.role, 0) < ROLE_RANK.get(minimum, 0):
            raise ForbiddenError("You do not have permission to perform this action.")
        return user

    return dependency


merchant_user = require_roles("MERCHANT")
staff_user = require_roles(*STAFF_ROLES)
ops_user = require_roles(*OPS_ROLES)
admin_user = require_roles(*ADMIN_ROLES)
courier_user = require_roles("COURIER", *STAFF_ROLES)


def is_staff(user: User | None) -> bool:
    return bool(user and user.role in STAFF_ROLES)


def allowed_roles() -> Iterable[str]:
    return ROLE_RANK.keys()
