"""Zippy Delivery — FastAPI backend (orders, QR PoD, dispatch, ML analytics)."""
from __future__ import annotations

import base64
import hashlib
import hmac
import io
import random
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path

import qrcode
from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import or_
from sqlalchemy.orm import Session, selectinload

from app.config import (
    APP_SECRET,
    BASE_SLA_MINUTES,
    CATEGORIES,
    COURIERS,
    COURIER_BY_ID,
    EXCEPTION_REASONS,
    PRODUCTS,
    PRODUCT_BY_ID,
    TRAFFIC_OPTIONS,
    VEHICLE_OPTIONS,
    WEATHER_OPTIONS,
    ZONES,
    ZONE_BY_ID,
)
from app.db import ExceptionLog, Order, SessionLocal, init_db, utcnow
from app.ml.engine import get_engine
from app.ml.features import prep_minutes_for
from app.schemas import ExceptionCreate, OrderCreate, PredictRequest, RetrainRequest, VerifyRequest

FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
IST = timezone(timedelta(hours=5, minutes=30))
STATUS_LABELS = {
    "PRE_DELIVERY": "Pre-Delivery",
    "IN_TRANSIT": "In-Transit",
    "COMPLETED": "Post-Delivery",
}

app = FastAPI(
    title="Zippy Delivery API",
    description="IoT-enabled last-mile delivery with ML ETA prediction and QR proof-of-delivery.",
    version="1.0.0",
)
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1):\d+",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# --------------------------------------------------------------------------- utils
def _iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    return value.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")


def _qr_data_url(payload: str) -> str:
    qr = qrcode.QRCode(version=None, error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=9, border=2)
    qr.add_data(payload)
    qr.make(fit=True)
    image = qr.make_image(fill_color="#0f172a", back_color="#ffffff")
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")


def _new_qr_payload(order_id: str) -> tuple[str, str]:
    nonce = secrets.token_hex(16)
    token = hashlib.sha256(f"{order_id}|{nonce}|{APP_SECRET}".encode("utf-8")).hexdigest()
    return token, f"ZIPPY-POD|{order_id}|{token}"


def _assign_courier(rng: random.Random | None = None) -> dict:
    chooser = rng or random
    return dict(chooser.choice(COURIERS))


def _elapsed_minutes(order: Order) -> float:
    end = order.completed_at or utcnow()
    return round(max(0.0, (end - order.created_at).total_seconds() / 60), 1)


def serialize_order(order: Order, include_qr: bool = False) -> dict:
    payload = {
        "id": order.id,
        "code": order.code,
        "status": order.status,
        "status_label": STATUS_LABELS.get(order.status, order.status),
        "customer": {
            "name": order.customer_name,
            "phone": order.customer_phone,
            "address": order.address,
            "notes": order.notes,
        },
        "zone": {
            "id": order.zone_id,
            "name": order.zone_name,
            "city_type": order.city_type,
        },
        "pickup": {"label": order.pickup_label, "lat": order.pickup_lat, "lon": order.pickup_lon},
        "dropoff": {"lat": order.dropoff_lat, "lon": order.dropoff_lon},
        "items": order.items or [],
        "item_count": order.item_count,
        "subtotal": order.subtotal,
        "weight_g": order.weight_g,
        "order_type": order.order_type,
        "prep_time_min": order.prep_time_min,
        "conditions": {
            "traffic_density": order.traffic_density,
            "weather": order.weather,
            "vehicle_type": order.vehicle_type,
            "festival": bool(order.festival),
            "multiple_deliveries": order.multiple_deliveries,
        },
        "courier": {
            "id": order.courier_id,
            "name": order.courier_name,
            "age": order.courier_age,
            "rating": order.courier_rating,
            "vehicle_condition": order.vehicle_condition,
            "vehicle_type": order.vehicle_type,
        },
        "prediction": {
            "eta_minutes": order.eta_minutes,
            "distance_km": order.distance_km,
            "confidence_low": order.confidence_low,
            "confidence_high": order.confidence_high,
            "sla_minutes": order.sla_minutes,
            "delay_risk": bool(order.delay_risk),
            "risk_level": order.risk_level,
            "risk_probability": order.risk_probability,
            "summary": order.risk_summary,
            "factors": order.factors or [],
            "model": order.model_name,
        },
        "timeline": {
            "created_at": _iso(order.created_at),
            "dispatched_at": _iso(order.dispatched_at),
            "completed_at": _iso(order.completed_at),
        },
        "elapsed_minutes": _elapsed_minutes(order),
        "actual_minutes": order.actual_minutes,
        "sla_met": order.sla_met,
        "exceptions": [
            {
                "id": log.id,
                "reason": log.reason,
                "note": log.note,
                "created_at": _iso(log.created_at),
            }
            for log in order.exceptions
        ],
        "qr": {"payload": order.qr_payload},
    }
    if include_qr:
        payload["qr"]["image"] = _qr_data_url(order.qr_payload)
        payload["qr"]["token"] = order.qr_token
    return payload


