"""Genuine, persisted analytics for the operator command center."""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import timedelta
from statistics import mean
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session, selectinload

from app.db import utcnow
from app.models import Courier, Order, Payment, PredictionLog
from app.services import orders as orders_service
from app.services import telemetry

COMPLETED = "COMPLETED"
ACTIVE = ("PRE_DELIVERY", "IN_TRANSIT")


def _pct(numerator: int, denominator: int) -> float | None:
    return round(numerator / denominator, 3) if denominator else None


def _avg(values: list[float]) -> float | None:
    return round(mean(values), 2) if values else None


def _bucket(value: float) -> str:
    if value <= -10:
        return "More than 10 min early"
    if value <= 0:
        return "0-10 min early"
    if value <= 10:
        return "0-10 min late"
    if value <= 20:
        return "10-20 min late"
    return "20+ min late"


def totals(db: Session) -> dict[str, Any]:
    since = utcnow() - timedelta(days=1)
    base = db.query(Order)
    total = base.count()
    active = base.filter(Order.status.in_(ACTIVE)).count()
    completed = base.filter(Order.status == COMPLETED).count()
    delayed = base.filter(Order.status.in_(ACTIVE), Order.delay_risk.is_(True)).count()
    last_24h = base.filter(Order.created_at >= since).count()
    on_time = base.filter(Order.status == COMPLETED, Order.sla_met.is_(True)).count()
    actuals = [
        row[0]
        for row in db.query(Order.actual_minutes).filter(Order.status == COMPLETED, Order.actual_minutes.isnot(None)).all()
    ]
    variances = [
        row[0]
        for row in db.query(Order.actual_minutes - Order.eta_minutes)
        .filter(Order.status == COMPLETED, Order.actual_minutes.isnot(None))
        .all()
    ]
    online_paid = (
        db.query(func.coalesce(func.sum(Payment.amount), 0.0)).filter(Payment.status == "paid").scalar() or 0.0
    )
    cod_collected = (
        db.query(func.coalesce(func.sum(Order.total), 0.0))
        .filter(Order.status == COMPLETED, Order.payment_method == "COD")
        .scalar()
        or 0.0
    )
    active_couriers = db.query(Courier).filter(Courier.is_active.is_(True)).count()
    return {
        "orders": total,
        "active": active,
        "completed": completed,
        "delayed": delayed,
        "last_24h": last_24h,
        "on_time_rate": _pct(on_time, completed),
        "avg_delivery_minutes": _avg([float(value) for value in actuals]),
        "avg_eta_error": _avg([abs(float(value)) for value in variances]),
        "bias_minutes": _avg([float(value) for value in variances]),
        "active_couriers": active_couriers,
        "exceptions": db.query(func.count(Order.id)).join(Order.exceptions).scalar() or 0,
        "revenue": {
            "collected": round(float(online_paid) + float(cod_collected), 2),
            "online": round(float(online_paid), 2),
            "cash_on_delivery": round(float(cod_collected), 2),
            "currency": "INR",
            "basis": "Verified payments plus cash collected on completed deliveries",
        },
        "order_value": round(float(db.query(func.coalesce(func.sum(Order.total), 0.0)).scalar() or 0), 2),
    }


def by_status(db: Session) -> dict[str, int]:
    rows = db.query(Order.status, func.count(Order.id)).group_by(Order.status).all()
    return {status: count for status, count in rows}


def by_zone(db: Session) -> list[dict[str, Any]]:
    rows = db.query(Order).all()
    buckets: dict[str, dict[str, Any]] = {}
    for order in rows:
        bucket = buckets.setdefault(
            order.zone_id,
            {
                "zone_id": order.zone_id,
                "zone": order.zone_name,
                "orders": 0,
                "active": 0,
                "completed": 0,
                "delayed": 0,
                "on_time": 0,
                "_actual": [],
                "_eta": [],
            },
        )
        bucket["orders"] += 1
        if order.status == COMPLETED:
            bucket["completed"] += 1
            if order.sla_met:
                bucket["on_time"] += 1
            if order.actual_minutes is not None:
                bucket["_actual"].append(order.actual_minutes)
        else:
            bucket["active"] += 1
        if order.delay_risk:
            bucket["delayed"] += 1
        bucket["_eta"].append(order.eta_minutes)
    result = []
    for bucket in buckets.values():
        actuals = bucket.pop("_actual")
        etas = bucket.pop("_eta")
        bucket["avg_actual"] = _avg([float(value) for value in actuals])
        bucket["avg_eta"] = _avg([float(value) for value in etas])
        bucket["on_time_rate"] = _pct(bucket["on_time"], bucket["completed"])
        result.append(bucket)
    result.sort(key=lambda row: row["orders"], reverse=True)
    return result


