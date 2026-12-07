"""Catalog/zone/courier access with a config fallback for read-only paths."""
from __future__ import annotations

from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import COURIERS as SEED_COURIERS
from app.config import PRODUCTS as SEED_PRODUCTS
from app.config import ZONES as SEED_ZONES
from app.core.errors import NotFoundError
from app.models import Courier, Order, Product, Zone


def zone_dict(zone: Zone) -> dict[str, Any]:
    return {
        "id": zone.id,
        "name": zone.name,
        "city_type": zone.city_type,
        "lat": zone.lat,
        "lon": zone.lon,
        "hub": zone.hub,
        "hub_lat": zone.hub_lat,
        "hub_lon": zone.hub_lon,
        "sla_minutes": zone.sla_minutes,
        "delivery_fee": zone.delivery_fee,
    }


def product_dict(product: Product) -> dict[str, Any]:
    return {
        "id": product.id,
        "name": product.name,
        "category": product.category,
        "price": product.price,
        "prep_time": product.prep_time,
        "weight_g": product.weight_g,
        "emoji": product.emoji,
        "description": product.description,
        "image_url": product.image_url,
        "stock": product.stock,
        "is_active": product.is_active,
    }


def courier_dict(courier: Courier) -> dict[str, Any]:
    return {
        "id": courier.id,
        "name": courier.name,
        "age": courier.age,
        "rating": courier.rating,
        "vehicle_type": courier.vehicle_type,
        "vehicle_condition": courier.vehicle_condition,
        "status": courier.status,
        "phone": courier.phone,
        "active_deliveries": 0,
    }


def list_zones(db: Session, *, include_inactive: bool = False) -> list[dict[str, Any]]:
    query = db.query(Zone)
    if not include_inactive:
        query = query.filter(Zone.is_active.is_(True))
    rows = query.order_by(Zone.name).all()
    if not rows:
        return [dict(zone) for zone in SEED_ZONES]
    return [zone_dict(row) for row in rows]


def get_zone(db: Session, zone_id: str) -> dict[str, Any]:
    row = db.get(Zone, zone_id)
    if row is not None and row.is_active:
        return zone_dict(row)
    for seed in SEED_ZONES:
        if seed["id"] == zone_id:
            return dict(seed)
    raise NotFoundError("That delivery zone is not part of the Zippy network.")


def list_products(db: Session, *, include_inactive: bool = False) -> list[dict[str, Any]]:
    query = db.query(Product)
    if not include_inactive:
        query = query.filter(Product.is_active.is_(True))
    rows = query.order_by(Product.category, Product.name).all()
    if not rows:
        return [dict(product) for product in SEED_PRODUCTS]
    return [product_dict(row) for row in rows]


def get_product(db: Session, product_id: str) -> dict[str, Any]:
    row = db.get(Product, product_id)
    if row is not None and row.is_active:
        return product_dict(row)
    for seed in SEED_PRODUCTS:
        if seed["id"] == product_id:
            return dict(seed)
    raise NotFoundError(f"Unknown product '{product_id}'.")


def list_couriers(db: Session, *, include_inactive: bool = False) -> list[dict[str, Any]]:
    query = db.query(Courier)
    if not include_inactive:
        query = query.filter(Courier.is_active.is_(True))
    rows = query.order_by(Courier.name).all()
    if not rows:
        return [dict(courier) for courier in SEED_COURIERS]
    active_counts = dict(
        db.query(Order.courier_id, func.count(Order.id))
        .filter(Order.status.in_(["PRE_DELIVERY", "IN_TRANSIT"]))
        .group_by(Order.courier_id)
        .all()
    )
    payload = []
    for row in rows:
        item = courier_dict(row)
        item["active_deliveries"] = int(active_counts.get(row.id, 0))
        payload.append(item)
    return payload


def get_courier(db: Session, courier_id: str) -> dict[str, Any]:
    row = db.get(Courier, courier_id)
    if row is not None:
        return courier_dict(row)
    for seed in SEED_COURIERS:
        if seed["id"] == courier_id:
            return {**seed, "vehicle_type": "Motorcycle", "status": "available", "phone": ""}
    raise NotFoundError("Courier not found.")


def pick_courier(db: Session, *, vehicle_type: str | None = None) -> dict[str, Any]:
    """Least-loaded available courier, optionally matched on vehicle type."""
    rows = db.query(Courier).filter(Courier.is_active.is_(True), Courier.status == "available").all()
    if not rows:
        rows = db.query(Courier).filter(Courier.is_active.is_(True)).all()
    if vehicle_type:
        matching = [row for row in rows if row.vehicle_type == vehicle_type]
        rows = matching or rows
    if not rows:
        return dict(SEED_COURIERS[0])
    active_counts = dict(
        db.query(Order.courier_id, func.count(Order.id))
        .filter(Order.status.in_(["PRE_DELIVERY", "IN_TRANSIT"]))
        .group_by(Order.courier_id)
        .all()
    )
    rows.sort(key=lambda row: (active_counts.get(row.id, 0), -row.rating))
    chosen = rows[0]
    payload = courier_dict(chosen)
    payload["vehicle_type"] = chosen.vehicle_type
    return payload