# ---------------------------------------------------------------------- order build
def build_order(
    *,
    items: list[dict],
    zone: dict,
    traffic_density: str,
    weather: str,
    vehicle_type: str,
    festival: bool,
    multiple_deliveries: int,
    customer: dict,
    courier: dict,
    created_at: datetime | None = None,
) -> Order:
    engine = get_engine()
    resolved_items = []
    subtotal = 0.0
    weight = 0
    prep = 0.0
    total_qty = 0
    for item in items:
        product = PRODUCT_BY_ID.get(item["product_id"])
        if product is None:
            raise HTTPException(status_code=422, detail=f"Unknown product '{item['product_id']}'")
        quantity = int(item.get("quantity", 1))
        line_total = product["price"] * quantity
        subtotal += line_total
        weight += product["weight_g"] * quantity
        prep = max(prep, float(product["prep_time"]))
        total_qty += quantity
        resolved_items.append(
            {
                "product_id": product["id"],
                "name": product["name"],
                "emoji": product["emoji"],
                "category": product["category"],
                "price": product["price"],
                "quantity": quantity,
                "line_total": line_total,
                "prep_time": product["prep_time"],
                "weight_g": product["weight_g"],
            }
        )

    order_type = resolved_items[0]["category"] if resolved_items else "Meals & Food"
    prep_time = round(min(45.0, prep + max(0, total_qty - 1) * 1.5), 1)
    now_ist = (created_at or utcnow()).replace(tzinfo=timezone.utc).astimezone(IST)

    features = {
        "courier_age": courier["age"],
        "courier_rating": courier["rating"],
        "pickup_lat": zone["hub_lat"],
        "pickup_lon": zone["hub_lon"],
        "dropoff_lat": zone["lat"],
        "dropoff_lon": zone["lon"],
        "order_date": now_ist.strftime("%Y-%m-%d"),
        "order_time": now_ist.strftime("%H:%M"),
        "pickup_time": (now_ist + timedelta(minutes=prep_time)).strftime("%H:%M"),
        "weather": weather,
        "traffic_density": traffic_density,
        "vehicle_condition": courier["vehicle_condition"],
        "order_type": order_type,
        "vehicle_type": vehicle_type,
        "multiple_deliveries": multiple_deliveries,
        "festival": int(bool(festival)),
        "city_type": zone["city_type"],
        "prep_time_min": prep_time,
    }
    prediction = engine.predict(features, sla_minutes=zone["sla_minutes"])

    order_id = f"ZPY{secrets.token_hex(5).upper()}"
    token, qr_payload = _new_qr_payload(order_id)
    order = Order(
        id=order_id,
        code=f"ZPY-{now_ist.strftime('%y%m%d')}-{secrets.token_hex(2).upper()}",
        status="PRE_DELIVERY",
        customer_name=customer.get("name") or "Guest Customer",
        customer_phone=customer.get("phone") or "",
        address=customer.get("address") or f"{zone['name']}, Bengaluru",
        notes=customer.get("notes") or "",
        zone_id=zone["id"],
        zone_name=zone["name"],
        city_type=zone["city_type"],
        pickup_label=zone["hub"],
        pickup_lat=zone["hub_lat"],
        pickup_lon=zone["hub_lon"],
        dropoff_lat=zone["lat"],
        dropoff_lon=zone["lon"],
        items=resolved_items,
        item_count=total_qty,
        subtotal=round(subtotal, 2),
        weight_g=weight,
        order_type=order_type,
        prep_time_min=prep_time,
        traffic_density=traffic_density,
        weather=weather,
        vehicle_type=vehicle_type,
        festival=int(bool(festival)),
        multiple_deliveries=multiple_deliveries,
        courier_id=courier["id"],
        courier_name=courier["name"],
        courier_age=courier["age"],
        courier_rating=courier["rating"],
        vehicle_condition=courier["vehicle_condition"],
        eta_minutes=prediction["eta_minutes"],
        distance_km=prediction["distance_km"],
        confidence_low=prediction["confidence_low"],
        confidence_high=prediction["confidence_high"],
        sla_minutes=prediction["sla_minutes"],
        delay_risk=prediction["delay_risk"],
        risk_level=prediction["risk_level"],
        risk_probability=prediction["risk_probability"],
        risk_summary=prediction["summary"],
        factors=prediction["factors"],
        model_name=prediction["model"] or "",
        features=features,
        qr_token=token,
        qr_payload=qr_payload,
        created_at=created_at or utcnow(),
    )
    return order


