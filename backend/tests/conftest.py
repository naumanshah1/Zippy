"""Test harness: isolated SQLite database, seeded reference data, auth helpers."""
from __future__ import annotations

import os
import tempfile

import pytest

_TMP = tempfile.NamedTemporaryFile(prefix="zippy-test-", suffix=".db", delete=False)
_TMP.close()
os.environ["ZIPPY_DATABASE_URL"] = f"sqlite:///{_TMP.name.replace(os.sep, '/')}"
os.environ["ZIPPY_DEMO_DATA"] = "0"
os.environ["ZIPPY_SKIP_MIGRATIONS"] = "1"
os.environ["ZIPPY_ENV"] = "test"
os.environ.setdefault("ZIPPY_SECRET_KEY", "test-secret-key-that-is-long-enough-for-hs256")

from fastapi.testclient import TestClient  # noqa: E402

from app.core.security import hash_password  # noqa: E402
from app.db import Base, SessionLocal, engine  # noqa: E402
from app.models import User  # noqa: E402

PASSWORDS = {
    "admin@test.dev": ("Admin", "SUPER_ADMIN"),
    "ops@test.dev": ("Ops", "OPS_MANAGER"),
    "dispatcher@test.dev": ("Dispatch", "DISPATCHER"),
    "courier@test.dev": ("Courier", "COURIER"),
    "customer@test.dev": ("Customer", "CUSTOMER"),
}
PASSWORD = "TestPassword!2026"


def _prepare_database() -> None:
    from app import models  # noqa: F401

    Base.metadata.create_all(bind=engine)
    from app.services import bootstrap

    db = SessionLocal()
    try:
        bootstrap.seed_reference(db)
    finally:
        db.close()


_prepare_database()

from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(autouse=True)
def clean_state(client):
    """Remove transactional rows between tests, keeping reference data."""
    from app import models

    client.cookies.clear()
    keep = {"zones", "products", "couriers"}
    db = SessionLocal()
    try:
        for table in reversed(Base.metadata.sorted_tables):
            if table.name in keep or table.name.startswith("alembic"):
                continue
            db.execute(table.delete())
        db.commit()
        for email, (name, role) in PASSWORDS.items():
            db.add(
                User(
                    email=email,
                    name=name,
                    role=role,
                    password_hash=hash_password(PASSWORD),
                )
            )
        db.commit()
        from app.models import Courier, Setting
        from app.services.settings_store import DEFAULTS

        for key, meta in DEFAULTS.items():
            db.add(Setting(key=key, value={"value": meta["value"]}, description=meta["description"]))
        db.commit()
        courier_user = db.query(User).filter(User.email == "courier@test.dev").first()
        courier = db.query(Courier).first()
        if courier is not None and courier_user is not None:
            courier.user_id = courier_user.id
            courier.status = "available"
            db.commit()
    finally:
        db.close()
    yield


def login(client: TestClient, email: str) -> dict[str, str]:
    response = client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    assert response.status_code == 200, response.text
    token = response.json()["access_token"]
    # Return explicit Bearer credentials so a request is never implicitly authenticated.
    client.cookies.clear()
    return {"Authorization": f"Bearer {token}"}


def courier_session(client: TestClient) -> tuple[dict[str, str], str]:
    headers = login(client, "courier@test.dev")
    profile = client.get("/api/courier/me", headers=headers)
    assert profile.status_code == 200, profile.text
    return headers, profile.json()["courier"]["id"]


def order_payload(**overrides) -> dict:
    payload = {
        "items": [{"product_id": "food-biryani", "quantity": 1}],
        "zone_id": "indiranagar",
        "customer_name": "Test Customer",
        "customer_phone": "+91 90000 00001",
        "customer_email": "customer@test.dev",
        "address": "12th Main, Indiranagar",
        "traffic_density": "High",
        "weather": "Sunny",
        "vehicle_type": "Motorcycle",
        "festival": False,
        "multiple_deliveries": 0,
    }
    payload.update(overrides)
    return payload
