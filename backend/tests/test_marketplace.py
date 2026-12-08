"""Marketplace acceptance tests: merchant isolation, stock, tracking privacy."""
from __future__ import annotations

import pytest
from conftest import PASSWORD, login, order_payload

from app.core.security import hash_password
from app.db import SessionLocal
from app.models import Order, Product, Store, User

MERCHANT_A = "shop-a@test.dev"
MERCHANT_B = "shop-b@test.dev"


def _store(owner_email: str, store_id: str, *, status: str = "APPROVED", product_id: str | None = None) -> str:
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.email == owner_email).first()
        if user is None:
            user = User(
                email=owner_email,
                name="Shop Owner",
                role="MERCHANT",
                password_hash=hash_password(PASSWORD),
            )
            db.add(user)
            db.flush()
        store = Store(
            id=store_id,
            owner_id=user.id,
            name=f"Store {store_id}",
            category="Fruits & Vegetables",
            category_slug="fruits-vegetables",
            zone_id="indiranagar",
            lat=12.97,
            lon=77.64,
            status=status,
            is_accepting_orders=status == "APPROVED",
            min_order=0,
            prep_minutes=5,
        )
        db.add(store)
        db.flush()
        if product_id:
            existing = db.get(Product, product_id)
            if existing is None:
                db.add(
                    Product(
                        id=product_id,
                        store_id=store.id,
                        name="Test Apple",
                        brand="Test Farm",
                        category="Fruits & Vegetables",
                        category_slug="fruits-vegetables",
                        price=50,
                        mrp=60,
                        unit="1 kg",
                        stock=3,
                        low_stock_threshold=2,
                    )
                )
            else:
                existing.store_id = store.id
                existing.stock = 3
                existing.is_active = True
        db.commit()
        return store.id
    finally:
        db.close()


def _stock(product_id: str) -> int:
    db = SessionLocal()
    try:
        return db.get(Product, product_id).stock
    finally:
        db.close()


def test_unapproved_merchant_cannot_publish(client):
    _store(MERCHANT_A, "pending-store", status="PENDING", product_id="pending-apple")
    public = client.get("/api/shop/products").json()["products"]
    assert all(item["store_id"] != "pending-store" for item in public)
    stores = client.get("/api/shop/stores").json()["stores"]
    assert all(store["id"] != "pending-store" for store in stores)

    headers = login(client, MERCHANT_A)
    blocked = client.post(
        "/api/merchant/products",
        headers=headers,
        json={"name": "Nope", "price": 10, "stock": 1},
    )
    assert blocked.status_code == 403
    assert blocked.json()["code"] == "merchant_not_approved"


def test_merchant_cannot_touch_another_store(client):
    _store(MERCHANT_A, "store-a", product_id="store-a-apple")
    _store(MERCHANT_B, "store-b", product_id="store-b-apple")

    headers = login(client, MERCHANT_A)
    cross = client.patch(
        "/api/merchant/products/store-b-apple",
        headers=headers,
        json={"name": "Hijacked", "price": 1, "stock": 10},
    )
    assert cross.status_code == 404

    inventory = client.get("/api/merchant/inventory", headers=headers).json()
    assert all(row["id"] != "store-b-apple" for row in inventory["products"])


def test_buyer_and_merchant_roles_are_separated(client):
    _store(MERCHANT_A, "store-a", product_id="store-a-apple")
    buyer = login(client, "customer@test.dev")
    assert client.get("/api/merchant/dashboard", headers=buyer).status_code == 403
    assert client.get("/api/admin/merchants", headers=buyer).status_code == 403

    merchant = login(client, MERCHANT_A)
    assert client.get("/api/admin/merchants", headers=merchant).status_code == 403
    dashboard = client.get("/api/merchant/dashboard", headers=merchant)
    assert dashboard.status_code == 200
    assert dashboard.json()["store"]["id"] == "store-a"


def test_order_reserves_stock_and_merchant_lifecycle(client):
    _store(MERCHANT_A, "store-a", product_id="store-a-apple")
    assert _stock("store-a-apple") == 3

    created = client.post(
        "/api/orders",
        json=order_payload(
            store_id="store-a",
            items=[{"product_id": "store-a-apple", "quantity": 2}],
        ),
    )
    assert created.status_code == 201, created.text
    code = created.json()["code"]
    assert _stock("store-a-apple") == 1

    headers = login(client, MERCHANT_A)
    accepted = client.post(f"/api/merchant/orders/{code}/accept", headers=headers)
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["order"]["status"] == "CONFIRMED"

    preparing = client.post(f"/api/merchant/orders/{code}/preparing", headers=headers)
    assert preparing.json()["order"]["status"] == "PREPARING"
    packed = client.post(f"/api/merchant/orders/{code}/packed", headers=headers)
    assert packed.json()["order"]["status"] == "PACKED"

    logged = client.post(
        f"/api/dispatch/orders/{code}/exception",
        headers=login(client, "dispatcher@test.dev"),
        json={"reason": "Customer unreachable"},
    )
    assert logged.status_code in (200, 201)


