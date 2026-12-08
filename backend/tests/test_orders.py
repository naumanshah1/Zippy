"""Order creation, server-side pricing and the lifecycle state machine."""
from __future__ import annotations

from conftest import courier_session, login, order_payload


def test_order_pricing_is_computed_server_side(client):
    response = client.post(
        "/api/orders",
        json=order_payload(items=[{"product_id": "food-biryani", "quantity": 2}], total=1, subtotal=1),
    )
    assert response.status_code == 201, response.text
    body = response.json()
    pricing = body["pricing"]
    # 2 x ₹289 biryani = ₹578, above the free-delivery threshold.
    assert pricing["subtotal"] == 578.0
    assert pricing["delivery_fee"] == 0.0
    assert pricing["tax"] == round(578.0 * 0.05, 2)
    assert pricing["total"] == round(578.0 + pricing["tax"], 2)
    assert body["prediction"]["eta_minutes"] > 0
    assert body["prediction"]["factors"]
    assert body["qr"]["payload"].startswith("ZIPPY-POD|v2|")


def test_unknown_product_and_zone_are_rejected(client):
    assert client.post("/api/orders", json=order_payload(items=[{"product_id": "nope", "quantity": 1}])).status_code == 404
    assert client.post("/api/orders", json=order_payload(zone_id="atlantis")).status_code == 404


def test_quantity_limits_are_enforced(client):
    response = client.post("/api/orders", json=order_payload(items=[{"product_id": "food-dosa", "quantity": 40}]))
    assert response.status_code == 422


def test_invalid_transition_is_rejected(client):
    order = client.post("/api/orders", json=order_payload()).json()
    headers = login(client, "dispatcher@test.dev")
    first = client.post(f"/api/orders/{order['id']}/dispatch", headers=headers)
    assert first.status_code == 200
    # Dispatching again is an invalid transition, not a silent no-op.
    second = client.post(f"/api/orders/{order['id']}/dispatch", headers=headers)
    assert second.status_code == 409
    assert second.json()["code"] == "invalid_transition"


def test_completed_order_records_actuals(client):
    courier, courier_id = courier_session(client)
    order = client.post("/api/orders", json=order_payload()).json()
    dispatcher = login(client, "dispatcher@test.dev")
    dispatched = client.post(
        f"/api/orders/{order['id']}/dispatch", headers=dispatcher, json={"courier_id": courier_id}
    )
    assert dispatched.status_code == 200
    detail = client.get(f"/api/orders/{order['id']}", headers=courier).json()
    verify = client.post(
        f"/api/orders/{order['id']}/verify",
        headers=courier,
        json={"payload": detail["qr"]["payload"]},
    )
    assert verify.status_code == 200, verify.text
    assert verify.json()["status"] == "COMPLETED"
    assert verify.json()["actual_minutes"] is not None
    assert verify.json()["verification"]["eta_variance"] == round(
        verify.json()["actual_minutes"] - verify.json()["prediction"]["eta_minutes"], 1
    )


def test_courier_can_run_the_delivery_flow(client):
    courier, courier_id = courier_session(client)
    order = client.post("/api/orders", json=order_payload()).json()
    dispatcher = login(client, "dispatcher@test.dev")
    assigned = client.patch(
        f"/api/dispatch/orders/{order['id']}/courier",
        headers=dispatcher,
        json={"courier_id": courier_id, "note": "Assigned for pickup"},
    )
    assert assigned.status_code == 200, assigned.text
    accept = client.post(f"/api/courier/orders/{order['id']}/accept", headers=courier)
    assert accept.status_code == 200
    pickup = client.post(f"/api/courier/orders/{order['id']}/pickup", headers=courier)
    assert pickup.status_code == 200
    assert pickup.json()["order"]["status"] == "IN_TRANSIT"
    arrive = client.post(f"/api/courier/orders/{order['id']}/arrive", headers=courier)
    assert arrive.status_code == 200
    detail = client.get(f"/api/orders/{order['id']}", headers=courier).json()
    verify = client.post(
        f"/api/courier/orders/{order['id']}/verify",
        headers=courier,
        json={"payload": detail["qr"]["payload"]},
    )
    assert verify.status_code == 200
    assert verify.json()["status"] == "COMPLETED"


def test_cancel_is_terminal(client):
    order = client.post("/api/orders", json=order_payload()).json()
    dispatcher = login(client, "dispatcher@test.dev")
    cancelled = client.post(
        f"/api/orders/{order['id']}/cancel",
        headers=dispatcher,
        json={"reason": "Customer requested cancellation"},
    )
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "CANCELLED"
    assert client.post(f"/api/orders/{order['id']}/dispatch", headers=dispatcher).status_code == 409


def test_public_tracking_masks_contact_details(client):
    order = client.post("/api/orders", json=order_payload()).json()
    public = client.get(f"/api/orders/{order['code']}")
    assert public.status_code == 200
    assert "events" not in public.json()
    assert "••••" in public.json()["customer"]["phone"]
