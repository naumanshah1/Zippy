"""Authentication, sessions and server-side RBAC."""
from __future__ import annotations

from conftest import PASSWORD, login


def test_register_login_and_profile(client):
    response = client.post(
        "/api/auth/register",
        json={"email": "new@test.dev", "password": "StrongPass!2026", "name": "New User"},
    )
    assert response.status_code == 201, response.text
    token = response.json()["access_token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["user"]["role"] == "CUSTOMER"


def test_login_rejects_bad_password(client):
    response = client.post("/api/auth/login", json={"email": "admin@test.dev", "password": "wrong-pass"})
    assert response.status_code == 401
    assert response.json()["code"] == "invalid_credentials"


def test_customer_cannot_read_operations_data(client):
    headers = login(client, "customer@test.dev")
    assert client.get("/api/analytics", headers=headers).status_code == 403
    assert client.get("/api/orders", headers=headers).status_code == 403
    assert client.get("/api/admin/users", headers=headers).status_code == 403


def test_dispatcher_can_read_orders_but_not_admin(client):
    headers = login(client, "dispatcher@test.dev")
    assert client.get("/api/orders", headers=headers).status_code == 200
    assert client.get("/api/admin/users", headers=headers).status_code == 403


def test_unauthenticated_access_is_rejected(client):
    assert client.get("/api/orders").status_code == 401
    assert client.get("/api/courier/assignments").status_code == 401


def test_refresh_token_is_rotated_and_reuse_is_rejected(client):
    response = client.post("/api/auth/login", json={"email": "admin@test.dev", "password": PASSWORD})
    refresh = response.cookies.get("zippy_refresh")
    assert refresh
    first = client.post("/api/auth/refresh", cookies={"zippy_refresh": refresh})
    assert first.status_code == 200
    # Replaying the rotated token must invalidate the family.
    replay = client.post("/api/auth/refresh", cookies={"zippy_refresh": refresh})
    assert replay.status_code == 401
    assert replay.json()["code"] in {"session_reuse", "invalid_session"}


def test_password_change_requires_current_password(client):
    headers = login(client, "customer@test.dev")
    bad = client.post(
        "/api/auth/password",
        headers=headers,
        json={"current_password": "nope", "new_password": "BrandNewPass!2026"},
    )
    assert bad.status_code == 401
    good = client.post(
        "/api/auth/password",
        headers=headers,
        json={"current_password": PASSWORD, "new_password": "BrandNewPass!2026"},
    )
    assert good.status_code == 200


def test_logout_clears_session(client):
    response = client.post("/api/auth/login", json={"email": "customer@test.dev", "password": PASSWORD})
    assert response.status_code == 200
    out = client.post("/api/auth/logout")
    assert out.status_code == 200
    assert client.get("/api/auth/me").status_code == 401