def test_stock_cannot_go_negative(client):
    _store(MERCHANT_A, "store-a", product_id="store-a-apple")
    first = client.post(
        "/api/orders",
        json=order_payload(store_id="store-a", items=[{"product_id": "store-a-apple", "quantity": 3}]),
    )
    assert first.status_code == 201, first.text
    assert _stock("store-a-apple") == 0

    oversell = client.post(
        "/api/orders",
        json=order_payload(store_id="store-a", items=[{"product_id": "store-a-apple", "quantity": 1}]),
    )
    assert oversell.status_code in (409, 422)
    assert _stock("store-a-apple") == 0


def test_public_tracking_hides_qr_and_phone(client):
    _store(MERCHANT_A, "store-a", product_id="store-a-apple")
    created = client.post(
        "/api/orders",
        json=order_payload(
            store_id="store-a",
            customer_phone="+91 98765 43210",
            items=[{"product_id": "store-a-apple", "quantity": 1}],
        ),
    )
    assert created.status_code == 201, created.text
    code = created.json()["code"]

    client.cookies.clear()
    public = client.get(f"/api/orders/{code}")
    assert public.status_code == 200
    body = public.json()
    assert body["qr"]["payload"] == ""
    assert "98765" not in body["customer"]["phone"]
    assert body["customer"]["phone"].endswith("210")
    tracking = client.get(f"/api/orders/{code}/track")
    assert tracking.status_code == 200
    assert "qr" not in tracking.json()


def test_order_rejected_by_merchant_restocks(client):
    _store(MERCHANT_A, "store-a", product_id="store-a-apple")
    created = client.post(
        "/api/orders",
        json=order_payload(store_id="store-a", items=[{"product_id": "store-a-apple", "quantity": 2}]),
    )
    code = created.json()["code"]
    assert _stock("store-a-apple") == 1

    headers = login(client, MERCHANT_A)
    rejected = client.post(
        f"/api/merchant/orders/{code}/reject",
        headers=headers,
        json={"reason": "Item damaged in the store"},
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["order"]["status"] == "CANCELLED"
    assert _stock("store-a-apple") == 3


def test_wishlist_and_review_rules(client):
    _store(MERCHANT_A, "store-a", product_id="store-a-apple")
    headers = login(client, "customer@test.dev")
    added = client.post("/api/wishlist", headers=headers, json={"product_id": "store-a-apple"})
    assert added.status_code == 201
    items = client.get("/api/wishlist", headers=headers).json()["items"]
    assert [item["id"] for item in items] == ["store-a-apple"]

    customer = client.post(
        "/api/orders",
        headers=headers,
        json=order_payload(store_id="store-a", items=[{"product_id": "store-a-apple", "quantity": 1}]),
    )
    assert customer.status_code == 201, customer.text
    code = customer.json()["code"]
    premature = client.post(
        "/api/reviews",
        headers=headers,
        json={"order_code": code, "rating": 5, "comment": "Nice"},
    )
    assert premature.status_code == 409

    db = SessionLocal()
    try:
        order = db.query(Order).filter(Order.code == code).first()
        order.status = "COMPLETED"
        db.commit()
    finally:
        db.close()
    review = client.post(
        "/api/reviews",
        headers=headers,
        json={"order_code": code, "rating": 5, "comment": "Fresh produce, quick delivery."},
    )
    assert review.status_code == 201, review.text
    duplicate = client.post(
        "/api/reviews",
        headers=headers,
        json={"order_code": code, "rating": 4, "comment": "Again"},
    )
    assert duplicate.status_code == 409


@pytest.mark.parametrize("status", ["APPROVED"])
def test_admin_can_approve_pending_store(client, status):
    _store(MERCHANT_A, "pending-store", status="PENDING")
    headers = login(client, "admin@test.dev")
    decision = client.post(
        "/api/admin/merchants/pending-store/decision",
        headers=headers,
        json={"status": status, "reason": "Documents verified"},
    )
    assert decision.status_code == 200, decision.text
    public = client.get("/api/shop/stores").json()["stores"]
    assert any(store["id"] == "pending-store" for store in public)
