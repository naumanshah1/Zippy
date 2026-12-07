"""Inference engine: trained pipeline, transparent explanation, latency tracking."""
from __future__ import annotations

import json
import math
import threading
import time
from pathlib import Path
from typing import Any

import joblib
import pandas as pd

from app.config import BASE_SLA_MINUTES, METADATA_PATH, MODEL_PATH
from app.ml.features import haversine_km, prep_minutes_for

SPEED_KMPH = {"Motorcycle": 27.0, "Scooter": 22.0, "Bicycle": 13.0}


class PredictionEngine:
    """Thread-safe lazy loader for the best ETA model plus its metadata."""

    def __init__(self, model_path: Path = MODEL_PATH, metadata_path: Path = METADATA_PATH):
        self.model_path = model_path
        self.metadata_path = metadata_path
        self._pipeline = None
        self._metadata: dict[str, Any] | None = None
        self._lock = threading.Lock()

    # ---------------------------------------------------------------- loading
    def ensure_model(self) -> None:
        if MODEL_PATH.exists() and METADATA_PATH.exists():
            return
        with self._lock:
            if MODEL_PATH.exists() and METADATA_PATH.exists():
                return
            from app.ml.train_model import train_and_save

            train_and_save()

    def reload(self) -> None:
        with self._lock:
            self._pipeline = None
            self._metadata = None
        self.ensure_model()
        self._load()

    def _load(self) -> None:
        with self._lock:
            if self._pipeline is None:
                self.ensure_model()
                self._pipeline = joblib.load(self.model_path)
            if self._metadata is None:
                self._metadata = json.loads(self.metadata_path.read_text(encoding="utf-8"))

    @property
    def pipeline(self):
        self._load()
        return self._pipeline

    @property
    def metadata(self) -> dict[str, Any]:
        self._load()
        assert self._metadata is not None
        return self._metadata

    # -------------------------------------------------------------- prediction
    def predict(self, features: dict[str, Any], sla_minutes: int | None = None) -> dict[str, Any]:
        self._load()
        assert self._pipeline is not None and self._metadata is not None
        started = time.perf_counter()

        frame = pd.DataFrame([self._normalise(features)])
        predicted = max(4.0, float(self._pipeline.predict(frame)[0]))
        distance = float(
            haversine_km(
                frame.iloc[0]["pickup_lat"],
                frame.iloc[0]["pickup_lon"],
                frame.iloc[0]["dropoff_lat"],
                frame.iloc[0]["dropoff_lon"],
            )
        )

        metrics = self._metadata.get("metrics", {})
        sigma = float(self._metadata.get("residual_std") or max(2.5, metrics.get("rmse", 5.0)))
        margin = max(2.0, 1.28 * sigma)
        low = max(3.0, predicted - margin)
        high = predicted + margin

        sla = int(sla_minutes or BASE_SLA_MINUTES)
        risk_probability = (
            0.5 * (1 + math.erf((predicted - sla) / (sigma * math.sqrt(2)))) if sigma > 0 else 0.0
        )
        if risk_probability >= 0.65:
            risk_level = "high"
        elif risk_probability >= 0.35:
            risk_level = "medium"
        else:
            risk_level = "low"

        factors, baseline_prediction, residual = self._decompose(frame, predicted)
        delay_factors = [factor for factor in factors if factor["direction"] == "delay" and factor["impact"] >= 0.4][:3]
        if delay_factors:
            joined = " & ".join(factor["label"] for factor in delay_factors)
            summary = (
                f"+{round(sum(f['impact'] for f in delay_factors), 1)} mins vs a clear run "
                f"from {joined}"
            )
        else:
            summary = "No adverse operational factors — clear run expected"

        speed = SPEED_KMPH.get(str(frame.iloc[0]["vehicle_type"]), 24.0)
        latency_ms = round((time.perf_counter() - started) * 1000, 2)
        return {
            "eta_minutes": round(predicted, 1),
            "distance_km": round(distance, 2),
            # Kept for API compatibility; see `uncertainty` for the honest label.
            "confidence_low": round(low, 1),
            "confidence_high": round(high, 1),
            "uncertainty": {
                "low": round(low, 1),
                "high": round(high, 1),
                "method": "residual_std_band",
                "calibrated": False,
                "note": (
                    "±1.28 × training residual σ, evaluated on synthetic data. "
                    "Not a calibrated predictive interval."
                ),
            },
            "sla_minutes": sla,
            "delay_risk": bool(risk_probability >= 0.5),
            "risk_level": risk_level,
            "risk_probability": round(float(risk_probability), 3),
            "factors": factors,
            "baseline": {
                "predicted_minutes": round(baseline_prediction, 1),
                "travel_minutes": round(distance / speed * 60, 1),
                "prep_minutes": round(
                    float(frame.iloc[0].get("prep_time_min") or prep_minutes_for(str(frame.iloc[0]["order_type"]))), 1
                ),
                "note": "Baseline = same order with benign traffic, weather, vehicle and no batching.",
            },
            "interaction_residual": round(residual, 1),
            "summary": summary,
            "model": self._metadata.get("best_model"),
            "model_version": self._metadata.get("version", "unversioned"),
            "model_trained_at": self._metadata.get("trained_at"),
            "model_mae": metrics.get("mae"),
            "model_rmse": metrics.get("rmse"),
            "model_r2": metrics.get("r2"),
            "evaluation_basis": "synthetic_dataset",
            "latency_ms": latency_ms,
        }

    # ------------------------------------------------------------- explanation
    def _decompose(self, frame: pd.DataFrame, predicted: float) -> tuple[list[dict[str, Any]], float, float]:
        """One-at-a-time counterfactual contributions against a benign baseline.

        Each factor is recomputed by the live model (no hard-coded effects), so
        the reported minutes are internally consistent with the prediction.
        """
        row = frame.iloc[0].to_dict()
        perturbations: list[tuple[str, str, Any]] = []
        if row.get("traffic_density") != "Low":
            perturbations.append((f"{row['traffic_density']} traffic density", "traffic_density", "Low"))
        if row.get("weather") not in (None, "Sunny"):
            perturbations.append((f"{row['weather']} weather", "weather", "Sunny"))
        if int(row.get("festival") or 0) == 1:
            perturbations.append(("Festival demand surge", "festival", 0))
        batching = int(row.get("multiple_deliveries") or 0)
        if batching > 0:
            perturbations.append(
                (f"{batching} batched deliver{'y' if batching == 1 else 'ies'}", "multiple_deliveries", 0)
            )
        if row.get("vehicle_type") in ("Scooter", "Bicycle"):
            perturbations.append((f"{row['vehicle_type']} speed profile", "vehicle_type", "Motorcycle"))
        if float(row.get("vehicle_condition") or 10) <= 5:
            perturbations.append(("Poor vehicle condition", "vehicle_condition", 9))
        if float(row.get("courier_rating") or 5) < 4.2:
            perturbations.append(("Courier inexperience", "courier_rating", 4.8))
        if float(row.get("prep_time_min") or 0) > 18:
            perturbations.append(("Extended kitchen prep", "prep_time_min", 8.0))

        assert self._pipeline is not None
        benign = frame.copy()
        for _, column, safe_value in perturbations:
            benign.loc[benign.index[0], column] = safe_value
        baseline_prediction = float(self._pipeline.predict(benign)[0])

        factors: list[dict[str, Any]] = []
        for label, column, safe_value in perturbations:
            adjusted = frame.copy()
            adjusted.loc[adjusted.index[0], column] = safe_value
            impact = predicted - float(self._pipeline.predict(adjusted)[0])
            if abs(impact) < 0.25:
                continue
            factors.append(
                {
                    "label": label,
                    "impact": round(impact, 1),
                    "direction": "delay" if impact > 0 else "gain",
                    "feature": column,
                }
            )

        factors.sort(key=lambda item: item["impact"], reverse=True)
        explained = sum(factor["impact"] for factor in factors)
        residual = round((predicted - baseline_prediction) - explained, 1)
        return factors, baseline_prediction, residual

    @staticmethod
    def _normalise(features: dict[str, Any]) -> dict[str, Any]:
        defaults: dict[str, Any] = {
            "courier_age": 28,
            "courier_rating": 4.6,
            "vehicle_condition": 8,
            "order_date": "2026-12-07",
            "order_time": "13:00",
            "pickup_time": "13:10",
            "weather": "Sunny",
            "traffic_density": "Low",
            "vehicle_type": "Motorcycle",
            "order_type": "Meals & Food",
            "multiple_deliveries": 0,
            "festival": 0,
            "city_type": "Urban",
            "prep_time_min": prep_minutes_for(str(features.get("order_type", "Meals & Food"))),
        }
        merged = {**defaults, **{key: value for key, value in features.items() if value is not None}}
        return merged


_engine: PredictionEngine | None = None
_engine_lock = threading.Lock()


def get_engine() -> PredictionEngine:
    global _engine
    if _engine is None:
        with _engine_lock:
            if _engine is None:
                _engine = PredictionEngine()
                _engine.ensure_model()
    return _engine
