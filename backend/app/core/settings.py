"""Environment-driven configuration for Zippy Delivery.

Nothing secret lives in source. Secrets are read from the environment (or a
local `.env` file, which is git-ignored). In development a signing key is
generated once and persisted under `app/data/.dev_secret`; in production the
application refuses to start without an explicit `ZIPPY_SECRET_KEY`.
"""
from __future__ import annotations

import os
import secrets
from dataclasses import dataclass, field
from pathlib import Path

APP_DIR = Path(__file__).resolve().parents[1]
BACKEND_DIR = APP_DIR.parent
PROJECT_ROOT = BACKEND_DIR.parent
DATA_DIR = APP_DIR / "data"
ARTIFACT_DIR = APP_DIR / "artifacts"
FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"


def _load_dotenv() -> None:
    """Minimal .env loader (no dependency) that never overrides real env vars."""
    for candidate in (PROJECT_ROOT / ".env", BACKEND_DIR / ".env"):
        if not candidate.is_file():
            continue
        for raw in candidate.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = value


_load_dotenv()


def _bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, "") or default)
    except ValueError:
        return default


def _secret_key() -> str:
    explicit = os.getenv("ZIPPY_SECRET_KEY", "").strip()
    if explicit:
        if len(explicit) < 32:
            raise RuntimeError("ZIPPY_SECRET_KEY must be at least 32 characters long.")
        return explicit
    if os.getenv("ZIPPY_ENV", "development").strip().lower() == "production":
        raise RuntimeError(
            "ZIPPY_SECRET_KEY is required in production. Generate one with "
            "`python -c \"import secrets;print(secrets.token_urlsafe(64))\"`."
        )
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    key_file = DATA_DIR / ".dev_secret"
    if key_file.is_file():
        return key_file.read_text(encoding="utf-8").strip()
    generated = secrets.token_urlsafe(64)
    key_file.write_text(generated, encoding="utf-8")
    try:
        os.chmod(key_file, 0o600)
    except OSError:  # pragma: no cover - Windows best effort
        pass
    return generated


@dataclass(frozen=True)
class Settings:
    env: str = field(default_factory=lambda: os.getenv("ZIPPY_ENV", "development").strip().lower())
    app_name: str = "Zippy Delivery"
    app_version: str = "2.0.0"
    secret_key: str = field(default_factory=_secret_key)
    database_url: str = field(
        default_factory=lambda: os.getenv("ZIPPY_DATABASE_URL")
        or f"sqlite:///{(DATA_DIR / 'zippy.db').as_posix()}"
    )

    access_token_minutes: int = field(default_factory=lambda: _int("ZIPPY_ACCESS_TOKEN_MINUTES", 30))
    refresh_token_days: int = field(default_factory=lambda: _int("ZIPPY_REFRESH_TOKEN_DAYS", 14))
    cookie_secure: bool = field(default_factory=lambda: _bool("ZIPPY_COOKIE_SECURE", False))
    cookie_domain: str = field(default_factory=lambda: os.getenv("ZIPPY_COOKIE_DOMAIN", ""))
    allowed_origins: list[str] = field(
        default_factory=lambda: [
            origin.strip()
            for origin in os.getenv(
                "ZIPPY_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
            ).split(",")
            if origin.strip()
        ]
    )

    uploads_dir: Path = field(
        default_factory=lambda: Path(os.getenv("ZIPPY_UPLOADS_DIR", "").strip() or (APP_DIR / "uploads"))
    )

    qr_ttl_hours: int = field(default_factory=lambda: _int("ZIPPY_QR_TTL_HOURS", 72))
    telemetry_retention_days: int = field(default_factory=lambda: _int("ZIPPY_TELEMETRY_RETENTION_DAYS", 30))
    # Demo catalogue + demo logins: on by default in development, off in
    # production unless explicitly requested with ZIPPY_DEMO_DATA=true.
    demo_data: bool = field(
        default_factory=lambda: _bool(
            "ZIPPY_DEMO_DATA", os.getenv("ZIPPY_ENV", "development").strip().lower() != "production"
        )
    )

    razorpay_key_id: str = field(default_factory=lambda: os.getenv("RAZORPAY_KEY_ID", "").strip())
    razorpay_key_secret: str = field(default_factory=lambda: os.getenv("RAZORPAY_KEY_SECRET", "").strip())
    razorpay_webhook_secret: str = field(
        default_factory=lambda: os.getenv("RAZORPAY_WEBHOOK_SECRET", "").strip()
    )
    payment_currency: str = "INR"

    smtp_host: str = field(default_factory=lambda: os.getenv("ZIPPY_SMTP_HOST", "").strip())
    smtp_port: int = field(default_factory=lambda: _int("ZIPPY_SMTP_PORT", 587))
    smtp_user: str = field(default_factory=lambda: os.getenv("ZIPPY_SMTP_USER", "").strip())
    smtp_password: str = field(default_factory=lambda: os.getenv("ZIPPY_SMTP_PASSWORD", "").strip())
    smtp_from: str = field(
        default_factory=lambda: os.getenv("ZIPPY_EMAIL_FROM", "no-reply@zippy.local").strip()
    )
    sms_webhook_url: str = field(default_factory=lambda: os.getenv("ZIPPY_SMS_WEBHOOK_URL", "").strip())
    sms_api_key: str = field(default_factory=lambda: os.getenv("ZIPPY_SMS_API_KEY", "").strip())
    sms_sender: str = field(default_factory=lambda: os.getenv("ZIPPY_SMS_SENDER", "ZIPPY").strip())

    map_provider: str = field(default_factory=lambda: os.getenv("ZIPPY_MAP_PROVIDER", "").strip())
    map_token: str = field(default_factory=lambda: os.getenv("ZIPPY_MAP_TOKEN", "").strip())

    @property
    def is_production(self) -> bool:
        return self.env == "production"

    @property
    def pod_signing_secret(self) -> str:
        """Dedicated HMAC key, derived from the application secret by default."""
        explicit = os.getenv("ZIPPY_POD_SECRET", "").strip()
        if explicit:
            return explicit
        import hashlib
        import hmac

        return hmac.new(self.secret_key.encode("utf-8"), b"zippy-pod-v2", hashlib.sha256).hexdigest()

    @property
    def email_configured(self) -> bool:
        return bool(self.smtp_host and self.smtp_from)

    @property
    def sms_configured(self) -> bool:
        return bool(self.sms_webhook_url)

    @property
    def payments_configured(self) -> bool:
        return bool(self.razorpay_key_id and self.razorpay_key_secret)

    @property
    def maps_configured(self) -> bool:
        return bool(self.map_provider and self.map_token)


settings = Settings()
