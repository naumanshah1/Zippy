"""Demo/reference data bootstrap and backward-compatible backfills.

Runs on startup and is idempotent: existing orders, users and reference rows are
never deleted or reset. Only missing reference data, demo accounts (outside
production) and legacy-row backfills are created.
"""
from __future__ import annotations

import os
import random
from datetime import timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.config import COURIERS as SEED_COURIERS
from app.config import PRODUCTS as SEED_PRODUCTS
from app.config import ZONES as SEED_ZONES
from app.core.security import hash_password
from app.core.settings import settings
from app.db import utcnow
from app.marketplace_seed import (
    CATEGORY_IMAGES,
    LEGACY_CATEGORY_SLUGS,
    MARKETPLACE_CATEGORIES,
    MARKETPLACE_STORES,
)
from app.models import (
    Courier,
    Order,
    OrderEvent,
    Product,
    ProductCategory,
    Setting,
    Store,
    User,
    Zone,
)
from app.services import catalog, qr
from app.services import orders as orders_service

DEMO_PASSWORD = os.getenv("ZIPPY_DEMO_PASSWORD", "ZippyDemo!2026")
DEMO_USERS = [
    ("admin@zippy.dev", "Aarav Sharma", "SUPER_ADMIN", None),
    ("ops@zippy.dev", "Meera Krishnan", "OPS_MANAGER", None),
    ("dispatcher@zippy.dev", "Rahul Verma", "DISPATCHER", None),
    ("courier@zippy.dev", "Arjun Rao", "COURIER", "CR-041"),
    ("customer@zippy.dev", "Ananya Iyer", "CUSTOMER", None),
]


def seed_reference(db: Session) -> None:
    if db.query(Zone).count() == 0:
        for zone in SEED_ZONES:
            db.add(
                Zone(
                    id=zone["id"],
                    name=zone["name"],
                    city_type=zone["city_type"],
                    lat=zone["lat"],
                    lon=zone["lon"],
                    hub=zone["hub"],
                    hub_lat=zone["hub_lat"],
                    hub_lon=zone["hub_lon"],
                    sla_minutes=zone["sla_minutes"],
                    delivery_fee=29 if zone["city_type"] == "Urban" else 39,
                )
            )
    if db.query(Product).count() == 0:
        for product in SEED_PRODUCTS:
            db.add(
                Product(
                    id=product["id"],
                    name=product["name"],
                    category=product["category"],
                    price=product["price"],
                    prep_time=product["prep_time"],
                    weight_g=product["weight_g"],
                    emoji=product["emoji"],
                    description=product["description"],
                )
            )
    if db.query(Courier).count() == 0:
        for index, courier in enumerate(SEED_COURIERS):
            db.add(
                Courier(
                    id=courier["id"],
                    name=courier["name"],
                    age=courier["age"],
                    rating=courier["rating"],
                    vehicle_condition=courier["vehicle_condition"],
                    vehicle_type="Bicycle" if index == 5 else "Scooter" if index == 3 else "Motorcycle",
                    phone=f"+91 90000 1{index:04d}",
                )
            )
    if db.query(Setting).count() == 0:
        from app.services.settings_store import DEFAULTS

        for key, meta in DEFAULTS.items():
            db.add(Setting(key=key, value={"value": meta["value"]}, description=meta["description"]))
    db.commit()