# --------------------------------------------------------------------------- seeding
def seed_demo_orders(db: Session) -> None:
    if db.query(Order).count() > 0:
        return
    engine = get_engine()
    engine.ensure_model()

    rng = random.Random(2026)
    catalog = [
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
    customers = [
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
    zone_addresses = {
        "indiranagar": "Flat 4B, 12th Main, Indiranagar",
        "koramangala": "5th Block, 80 Feet Road, Koramangala",
        "whitefield": "Prestige Shantiniketan, Whitefield",
        "yelahanka": "Sector 2, New Town, Yelahanka",
        "electronic-city": "Neeladri Road, Electronic City Phase 1",
        "jayanagar": "4th Block, Jayanagar",
        "hebbal": "Mantri Mall Road, Hebbal",
        "marathahalli": "Outer Ring Road, Marathahalli",
    }
    plan = [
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

    now = utcnow()
    for index, (zone_index, status, minutes_ago, conditions) in enumerate(plan):
        zone = ZONES[zone_index % len(ZONES)]
        product_ids = catalog[index % len(catalog)]
        coupons = [{"product_id": product_id, "quantity": 1 + (index % 2)} for product_id in product_ids]
        courier = _assign_courier(rng)
        customer_name, phone = customers[index % len(customers)]
        address = zone_addresses.get(zone["id"], f"{zone['name']}, Bengaluru")
        created_at = now - timedelta(minutes=minutes_ago)
        order = build_order(
            items=coupons,
            zone=zone,
            traffic_density=conditions["traffic_density"],
            weather=conditions["weather"],
            vehicle_type=conditions["vehicle_type"],
            festival=conditions["festival"],
            multiple_deliveries=conditions["multiple_deliveries"],
            customer={"name": customer_name, "phone": phone, "address": address},
            courier=courier,
            created_at=created_at,
        )
        order.eta_minutes = round(order.eta_minutes * rng.uniform(0.95, 1.05), 1)

        if status in ("IN_TRANSIT", "COMPLETED"):
            order.status = status if status == "COMPLETED" else "IN_TRANSIT"
            order.dispatched_at = created_at + timedelta(minutes=max(2, order.prep_time_min * 0.6))

        if status == "COMPLETED":
            order.status = "COMPLETED"
            drift = rng.uniform(0.82, 1.28)
            actual = max(6.0, round(order.eta_minutes * drift, 1))
            order.actual_minutes = actual
            elapsed = (now - created_at).total_seconds() / 60
            order.completed_at = created_at + timedelta(minutes=min(actual, max(5.0, elapsed - 1)))
            order.sla_met = actual <= order.sla_minutes

        if index == 8:
            db.add(
                ExceptionLog(
                    order_id=order.id,
                    reason="Gate / security delay",
                    note="Security desk took 6 minutes to verify the courier at the lobby.",
                    created_at=created_at + timedelta(minutes=10),
                )
            )
        db.add(order)
    db.commit()


@app.on_event("startup")
def startup() -> None:
    init_db()
    get_engine().ensure_model()
    db = SessionLocal()
    try:
        seed_demo_orders(db)
    finally:
        db.close()


# ----------------------------------------------------------------------------- routes
@app.get("/api/health")
def health():
    metadata = get_engine().metadata
    db = SessionLocal()
    try:
        order_count = db.query(Order).count()
    finally:
        db.close()
    return {
        "status": "ok",
        "model": metadata.get("best_model"),
        "trained_at": metadata.get("trained_at"),
        "orders": order_count,
        "version": app.version,
    }


@app.get("/api/config")
def get_config():
    return {
        "products": PRODUCTS,
        "zones": ZONES,
        "categories": CATEGORIES,
        "traffic_options": TRAFFIC_OPTIONS,
        "weather_options": WEATHER_OPTIONS,
        "vehicle_options": VEHICLE_OPTIONS,
        "couriers": COURIERS,
        "exception_reasons": EXCEPTION_REASONS,
        "sla_minutes": BASE_SLA_MINUTES,
    }


@app.get("/api/model")
def model_metadata():
    metadata = get_engine().metadata
    return metadata


@app.post("/api/model/retrain")
def retrain_model(request: RetrainRequest):
    from app.ml.train_model import train_and_save

    try:
        metadata = train_and_save(rows=request.rows, seed=request.seed)
        get_engine().reload()
    except Exception as exc:  # pragma: no cover - surfaced to the operator UI
        raise HTTPException(status_code=500, detail=f"Training failed: {exc}") from exc
    return {"message": f"Trained {len(metadata['leaderboard'])} models on {metadata['rows']} rows", "metadata": metadata}


@app.post("/api/predict")
def predict(request: PredictRequest):
    zone = ZONE_BY_ID.get(request.zone_id)
    if zone is None:
        raise HTTPException(status_code=404, detail="Unknown delivery zone")
    features = {
        "courier_age": request.courier_age,
        "courier_rating": request.courier_rating,
        "pickup_lat": request.pickup_lat if request.pickup_lat is not None else zone["hub_lat"],
        "pickup_lon": request.pickup_lon if request.pickup_lon is not None else zone["hub_lon"],
        "dropoff_lat": request.dropoff_lat if request.dropoff_lat is not None else zone["lat"],
        "dropoff_lon": request.dropoff_lon if request.dropoff_lon is not None else zone["lon"],
        "order_date": datetime.now(IST).strftime("%Y-%m-%d"),
        "order_time": datetime.now(IST).strftime("%H:%M"),
        "weather": request.weather,
        "traffic_density": request.traffic_density,
        "vehicle_condition": request.vehicle_condition,
        "order_type": request.order_type,
        "vehicle_type": request.vehicle_type,
        "multiple_deliveries": request.multiple_deliveries,
        "festival": int(request.festival),
        "city_type": zone["city_type"],
        "prep_time_min": request.prep_time_min,
    }
    prediction = get_engine().predict(features, sla_minutes=zone["sla_minutes"])
    return {"zone": zone["name"], "prediction": prediction}


@app.post("/api/orders", status_code=201)
def create_order(request: OrderCreate, db: Session = Depends(get_db)):
    zone = ZONE_BY_ID.get(request.zone_id)
    if zone is None:
        raise HTTPException(status_code=404, detail="Unknown delivery zone")
    if not request.items:
        raise HTTPException(status_code=422, detail="Cart is empty")

    courier = _assign_courier()
    order = build_order(
        items=[item.model_dump() for item in request.items],
        zone=zone,
        traffic_density=request.traffic_density,
        weather=request.weather,
        vehicle_type=request.vehicle_type,
        festival=request.festival,
        multiple_deliveries=request.multiple_deliveries,
        customer={
            "name": request.customer_name,
            "phone": request.customer_phone,
            "address": request.address,
            "notes": request.notes,
        },
        courier=courier,
    )
    db.add(order)
    db.commit()
    db.refresh(order)
    return serialize_order(order, include_qr=True)


@app.get("/api/orders")
def list_orders(
    status: str | None = Query(default=None),
    zone: str | None = Query(default=None),
    search: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=300),
    db: Session = Depends(get_db),
):
    query = db.query(Order).options(selectinload(Order.exceptions))
    if status and status != "ALL":
        query = query.filter(Order.status == status)
    if zone and zone != "ALL":
        query = query.filter(Order.zone_id == zone)
    if search:
        needle = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Order.code.ilike(needle),
                Order.customer_name.ilike(needle),
                Order.address.ilike(needle),
                Order.courier_name.ilike(needle),
            )
        )
    orders = query.order_by(Order.created_at.desc()).limit(limit).all()
    return {"orders": [serialize_order(order) for order in orders], "total": len(orders)}


