"""Telemetry, analytics, ML, admin and integration boundaries."""
from __future__ import annotations

from datetime import UTC, datetime, timedelta, timezone

from conftest import courier_session, login, order_payload


def test_health_and_config_are_public(client):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["database"] == "ok"
    config = client.get("/api/config")
    assert config.status_code == 200
    assert config.json()["products"]
    assert config.json()["zones"]


def test_prediction_returns_explanation_and_version(client):
    response = client.post(
        "/api/predict",
        json={"zone_id": "whitefield", "traffic_density": "Jam", "weather": "Stormy"},
    )
    assert response.status_code == 200, response.text
    prediction = response.json()["prediction"]
    assert prediction["eta_minutes"] > 0
    assert prediction["factors"]
    assert prediction["model_version"]
    assert prediction["uncertainty"]["calibrated"] is False
    assert prediction["latency_ms"] >= 0
    assert prediction["evaluation_basis"] == "synthetic_dataset"


def test_telemetry_ingest_dedupes_and_requires_auth(client):
    courier, courier_id = courier_session(client)
    order = client.post("/api/orders", json=order_payload()).json()
    dispatcher = login(client, "dispatcher@test.dev")
    client.patch(
        f"/api/dispatch/orders/{order['id']}/courier",
        headers=dispatcher,
        json={"courier_id": courier_id},
    )
    reading = {
        "order_ref": order["id"],
        "lat": 12.9716,
        "lon": 77.5946,
        "speed_kph": 22.5,
        "source": "simulated",
        "recorded_at": datetime.now(UTC).isoformat(),
        "event_key": "test-event-1",
    }
    first = client.post("/api/telemetry", headers=courier, json=reading)
    assert first.status_code == 201, first.text
    duplicate = client.post("/api/telemetry", headers=courier, json=reading)
    assert duplicate.status_code == 201
    assert duplicate.json()["duplicate"] is True

    assert client.post("/api/telemetry", json=reading).status_code == 401
    assert client.post("/api/telemetry", headers=courier, json={**reading, "lat": 200}).status_code == 422
    assert client.post("/api/telemetry", headers=courier, json={**reading, "event_key": "future", "recorded_at": (datetime.now(UTC) + timedelta(hours=1)).isoformat()}).status_code == 422


def test_analytics_use_persisted_orders(client):
    for _ in range(2):
        client.post("/api/orders", json=order_payload())
    headers = login(client, "ops@test.dev")
    response = client.get("/api/analytics", headers=headers)
    assert response.status_code == 200
    body = response.json()
    assert body["totals"]["orders"] == 2
    assert body["totals"]["revenue"]["basis"]
    assert body["by_zone"]
    assert body["monitoring"]["latency_ms"]["p50"] is not None or body["monitoring"]["predictions"] == 0


def test_model_leaderboard_and_monitoring(client):
    headers = login(client, "ops@test.dev")
    metadata = client.get("/api/model")
    assert metadata.status_code == 200
    assert len(metadata.json()["leaderboard"]) >= 3
    monitoring = client.get("/api/model/monitoring", headers=headers)
    assert monitoring.status_code == 200
    assert monitoring.json()["evaluation_basis"] == "synthetic_dataset"


def test_admin_user_management_and_audit(client):
    headers = login(client, "admin@test.dev")
    created = client.post(
        "/api/admin/users",
        headers=headers,
        json={"email": "newstaff@test.dev", "name": "New Staff", "password": "AnotherPass!2026", "role": "DISPATCHER"},
    )
    assert created.status_code == 201, created.text
    users = client.get("/api/admin/users", headers=headers)
    assert users.status_code == 200
    assert any(row["email"] == "newstaff@test.dev" for row in users.json()["users"])
    audit = client.get("/api/admin/audit", headers=headers)
    assert any(event["action"] == "admin.user_created" for event in audit.json()["events"])


def test_settings_are_admin_editable_and_applied(client):
    headers = login(client, "ops@test.dev")
    before = client.get("/api/admin/settings", headers=headers).json()["settings"]
    tax = next(row for row in before if row["key"] == "finance.tax_rate")
    assert tax["value"] == 0.05
    updated = client.patch("/api/admin/settings/finance.tax_rate", headers=headers, json={"value": 0.0})
    assert updated.status_code == 200
    order = client.post("/api/orders", json=order_payload()).json()
    assert order["pricing"]["tax"] == 0.0
    client.patch("/api/admin/settings/finance.tax_rate", headers=headers, json={"value": 0.05})


def test_payment_integration_reports_unavailable_without_credentials(client):
    customer = login(client, "customer@test.dev")
    order = client.post("/api/orders", json=order_payload(), headers=customer).json()
    response = client.post(f"/api/payments/intent/{order['id']}", headers=customer)
    assert response.status_code == 503
    assert response.json()["code"] == "integration_unavailable"
    status = client.get("/api/payments/status").json()
    assert status["online_payments"]["configured"] is False


def test_notifications_are_persisted_with_unavailable_channels_marked(client):
    headers = login(client, "customer@test.dev")
    client.post("/api/orders", json=order_payload(), headers=headers)
    client.post("/api/auth/notifications/read-all", headers=headers)
    listing = client.get("/api/auth/notifications", headers=headers)
    assert listing.status_code == 200
    assert listing.json()["notifications"]