def by_order_type(db: Session) -> list[dict[str, Any]]:
    rows = db.query(Order).all()
    buckets: dict[str, dict[str, Any]] = {}
    for order in rows:
        bucket = buckets.setdefault(
            order.order_type, {"order_type": order.order_type, "orders": 0, "completed": 0, "_eta": []}
        )
        bucket["orders"] += 1
        bucket["_eta"].append(order.eta_minutes)
        if order.status == COMPLETED:
            bucket["completed"] += 1
    result = []
    for bucket in buckets.values():
        etas = bucket.pop("_eta")
        bucket["avg_eta"] = _avg([float(value) for value in etas])
        result.append(bucket)
    result.sort(key=lambda row: row["orders"], reverse=True)
    return result


def delivery_trend(db: Session, days: int = 7) -> list[dict[str, Any]]:
    start = (utcnow() - timedelta(days=days - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
    rows = db.query(Order).filter(Order.created_at >= start).all()
    buckets: dict[str, dict[str, Any]] = {
        (start + timedelta(days=offset)).strftime("%Y-%m-%d"): {"date": (start + timedelta(days=offset)).strftime("%Y-%m-%d"), "orders": 0, "completed": 0, "delayed": 0}
        for offset in range(days)
    }
    for order in rows:
        key = order.created_at.strftime("%Y-%m-%d")
        bucket = buckets.get(key)
        if bucket is None:
            continue
        bucket["orders"] += 1
        if order.status == COMPLETED:
            bucket["completed"] += 1
        if order.delay_risk:
            bucket["delayed"] += 1
    return list(buckets.values())


def courier_performance(db: Session) -> list[dict[str, Any]]:
    couriers = db.query(Courier).filter(Courier.is_active.is_(True)).all()
    rows = db.query(Order).filter(Order.courier_id != "").all()
    buckets: dict[str, dict[str, Any]] = defaultdict(lambda: {"_actual": [], "_variance": [], "_on_time": 0, "_completed": 0, "active": 0, "total": 0})
    for order in rows:
        bucket = buckets[order.courier_id]
        bucket["total"] += 1
        if order.status == COMPLETED:
            bucket["_completed"] += 1
            if order.actual_minutes is not None:
                bucket["_actual"].append(order.actual_minutes)
                bucket["_variance"].append(order.actual_minutes - order.eta_minutes)
            if order.sla_met:
                bucket["_on_time"] += 1
        elif order.status in ACTIVE:
            bucket["active"] += 1
    result = []
    for courier in couriers:
        bucket = buckets.get(courier.id, {})
        actuals = bucket.get("_actual", [])
        variances = bucket.get("_variance", [])
        result.append(
            {
                "courier_id": courier.id,
                "name": courier.name,
                "vehicle_type": courier.vehicle_type,
                "rating": courier.rating,
                "status": courier.status,
                "assignments": bucket.get("total", 0),
                "active": bucket.get("active", 0),
                "completed": bucket.get("_completed", 0),
                "avg_actual": _avg([float(value) for value in actuals]),
                "avg_variance": _avg([float(value) for value in variances]),
                "on_time_rate": _pct(bucket.get("_on_time", 0), bucket.get("_completed", 0)),
            }
        )
    result.sort(key=lambda row: row["completed"], reverse=True)
    return result


def condition_impact(db: Session) -> dict[str, list[dict[str, Any]]]:
    rows = db.query(Order).filter(Order.status == COMPLETED, Order.actual_minutes.isnot(None)).all()

    def group(attribute: str) -> list[dict[str, Any]]:
        buckets: dict[str, list[float]] = defaultdict(list)
        variances: dict[str, list[float]] = defaultdict(list)
        for order in rows:
            key = str(getattr(order, attribute))
            buckets[key].append(float(order.actual_minutes or 0))
            variances[key].append(float((order.actual_minutes or 0) - order.eta_minutes))
        return [
            {
                "key": key,
                "deliveries": len(values),
                "avg_actual": _avg(values),
                "avg_variance": _avg(variances[key]),
            }
            for key, values in sorted(buckets.items(), key=lambda item: -len(item[1]))
        ]

    return {"traffic": group("traffic_density"), "weather": group("weather"), "vehicle": group("vehicle_type")}


def delay_distribution(db: Session) -> list[dict[str, Any]]:
    rows = db.query(Order).filter(Order.status == COMPLETED, Order.actual_minutes.isnot(None)).all()
    counts: Counter[str] = Counter()
    for order in rows:
        counts[_bucket(float(order.actual_minutes or 0) - order.eta_minutes)] += 1
    order_of_buckets = [
        "More than 10 min early",
        "0-10 min early",
        "0-10 min late",
        "10-20 min late",
        "20+ min late",
    ]
    return [{"bucket": bucket, "deliveries": counts.get(bucket, 0)} for bucket in order_of_buckets]


def prediction_monitoring(db: Session) -> dict[str, Any]:
    since = utcnow() - timedelta(days=7)
    logs = db.query(PredictionLog).filter(PredictionLog.created_at >= since).all()
    latencies = sorted(log.latency_ms for log in logs)
    completed = (
        db.query(Order)
        .filter(Order.status == COMPLETED, Order.completed_at >= since)
        .order_by(Order.completed_at)
        .all()
    )
    mae_by_day: dict[str, list[float]] = defaultdict(list)
    for order in completed:
        if order.actual_minutes is None or order.completed_at is None:
            continue
        mae_by_day[order.completed_at.strftime("%Y-%m-%d")].append(abs(order.actual_minutes - order.eta_minutes))
    distribution = Counter()
    for log in logs:
        bucket = (int(log.eta_minutes) // 10) * 10
        distribution[f"{bucket}-{bucket + 9} min"] += 1
    def percentile(values: list[float], pct: float) -> float | None:
        if not values:
            return None
        index = min(len(values) - 1, int(round((pct / 100) * (len(values) - 1))))
        return round(values[index], 2)

    return {
        "window_days": 7,
        "predictions": len(logs),
        "latency_ms": {
            "p50": percentile(latencies, 50),
            "p95": percentile(latencies, 95),
            "max": round(max(latencies), 2) if latencies else None,
        },
        "eta_distribution": [{"bucket": key, "predictions": value} for key, value in sorted(distribution.items(), key=lambda item: int(item[0].split("-")[0]))],
        "mae_by_day": [
            {"date": day, "mae": round(mean(values), 2), "deliveries": len(values)}
            for day, values in sorted(mae_by_day.items())
        ],
        "completion_mae": _avg([abs(order.actual_minutes - order.eta_minutes) for order in completed if order.actual_minutes is not None]),
        "note": "Model evaluation on synthetic training data is reported by /api/model. These figures are operational outcomes from completed deliveries.",
    }


def dashboard(db: Session) -> dict[str, Any]:
    recent_orders = (
        db.query(Order)
        .options(selectinload(Order.exceptions))
        .order_by(Order.created_at.desc())
        .limit(8)
        .all()
    )
    active_orders = (
        db.query(Order)
        .filter(Order.status.in_(ACTIVE))
        .order_by(Order.created_at.desc())
        .limit(50)
        .all()
    )
    positions = telemetry.latest_positions(db, [order.id for order in active_orders])
    return {
        "totals": totals(db),
        "by_status": by_status(db),
        "by_zone": by_zone(db),
        "by_order_type": by_order_type(db),
        "daily": delivery_trend(db),
        "couriers": courier_performance(db),
        "impact": condition_impact(db),
        "delay_distribution": delay_distribution(db),
        "monitoring": prediction_monitoring(db),
        "recent": [orders_service.serialize_order(order) for order in recent_orders],
        "live": [
            {
                "order_id": order.id,
                "code": order.code,
                "status": order.status,
                "zone": order.zone_name,
                "eta_minutes": order.eta_minutes,
                "courier": order.courier_name,
                "position": orders_service._position(positions.get(order.id)),
            }
            for order in active_orders
        ],
        "generated_at": utcnow().isoformat() + "Z",
    }