@app.get("/api/orders/{order_ref}")
def get_order(order_ref: str, db: Session = Depends(get_db)):
    order = (
        db.query(Order)
        .options(selectinload(Order.exceptions))
        .filter(or_(Order.id == order_ref, Order.code == order_ref))
        .first()
    )
    if order is None:
        raise HTTPException(status_code=404, detail="Order not found")
    return serialize_order(order, include_qr=True)


@app.post("/api/orders/{order_ref}/dispatch")
def dispatch_order(order_ref: str, db: Session = Depends(get_db)):
    order = db.query(Order).filter(or_(Order.id == order_ref, Order.code == order_ref)).first()
    if order is None:
        raise HTTPException(status_code=404, detail="Order not found")
    if order.status != "PRE_DELIVERY":
        raise HTTPException(status_code=409, detail=f"Order is already {STATUS_LABELS.get(order.status, order.status)}")
    order.status = "IN_TRANSIT"
    order.dispatched_at = utcnow()
    db.commit()
    db.refresh(order)
    return serialize_order(order, include_qr=True)


@app.post("/api/orders/{order_ref}/verify")
def verify_qr(order_ref: str, request: VerifyRequest, db: Session = Depends(get_db)):
    order = db.query(Order).filter(or_(Order.id == order_ref, Order.code == order_ref)).first()
    if order is None:
        raise HTTPException(status_code=404, detail="Order not found")

    parts = request.payload.strip().split("|")
    if len(parts) != 3 or parts[0] != "ZIPPY-POD":
        raise HTTPException(status_code=400, detail="Malformed QR payload — expected ZIPPY-POD|<order_id>|<token>")
    _, payload_order_id, token = parts
    if payload_order_id != order.id:
        raise HTTPException(status_code=400, detail="QR token does not belong to this order")
    if not hmac.compare_digest(token.strip(), order.qr_token):
        raise HTTPException(status_code=400, detail="Invalid or tampered QR token — handoff rejected")
    if order.status == "COMPLETED":
        raise HTTPException(status_code=409, detail="This delivery is already verified and completed")
    if order.status == "PRE_DELIVERY":
        raise HTTPException(
            status_code=409,
            detail="Order is still in Pre-Delivery. Dispatch the courier before scanning the QR pass.",
        )

    completion = utcnow()
    actual = round(max(0.5, (completion - order.created_at).total_seconds() / 60), 1)
    order.status = "COMPLETED"
    order.completed_at = completion
    order.actual_minutes = actual
    order.sla_met = actual <= order.sla_minutes
    db.commit()
    db.refresh(order)

    serialized = serialize_order(order, include_qr=True)
    serialized["verification"] = {
        "verified": True,
        "method": "QR_PROOF_OF_DELIVERY",
        "verified_at": _iso(completion),
        "eta_variance": round(actual - order.eta_minutes, 1),
        "message": f"Doorstep handoff verified in {actual:.1f} min (predicted {order.eta_minutes:.1f} min).",
    }
    return serialized


