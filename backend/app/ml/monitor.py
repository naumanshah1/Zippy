"""Model and data monitoring for the analytics console.

Distinguishes synthetic training evaluation from real operational outcomes and
uses a population-stability-style comparison against the training profile to
surface drift in the live prediction stream.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import timedelta
from statistics import mean
from typing import Any

from sqlalchemy.orm import Session

from app.db import utcnow
from app.ml.engine import get_engine
from app.models import ModelVersion, Order, PredictionLog


def _psi(expected: dict[str, float], actual: dict[str, float]) -> float:
    keys = set(expected) | set(actual)
    score = 0.0
    for key in keys:
        e = max(expected.get(key, 0.0), 0.0001)
        a = max(actual.get(key, 0.0), 0.0001)
        score += (a - e) * __import__("math").log(a / e)
    return round(score, 4)


def drift_report(db: Session, *, days: int = 7) -> dict[str, Any]:
    metadata = get_engine().metadata
    profile = metadata.get("training_profile", {})
    since = utcnow() - timedelta(days=days)
    logs = db.query(PredictionLog).filter(PredictionLog.created_at >= since).all()
    total = len(logs) or 1

    current_categorical = {
        "traffic_density": dict(Counter(log.traffic_density for log in logs)),
        "weather": dict(Counter(log.weather for log in logs)),
        "vehicle_type": dict(Counter(log.vehicle_type for log in logs)),
    }
    drift_rows = []
    for column, shares in profile.get("categorical", {}).items():
        actual = {key: value / total for key, value in current_categorical.get(column, {}).items()}
        score = _psi(shares, actual) if logs else None
        drift_rows.append(
            {
                "feature": column,
                "training_share": shares,
                "live_share": {key: round(value, 3) for key, value in actual.items()},
                "psi": score,
                "status": "insufficient_data" if score is None else "drift" if score > 0.2 else "stable",
            }
        )

    expected_eta = profile.get("numeric", {}).get("eta_minutes", {})
    live_mean = round(mean([log.eta_minutes for log in logs]), 2) if logs else None
    live_std = round((sum((log.eta_minutes - mean([entry.eta_minutes for entry in logs])) ** 2 for log in logs) / len(logs)) ** 0.5, 2) if len(logs) > 1 else None

    completed = (
        db.query(Order)
        .filter(Order.status == "COMPLETED", Order.completed_at >= since, Order.actual_minutes.isnot(None))
        .all()
    )
    by_day: dict[str, list[float]] = defaultdict(list)
    for order in completed:
        assert order.completed_at is not None
        by_day[order.completed_at.strftime("%Y-%m-%d")].append(abs(order.actual_minutes - order.eta_minutes))

    versions = (
        db.query(ModelVersion).order_by(ModelVersion.trained_at.desc()).limit(10).all()
    )
    return {
        "active_version": metadata.get("version"),
        "algorithm": metadata.get("best_model"),
        "trained_at": metadata.get("trained_at"),
        "evaluation_basis": "synthetic_dataset",
        "window_days": days,
        "predictions": len(logs),
        "prediction_drift": {
            "training_mean_eta": expected_eta.get("mean"),
            "live_mean_eta": live_mean,
            "live_std_eta": live_std,
            "delta_minutes": None if live_mean is None or expected_eta.get("mean") is None else round(live_mean - expected_eta["mean"], 2),
        },
        "feature_drift": drift_rows,
        "operational_mae_by_day": [
            {"date": day, "mae": round(mean(values), 2), "deliveries": len(values)}
            for day, values in sorted(by_day.items())
        ],
        "versions": [
            {
                "version": row.version,
                "algorithm": row.algorithm,
                "trained_at": row.trained_at.isoformat() + "Z",
                "metrics": row.metrics,
                "is_active": row.is_active,
                "notes": row.notes,
            }
            for row in versions
        ],
        "note": (
            "Drift compares the live prediction stream with the saved training profile. "
            "Operational MAE uses completed deliveries and is not comparable to synthetic test metrics."
        ),
    }
