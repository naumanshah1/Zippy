"""Inference engine: load the trained pipeline and explain every prediction."""
from __future__ import annotations

import json
import math
import threading
from pathlib import Path
from typing import Any

import joblib
import pandas as pd

from app.config import BASE_SLA_MINUTES, METADATA_PATH, MODEL_PATH
from app.ml.features import haversine_km, prep_minutes_for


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

        frame = pd.DataFrame([self._normalise(features)])
        predicted = float(self._pipeline.predict(frame)[0])
        predicted = max(4.0, predicted)
        distance = float(
            haversine_km(
                frame.iloc[0]["pickup_lat"],
                frame.iloc[0]["pickup_lon"],
                frame.iloc[0]["dropoff_lat"],
                frame.iloc[0]["dropoff_lon"],
            )
        )

        sigma = float(self._metadata.get("residual_std") or max(2.5, self._metadata["metrics"]["rmse"]))
        margin = max(2.0, 1.28 * sigma)
        low = max(3.0, predicted - margin)
        high = predicted + margin

        sla = int(sla_minutes or BASE_SLA_MINUTES)
        risk_probability = 0.5 * (1 + math.erf((predicted - sla) / (sigma * math.sqrt(2)))) if sigma > 0 else 0.0
        if risk_probability >= 0.65:
            risk_level = "high"
        elif risk_probability >= 0.35:
            risk_level = "medium"
        else:
            risk_level = "low"

        factors = self._explain(frame, predicted)
        positives = [
            factor for factor in factors if factor["direction"] == "delay" and factor["impact"] >= 0.4
        ][:3]
        if positives:
            joined = " & ".join(factor["label"] for factor in positives)
            summary = f"+{round(sum(f['impact'] for f in positives), 1)} mins due to {joined}"
        else:
            summary = "No adverse operational factors — clear run expected"

        return {
            "eta_minutes": round(predicted, 1),
            "distance_km": round(distance, 2),
            "confidence_low": round(low, 1),
            "confidence_high": round(high, 1),
            "sla_minutes": sla,
            "delay_risk": bool(risk_probability >= 0.5),
            "risk_level": risk_level,
            "risk_probability": round(float(risk_probability), 3),
            "factors": factors,
            "summary": summary,
            "model": self._metadata.get("best_model"),
            "model_mae": self._metadata["metrics"]["mae"],
            "model_rmse": self._metadata["metrics"]["rmse"],
            "model_r2": self._metadata["metrics"]["r2"],
        }

    def _explain(self, frame: pd.DataFrame, predicted: float) -> list[dict[str, Any]]:
        row = frame.iloc[0].to_dict()
        perturbations: list[tuple[str, str, Any]] = []

        if row.get("traffic_density") != "Low":
            perturbations.append(
                (f"{row['traffic_density']} traffic density", "traffic_density", "Low")
            )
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

        factors: list[dict[str, Any]] = []
        assert self._pipeline is not None
        for label, column, safe_value in perturbations:
            adjusted = frame.copy()
            adjusted.loc[adjusted.index[0], column] = safe_value
            adjusted_prediction = float(self._pipeline.predict(adjusted)[0])
            impact = predicted - adjusted_prediction
            if abs(impact) < 0.25:
                continue
            factors.append(
                {
                    "label": label,
                    "impact": round(impact, 1),
                    "direction": "delay" if impact > 0 else "gain",
                }
            )

        # Core travel + prep contribution, reported for transparency.
        speed = {"Motorcycle": 27.0, "Scooter": 22.0, "Bicycle": 13.0}.get(row.get("vehicle_type"), 24.0)
        distance = float(
            haversine_km(row["pickup_lat"], row["pickup_lon"], row["dropoff_lat"], row["dropoff_lon"])
        )
        factors.append(
            {
                "label": f"{distance:.1f} km travel leg",
                "impact": round(distance / speed * 60, 1),
                "direction": "baseline",
            }
        )
        prep = float(row.get("prep_time_min") or prep_minutes_for(str(row.get("order_type"))))
        factors.append(
            {"label": "Kitchen / packing prep", "impact": round(prep, 1), "direction": "baseline"}
        )
        factors.sort(key=lambda item: item["impact"], reverse=True)
        return factors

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
