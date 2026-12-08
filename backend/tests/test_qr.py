"""Proof-of-delivery security: tamper, replay, expiry, cross-order, concurrency."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from conftest import courier_session, login, order_payload

from app.db import SessionLocal, utcnow
from app.models import QrCredential
from app.services import orders as orders_service
from app.services import qr


def _dispatched_order(client) -> tuple[dict, dict[str, str], dict[str, str]]:
    courier, courier_id = courier_session(client)
    dispatcher = login(client, "dispatcher@test.dev")
    order = client.post("/api/orders", json=order_payload()).json()
    dispatched = client.post(
        f"/api/orders/{order['id']}/dispatch",
        headers=dispatcher,
        json={"courier_id": courier_id},
    )
    assert dispatched.status_code == 200, dispatched.text
    # The pass is a bearer credential: fetch it as the signed-in courier/dispatcher.
    detail = client.get(f"/api/orders/{order['id']}", headers=courier).json()
    assert detail["qr"]["payload"], "courier should receive the delivery pass"
    return detail, dispatcher, courier


def test_valid_token_completes_and_replay_is_rejected(client):
    detail, _, courier = _dispatched_order(client)
    payload = detail["qr"]["payload"]
    first = client.post(f"/api/orders/{detail['id']}/verify", headers=courier, json={"payload": payload})
    assert first.status_code == 200, first.text
    replay = client.post(f"/api/orders/{detail['id']}/verify", headers=courier, json={"payload": payload})
    assert replay.status_code == 409


def test_tampered_token_is_rejected(client):
    detail, _, courier = _dispatched_order(client)
    parts = detail["qr"]["payload"].split("|")
    parts[-1] = "0" * len(parts[-1])
    response = client.post(
        f"/api/orders/{detail['id']}/verify", headers=courier, json={"payload": "|".join(parts)}
    )
    assert response.status_code == 400
    assert response.json()["code"] == "qr_invalid"
    assert client.get(f"/api/orders/{detail['id']}").json()["status"] == "IN_TRANSIT"


def test_token_for_another_order_is_rejected(client):
    first, _, courier = _dispatched_order(client)
    second, _, _ = _dispatched_order(client)
    response = client.post(
        f"/api/orders/{second['id']}/verify", headers=courier, json={"payload": first["qr"]["payload"]}
    )
    assert response.status_code == 400
    assert response.json()["code"] == "qr_wrong_order"


def test_expired_token_is_rejected(client):
    detail, _, courier = _dispatched_order(client)
    db = SessionLocal()
    try:
        credential = db.query(QrCredential).filter(QrCredential.order_id == detail["id"]).one()
        credential.expires_at = utcnow() - timedelta(minutes=1)
        db.commit()
    finally:
        db.close()
    response = client.post(
        f"/api/orders/{detail['id']}/verify", headers=courier, json={"payload": detail["qr"]["payload"]}
    )
    assert response.status_code == 400
    assert response.json()["code"] == "qr_expired"


def test_revoked_token_is_rejected_and_rotated_pass_works(client):
    detail, _, courier = _dispatched_order(client)
    rotated = client.post(f"/api/orders/{detail['id']}/qr/rotate", headers=courier)
    assert rotated.status_code == 200
    new_payload = rotated.json()["qr"]["payload"]
    assert new_payload != detail["qr"]["payload"]
    stale = client.post(
        f"/api/orders/{detail['id']}/verify", headers=courier, json={"payload": detail["qr"]["payload"]}
    )
    assert stale.status_code == 400
    assert stale.json()["code"] == "qr_stale"
    fresh = client.post(f"/api/orders/{detail['id']}/verify", headers=courier, json={"payload": new_payload})
    assert fresh.status_code == 200


def test_verify_requires_courier_or_staff_role(client):
    detail, _, _ = _dispatched_order(client)
    customer = login(client, "customer@test.dev")
    response = client.post(
        f"/api/orders/{detail['id']}/verify", headers=customer, json={"payload": detail["qr"]["payload"]}
    )
    assert response.status_code == 403


def test_concurrent_verification_completes_exactly_once(client):
    detail, _, courier = _dispatched_order(client)
    payload = detail["qr"]["payload"]

    def attempt() -> int:
        db = SessionLocal()
        try:
            order = orders_service.find_order(db, detail["id"])
            qr.verify(db, order, payload)
            return 200
        except Exception as exc:  # noqa: BLE001 - status is what matters
            return getattr(exc, "status_code", 409)
        finally:
            db.close()

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: attempt(), range(4)))

    assert results.count(200) == 1, results
    final = client.get(f"/api/orders/{detail['id']}").json()
    assert final["status"] == "COMPLETED"
