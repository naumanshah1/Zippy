"""Password hashing, JWT issuing/validation and role helpers."""
from __future__ import annotations

import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from app.core.errors import AuthError, ForbiddenError
from app.core.settings import settings

ALGORITHM = "HS256"
_hasher = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=2)

ROLE_SUPER_ADMIN = "SUPER_ADMIN"
ROLE_OPS_MANAGER = "OPS_MANAGER"
ROLE_DISPATCHER = "DISPATCHER"
ROLE_COURIER = "COURIER"
ROLE_CUSTOMER = "CUSTOMER"
ROLE_MERCHANT = "MERCHANT"

ROLES = [
    ROLE_SUPER_ADMIN,
    ROLE_OPS_MANAGER,
    ROLE_DISPATCHER,
    ROLE_COURIER,
    ROLE_CUSTOMER,
    ROLE_MERCHANT,
]
ROLE_LABELS = {
    ROLE_SUPER_ADMIN: "Super Administrator",
    ROLE_OPS_MANAGER: "Operations Manager",
    ROLE_DISPATCHER: "Dispatcher",
    ROLE_COURIER: "Courier",
    ROLE_CUSTOMER: "Customer",
    ROLE_MERCHANT: "Merchant",
}
# Higher rank is strictly more privileged for the operational roles. Merchants
# sit outside the operational ladder: they only ever reach their own store.
ROLE_RANK = {
    ROLE_CUSTOMER: 10,
    ROLE_MERCHANT: 15,
    ROLE_COURIER: 20,
    ROLE_DISPATCHER: 30,
    ROLE_OPS_MANAGER: 40,
    ROLE_SUPER_ADMIN: 50,
}


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def needs_rehash(password_hash: str) -> bool:
    try:
        return _hasher.check_needs_rehash(password_hash)
    except InvalidHashError:
        return True


def password_problems(password: str) -> list[str]:
    problems: list[str] = []
    if len(password) < 10:
        problems.append("Use at least 10 characters.")
    if not any(char.isalpha() for char in password):
        problems.append("Include at least one letter.")
    if not any(char.isdigit() for char in password):
        problems.append("Include at least one digit.")
    return problems


def _encode(subject: str, token_type: str, expires: timedelta, extra: dict[str, Any] | None = None) -> tuple[str, datetime, str]:
    jti = secrets.token_urlsafe(24)
    now = datetime.now(UTC)
    expires_at = now + expires
    payload = {
        "sub": subject,
        "type": token_type,
        "jti": jti,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
        "iss": "zippy-delivery",
        **(extra or {}),
    }
    return jwt.encode(payload, settings.secret_key, algorithm=ALGORITHM), expires_at, jti


def create_access_token(*, user_id: int, role: str, email: str) -> tuple[str, datetime]:
    token, expires_at, _ = _encode(
        str(user_id),
        "access",
        timedelta(minutes=settings.access_token_minutes),
        {"role": role, "email": email},
    )
    return token, expires_at


def create_refresh_token(*, user_id: int, role: str) -> tuple[str, datetime, str]:
    return _encode(str(user_id), "refresh", timedelta(days=settings.refresh_token_days), {"role": role})


def decode_token(token: str, expected_type: str = "access") -> dict[str, Any]:
    try:
        payload = jwt.decode(
            token,
            settings.secret_key,
            algorithms=[ALGORITHM],
            issuer="zippy-delivery",
            options={"require": ["exp", "sub", "type", "jti"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise AuthError("Your session has expired. Please sign in again.", code="token_expired") from exc
    except jwt.PyJWTError as exc:
        raise AuthError("Your session is not valid. Please sign in again.", code="invalid_token") from exc
    if payload.get("type") != expected_type:
        raise AuthError("Wrong token type for this operation.", code="invalid_token")
    return payload


def ensure_at_least(role: str, minimum: str) -> None:
    if ROLE_RANK.get(role, 0) < ROLE_RANK.get(minimum, 0):
        raise ForbiddenError("You do not have permission to perform this action.")


def has_role(role: str, *allowed: str) -> bool:
    return role in allowed