@app.post("/api/orders/{order_ref}/exception")
def log_exception(order_ref: str, request: ExceptionCreate, db: Session = Depends(get_db)):
    order = db.query(Order).filter(or_(Order.id == order_ref, Order.code == order_ref)).first()
    if order is None:
        raise HTTPException(status_code=404, detail="Order not found")
    entry = ExceptionLog(order_id=order.id, reason=request.reason, note=request.note)
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return {
        "exception": {
            "id": entry.id,
            "order_id": order.id,
            "reason": entry.reason,
            "note": entry.note,
            "created_at": _iso(entry.created_at),
        }
    }


@app.get("/api/analytics")
def analytics(db: Session = Depends(get_db)):
    orders = db.query(Order).options(selectinload(Order.exceptions)).all()
    completed = [order for order in orders if order.status == "COMPLETED"]
    active = [order for order in orders if order.status in ("PRE_DELIVERY", "IN_TRANSIT")]
    at_risk = [order for order in active if order.delay_risk]

    by_zone: dict[str, dict] = {}
    for order in orders:
        bucket = by_zone.setdefault(
            order.zone_id,
            {
                "zone_id": order.zone_id,
                "zone": order.zone_name,
                "orders": 0,
                "active": 0,
                "completed": 0,
                "avg_eta": 0.0,
                "avg_actual": 0.0,
                "delayed": 0,
            },
        )
        bucket["orders"] += 1
        if order.status == "COMPLETED":
            bucket["completed"] += 1
            bucket["avg_actual"] += order.actual_minutes or 0
        else:
            bucket["active"] += 1
        bucket["avg_eta"] += order.eta_minutes
        if order.delay_risk:
            bucket["delayed"] += 1
    zone_rows = []
    for bucket in by_zone.values():
        count = max(1, bucket["orders"])
        completed_count = max(1, bucket["completed"])
        bucket["avg_eta"] = round(bucket["avg_eta"] / count, 1)
        bucket["avg_actual"] = round(bucket["avg_actual"] / completed_count, 1) if bucket["completed"] else None
        zone_rows.append(bucket)
    zone_rows.sort(key=lambda row: row["orders"], reverse=True)

    by_type: dict[str, dict] = {}
    for order in orders:
        bucket = by_type.setdefault(
            order.order_type, {"order_type": order.order_type, "orders": 0, "avg_eta": 0.0, "completed": 0}
        )
        bucket["orders"] += 1
        bucket["avg_eta"] += order.eta_minutes
        if order.status == "COMPLETED":
            bucket["completed"] += 1
    type_rows = []
    for bucket in by_type.values():
        bucket["avg_eta"] = round(bucket["avg_eta"] / max(1, bucket["orders"]), 1)
        type_rows.append(bucket)

    completed_actual = [order.actual_minutes or 0 for order in completed]
    completed_pred = [order.eta_minutes for order in completed]
    variance = [a - p for a, p in zip(completed_actual, completed_pred)]
    on_time = [order for order in completed if order.sla_met]
    exceptions = sum(len(order.exceptions) for order in orders)

    daily: dict[str, int] = {}
    for offset in range(6, -1, -1):
        day = (utcnow() - timedelta(days=offset)).strftime("%Y-%m-%d")
        daily[day] = 0
    for order in orders:
        key = order.created_at.strftime("%Y-%m-%d")
        if key in daily:
            daily[key] += 1

    return {
        "totals": {
            "orders": len(orders),
            "active": len(active),
            "completed": len(completed),
            "revenue": round(sum(order.subtotal for order in orders), 2),
            "avg_eta": round(sum(order.eta_minutes for order in orders) / max(1, len(orders)), 1),
            "avg_actual": round(sum(completed_actual) / len(completed_actual), 1) if completed_actual else None,
            "on_time_rate": round(len(on_time) / len(completed), 3) if completed else None,
            "delay_risk": len(at_risk),
            "mae": round(sum(abs(value) for value in variance) / len(variance), 2) if variance else None,
            "bias": round(sum(variance) / len(variance), 2) if variance else None,
            "exceptions": exceptions,
        },
        "by_status": {
            "PRE_DELIVERY": len([o for o in orders if o.status == "PRE_DELIVERY"]),
            "IN_TRANSIT": len([o for o in orders if o.status == "IN_TRANSIT"]),
            "COMPLETED": len(completed),
        },
        "by_zone": zone_rows,
        "by_order_type": sorted(type_rows, key=lambda row: row["orders"], reverse=True),
        "daily": [{"date": day, "orders": count} for day, count in daily.items()],
        "recent": [
            serialize_order(order)
            for order in sorted(orders, key=lambda item: item.created_at, reverse=True)[:8]
        ],
    }


# --------------------------------------------------------------- static frontend
if FRONTEND_DIST.exists() and (FRONTEND_DIST / "index.html").exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path.startswith("api"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = FRONTEND_DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(FRONTEND_DIST / "index.html")