def seed_marketplace(db: Session) -> int:
    """Shopping categories (always) and demo stores/products (non-production)."""
    if db.query(ProductCategory).count() == 0:
        for order, (slug, name, icon) in enumerate(MARKETPLACE_CATEGORIES):
            db.add(
                ProductCategory(
                    id=slug,
                    name=name,
                    icon=icon,
                    image_url=CATEGORY_IMAGES.get(slug, ""),
                    sort_order=order,
                )
            )
        db.commit()

    # Legacy rows gain the marketplace metadata used by cards and filters.
    for product in db.query(Product).filter(Product.store_id == "").all():
        slug = LEGACY_CATEGORY_SLUGS.get(product.category, "groceries")
        if product.category_slug != slug:
            product.category_slug = slug
        if not product.image_url:
            product.image_url = CATEGORY_IMAGES.get(slug, "")
        if not product.mrp:
            product.mrp = product.price
        if not product.unit:
            product.unit = f"{product.weight_g} g" if product.weight_g else "1 pack"
    db.commit()

    if settings.is_production or not settings.demo_data:
        return 0

    created = 0
    for spec in MARKETPLACE_STORES:
        owner = db.query(User).filter(User.email == spec["owner_email"]).first()
        if owner is None:
            owner = User(
                email=spec["owner_email"],
                name=spec["owner_name"],
                phone=spec["phone"],
                password_hash=hash_password(DEMO_PASSWORD),
                role="MERCHANT",
            )
            db.add(owner)
            db.flush()
        elif owner.role == "CUSTOMER":
            owner.role = "MERCHANT"

        store = db.get(Store, spec["id"])
        if store is None:
            zone = next((zone for zone in SEED_ZONES if zone["id"] == spec["zone_id"]), SEED_ZONES[0])
            store = Store(
                id=spec["id"],
                owner_id=owner.id,
                name=spec["name"],
                tagline=spec["tagline"],
                description=spec["description"],
                category=spec["category"],
                category_slug=spec["category_slug"],
                logo_url=CATEGORY_IMAGES.get(spec["category_slug"], ""),
                banner_url=CATEGORY_IMAGES.get(spec["category_slug"], ""),
                phone=spec["phone"],
                email=spec["owner_email"],
                address_line=spec["address_line"],
                city="Bengaluru",
                state="Karnataka",
                pincode=spec["pincode"],
                zone_id=spec["zone_id"],
                lat=zone["lat"],
                lon=zone["lon"],
                opens_at=spec["opens_at"],
                closes_at=spec["closes_at"],
                status=spec.get("status", "APPROVED"),
                min_order=spec["min_order"],
                prep_minutes=spec["prep_minutes"],
                rating=spec["rating"],
                is_accepting_orders=spec.get("status", "APPROVED") == "APPROVED",
                approved_at=utcnow() if spec.get("status", "APPROVED") == "APPROVED" else None,
            )
            db.add(store)
            db.flush()
            created += 1

        for suffix, name, brand, price, mrp, unit, stock, emoji, description in spec["products"]:
            product_id = f"{spec['id']}-{suffix}"
            if db.get(Product, product_id) is not None:
                continue
            db.add(
                Product(
                    id=product_id,
                    store_id=spec["id"],
                    name=name,
                    brand=brand,
                    category=spec["category"],
                    category_slug=spec["category_slug"],
                    price=price,
                    mrp=mrp,
                    unit=unit,
                    sku=f"{spec['id'][:6].upper()}-{suffix.upper()}",
                    prep_time=max(2, spec["prep_minutes"] // 3),
                    weight_g=0,
                    emoji=emoji,
                    description=description,
                    image_url=CATEGORY_IMAGES.get(spec["category_slug"], ""),
                    stock=stock,
                    low_stock_threshold=max(3, stock // 12),
                    rating=round(min(5.0, spec["rating"] or 4.2), 1),
                    review_count=0,
                    is_active=True,
                )
            )
    db.commit()
    return created


def seed_users(db: Session) -> list[dict[str, str]]:
    """Create documented demo accounts outside production only."""
    if settings.is_production or not settings.demo_data:
        return []
    created: list[dict[str, str]] = []
    for email, name, role, courier_id in DEMO_USERS:
        user = db.query(User).filter(User.email == email).first()
        if user is None:
            user = User(
                email=email,
                name=name,
                phone="+91 90000 00000",
                password_hash=hash_password(DEMO_PASSWORD),
                role=role,
            )
            db.add(user)
            db.flush()
            created.append({"email": email, "password": DEMO_PASSWORD, "role": role})
        if courier_id:
            courier = db.get(Courier, courier_id)
            if courier is not None and courier.user_id is None:
                courier.user_id = user.id
    db.commit()
    return created


def _issue_credentials(db: Session) -> None:
    for order in db.query(Order).all():
        if order.qr_credential is None:
            qr.ensure_credential(db, order, commit=False)
    db.commit()


def backfill_orders(db: Session) -> int:
    """Make legacy rows consistent with the new schema without destroying data."""
    changed = 0
    for order in db.query(Order).all():
        dirty = False
        if not order.store_id and order.items:
            first = db.get(Product, str(order.items[0].get("product_id", "")))
            if first is not None and first.store_id:
                store = db.get(Store, first.store_id)
                if store is not None:
                    order.store_id = store.id
                    order.store_name = store.name
                    order.pickup_label = store.name
                    order.pickup_lat = store.lat
                    order.pickup_lon = store.lon
                    dirty = True
        if not order.total:
            subtotal = order.subtotal or 0.0
            fee = 0.0 if subtotal >= 499 else 29.0
            tax = round(subtotal * 0.05, 2)
            order.delivery_fee = fee
            order.tax = tax
            order.total = round(subtotal + fee + tax, 2)
            dirty = True
        if not order.payment_method:
            order.payment_method = "COD"
            order.payment_status = "paid" if order.status == "COMPLETED" else "cod_pending"
            dirty = True
        if order.status == "COMPLETED" and order.payment_status == "cod_pending":
            order.payment_status = "paid"
            dirty = True
        if not order.events:
            db.add(
                OrderEvent(
                    order_id=order.id,
                    from_status="",
                    to_status="PRE_DELIVERY",
                    action="order_created",
                    actor_role="SYSTEM",
                    source="migration",
                    note="Order imported from the pre-2.0 schema",
                    created_at=order.created_at,
                )
            )
            if order.dispatched_at is not None:
                db.add(
                    OrderEvent(
                        order_id=order.id,
                        from_status="PRE_DELIVERY",
                        to_status="IN_TRANSIT",
                        action="courier_dispatched",
                        actor_role="SYSTEM",
                        source="migration",
                        created_at=order.dispatched_at,
                    )
                )
            if order.status == "COMPLETED" and order.completed_at is not None:
                db.add(
                    OrderEvent(
                        order_id=order.id,
                        from_status="IN_TRANSIT",
                        to_status="COMPLETED",
                        action="proof_of_delivery",
                        actor_role="SYSTEM",
                        source="migration",
                        created_at=order.completed_at,
                    )
                )
            dirty = True
        if dirty:
            changed += 1
    db.commit()
    _issue_credentials(db)
    return changed


DEMO_PLAN = [
    (0, "PRE_DELIVERY", 4, dict(traffic_density="Medium", weather="Sunny", vehicle_type="Motorcycle", festival=False, multiple_deliveries=0)),
    (1, "PRE_DELIVERY", 9, dict(traffic_density="High", weather="Cloudy", vehicle_type="Scooter", festival=False, multiple_deliveries=1)),
    (4, "PRE_DELIVERY", 2, dict(traffic_density="Low", weather="Sunny", vehicle_type="Motorcycle", festival=True, multiple_deliveries=0)),
    (2, "IN_TRANSIT", 21, dict(traffic_density="High", weather="Fog", vehicle_type="Motorcycle", festival=False, multiple_deliveries=2)),
    (5, "IN_TRANSIT", 16, dict(traffic_density="Jam", weather="Stormy", vehicle_type="Bicycle", festival=True, multiple_deliveries=3)),
    (7, "IN_TRANSIT", 12, dict(traffic_density="Low", weather="Sunny", vehicle_type="Bicycle", festival=False, multiple_deliveries=0)),
    (3, "COMPLETED", 58, dict(traffic_density="Medium", weather="Sunny", vehicle_type="Motorcycle", festival=False, multiple_deliveries=0)),
    (6, "COMPLETED", 74, dict(traffic_density="High", weather="Stormy", vehicle_type="Scooter", festival=False, multiple_deliveries=1)),
    (8, "COMPLETED", 39, dict(traffic_density="Low", weather="Cloudy", vehicle_type="Motorcycle", festival=True, multiple_deliveries=0)),
    (9, "COMPLETED", 95, dict(traffic_density="Jam", weather="Fog", vehicle_type="Motorcycle", festival=False, multiple_deliveries=2)),
    (10, "COMPLETED", 47, dict(traffic_density="Low", weather="Sunny", vehicle_type="Bicycle", festival=False, multiple_deliveries=0)),
]

DEMO_CATALOG = [
    ("food-dosa", "food-coffee"),
    ("food-biryani", "food-coffee"),
    ("grocery-milk", "grocery-banana", "grocery-eggs"),
    ("parcel-docs",),
    ("parcel-electronics", "parcel-gift"),
    ("grocery-atta", "grocery-milk"),
    ("food-bisibele",),
    ("parcel-pharmacy",),
    ("food-biryani", "food-bisibele"),
    ("grocery-banana", "grocery-eggs", "grocery-milk"),
    ("parcel-gift",),
]

DEMO_CUSTOMERS = [
    ("Ananya Iyer", "+91 98860 41221"),
    ("Rohit Menon", "+91 98450 77812"),
    ("Priya Deshpande", "+91 99001 20345"),
    ("Karthik Reddy", "+91 90080 55123"),
    ("Neha Gupta", "+91 97400 88190"),
    ("Vikram Bhat", "+91 99640 33210"),
    ("Sana Ali", "+91 91480 77655"),
    ("Deepak Shetty", "+91 96320 11478"),
    ("Ishita Roy", "+91 90190 44322"),
    ("Aditya Varma", "+91 98440 90312"),
    ("Lakshmi Prasad", "+91 99800 12094"),
]

DEMO_ADDRESSES = {
    "indiranagar": "Flat 4B, 12th Main, Indiranagar",
    "koramangala": "5th Block, 80 Feet Road, Koramangala",
    "whitefield": "Prestige Shantiniketan, Whitefield",
    "yelahanka": "Sector 2, New Town, Yelahanka",
    "electronic-city": "Neeladri Road, Electronic City Phase 1",
    "jayanagar": "4th Block, Jayanagar",
    "hebbal": "Mantri Mall Road, Hebbal",
    "marathahalli": "Outer Ring Road, Marathahalli",
}


def seed_demo_orders(db: Session) -> int:
    if not settings.demo_data or settings.is_production:
        return 0
    if db.query(Order).count() > 0:
        return 0

    from app.ml.engine import get_engine

    get_engine().ensure_model()
    rng = random.Random(2026)
    couriers = catalog.list_couriers(db)
    customer_user = db.query(User).filter(User.email == "customer@zippy.dev").first()
    now = utcnow()
    created = 0
    stores = db.query(Store).filter(Store.status == "APPROVED").order_by(Store.id).all()
    for index, (zone_index, status, minutes_ago, conditions) in enumerate(DEMO_PLAN):
        store = stores[index % len(stores)] if stores else None
        if store is not None:
            zone = catalog.get_zone(db, store.zone_id)
            store_products = (
                db.query(Product)
                .filter(Product.store_id == store.id, Product.is_active.is_(True))
                .order_by(Product.id)
                .all()
            )
            start = index % max(1, len(store_products))
            picked = store_products[start : start + 2] or store_products[:2]
            items = [
                {"product_id": row.id, "quantity": 1 + ((index + position) % 2)}
                for position, row in enumerate(picked)
            ]
        else:
            zone = catalog.get_zone(db, SEED_ZONES[zone_index % len(SEED_ZONES)]["id"])
            product_ids = DEMO_CATALOG[index % len(DEMO_CATALOG)]
            items = [{"product_id": pid, "quantity": 1 + (index % 2)} for pid in product_ids]
        courier = dict(couriers[index % len(couriers)])
        customer_name, phone = DEMO_CUSTOMERS[index % len(DEMO_CUSTOMERS)]
        created_at = now - timedelta(minutes=minutes_ago)
        order = orders_service.build_order(
            db,
            items=items,
            zone=zone,
            traffic_density=conditions["traffic_density"],
            weather=conditions["weather"],
            vehicle_type=conditions["vehicle_type"],
            festival=conditions["festival"],
            multiple_deliveries=conditions["multiple_deliveries"],
            customer={
                "name": customer_name,
                "phone": phone,
                "address": DEMO_ADDRESSES.get(zone["id"], f"{zone['name']}, Bengaluru"),
                "notes": "Leave at the door" if index % 3 == 0 else "",
            },
            courier=courier,
            user=customer_user,
            created_at=created_at,
            store=store,
        )
        order.eta_minutes = round(order.eta_minutes * rng.uniform(0.95, 1.05), 1)

        if status in ("IN_TRANSIT", "COMPLETED"):
            order.dispatched_at = created_at + timedelta(minutes=max(2, order.prep_time_min * 0.6))
            db.add(
                OrderEvent(
                    order_id=order.id,
                    from_status="PRE_DELIVERY",
                    to_status="IN_TRANSIT",
                    action="courier_dispatched",
                    actor_role="DISPATCHER",
                    source="demo_seed",
                    note="Courier departed the dark-store hub",
                    created_at=order.dispatched_at,
                )
            )
        if status == "COMPLETED":
            actual = max(6.0, round(order.eta_minutes * rng.uniform(0.82, 1.28), 1))
            elapsed = (now - created_at).total_seconds() / 60
            order.completed_at = created_at + timedelta(minutes=min(actual, max(5.0, elapsed - 1)))
            order.actual_minutes = actual
            order.sla_met = actual <= order.sla_minutes
            order.status = "COMPLETED"
            order.payment_status = "paid"
            db.add(
                OrderEvent(
                    order_id=order.id,
                    from_status="IN_TRANSIT",
                    to_status="COMPLETED",
                    action="proof_of_delivery",
                    actor_role="COURIER",
                    source="demo_seed",
                    note="QR pass verified at the doorstep",
                    created_at=order.completed_at,
                )
            )
            # Demo customers must not be able to reuse a consumed pass.
            if order.qr_credential is not None:
                order.qr_credential.used_at = order.completed_at
        elif status == "IN_TRANSIT":
            order.status = "IN_TRANSIT"
        db.commit()
        created += 1

    # Telemetry trail for live orders so the ops map has genuine persisted points.
    from app.models import TelemetryEvent

    for order in db.query(Order).filter(Order.status == "IN_TRANSIT").all():
        for step in range(3):
            fraction = (step + 1) / 4
            stamp = now - timedelta(minutes=6 - step * 2)
            db.add(
                TelemetryEvent(
                    order_id=order.id,
                    courier_id=order.courier_id,
                    device_id="zippy-courier-demo",
                    lat=order.pickup_lat + (order.dropoff_lat - order.pickup_lat) * fraction,
                    lon=order.pickup_lon + (order.dropoff_lon - order.pickup_lon) * fraction,
                    speed_kph=round(18 + 8 * fraction, 1),
                    heading=round(45 + 60 * fraction, 1),
                    battery_pct=88 - step * 2,
                    source="simulated",
                    event_key=f"{order.id}-seed-{step}",
                    recorded_at=stamp,
                )
            )
    db.commit()
    return created


def seed_all(db: Session) -> dict[str, Any]:
    seed_reference(db)
    demo_accounts = seed_users(db)
    marketplace_stores = seed_marketplace(db)
    backfilled = backfill_orders(db)
    seeded_orders = seed_demo_orders(db)
    return {
        "demo_accounts": demo_accounts,
        "marketplace_stores": marketplace_stores,
        "backfilled_orders": backfilled,
        "seeded_orders": seeded_orders,
    }
