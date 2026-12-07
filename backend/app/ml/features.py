"""Leakage-free feature engineering shared by training and inference.

Raw order-level fields go in; derived travel features (Haversine distance, time
of day, peak/weekend flags, prep-time estimate, ordinal encodings) come out.
Every transformation is stateless, so it is safe to compute it inside the
scikit-learn pipeline before any fitted preprocessing step.
"""
from __future__ import annotations

from collections.abc import Iterable
from typing import Any

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin

EARTH_RADIUS_KM = 6371.0088

TRAFFIC_MULTIPLIER = {"Low": 1.0, "Medium": 1.22, "High": 1.5, "Jam": 1.95}
WEATHER_MULTIPLIER = {"Sunny": 1.0, "Cloudy": 1.06, "Fog": 1.24, "Stormy": 1.42}
VEHICLE_SPEED_KMPH = {"Motorcycle": 27.0, "Scooter": 22.0, "Bicycle": 13.0}
PREP_TIME_BY_TYPE = {"Meals & Food": 16.0, "Daily Groceries": 6.0, "Express Parcels": 3.0}
TRAFFIC_SCORE = {"Low": 0, "Medium": 1, "High": 2, "Jam": 3}
WEATHER_SCORE = {"Sunny": 0, "Cloudy": 1, "Fog": 2, "Stormy": 3}

NUMERIC_FEATURES = [
    "distance_km",
    "hour_of_day",
    "is_peak_hour",
    "is_weekend",
    "prep_time_min",
    "traffic_score",
    "weather_score",
    "courier_age",
    "courier_rating",
    "vehicle_condition",
    "multiple_deliveries",
    "festival",
    "pickup_lat",
    "pickup_lon",
    "dropoff_lat",
    "dropoff_lon",
]

CATEGORICAL_FEATURES = ["weather", "traffic_density", "vehicle_type", "order_type", "city_type"]

TARGET = "time_taken_min"

FEATURE_LABELS = {
    "distance_km": "Travel distance",
    "hour_of_day": "Hour of day",
    "is_peak_hour": "Peak-hour window",
    "is_weekend": "Weekend traffic",
    "prep_time_min": "Kitchen prep time",
    "traffic_score": "Traffic density",
    "weather_score": "Weather severity",
    "courier_age": "Courier age",
    "courier_rating": "Courier rating",
    "vehicle_condition": "Vehicle condition",
    "multiple_deliveries": "Batched deliveries",
    "festival": "Festival period",
    "pickup_lat": "Pickup latitude",
    "pickup_lon": "Pickup longitude",
    "dropoff_lat": "Drop-off latitude",
    "dropoff_lon": "Drop-off longitude",
    "weather": "Weather condition",
    "traffic_density": "Traffic category",
    "vehicle_type": "Vehicle type",
    "order_type": "Order category",
    "city_type": "City zone type",
}


def haversine_km(lat1: Any, lon1: Any, lat2: Any, lon2: Any) -> Any:
    """Great-circle distance in kilometres. Accepts scalars or array-likes."""
    scalar = np.isscalar(lat1) and np.isscalar(lat2)
    la1 = np.radians(np.asarray(lat1, dtype=float))
    lo1 = np.radians(np.asarray(lon1, dtype=float))
    la2 = np.radians(np.asarray(lat2, dtype=float))
    lo2 = np.radians(np.asarray(lon2, dtype=float))
    dlat = la2 - la1
    dlon = lo2 - lo1
    a = np.sin(dlat / 2.0) ** 2 + np.cos(la1) * np.cos(la2) * np.sin(dlon / 2.0) ** 2
    distance = EARTH_RADIUS_KM * 2.0 * np.arcsin(np.sqrt(np.clip(a, 0.0, 1.0)))
    return float(distance) if scalar else distance


def prep_minutes_for(order_type: str, item_count: int = 1) -> float:
    base = PREP_TIME_BY_TYPE.get(order_type, 8.0)
    return round(base + max(0, item_count - 1) * 1.5, 1)


def _hour_from_time(series: pd.Series) -> pd.Series:
    text = series.astype(str).str.strip()
    parsed = pd.to_datetime(text, format="%H:%M", errors="coerce")
    numeric = pd.to_numeric(text, errors="coerce")
    hours = parsed.dt.hour.fillna(numeric.fillna(12).astype(float).clip(0, 23))
    minutes = parsed.dt.minute.fillna(0)
    return (hours.fillna(12) + minutes / 60.0).clip(0, 23.99)


def build_feature_frame(raw: pd.DataFrame) -> pd.DataFrame:
    """Map raw order columns to the engineered model feature frame."""
    frame = raw.copy()
    for column in (
        "courier_age",
        "courier_rating",
        "pickup_lat",
        "pickup_lon",
        "dropoff_lat",
        "dropoff_lon",
    ):
        frame[column] = pd.to_numeric(frame.get(column), errors="coerce")

    frame["distance_km"] = haversine_km(
        frame["pickup_lat"].to_numpy(dtype=float),
        frame["pickup_lon"].to_numpy(dtype=float),
        frame["dropoff_lat"].to_numpy(dtype=float),
        frame["dropoff_lon"].to_numpy(dtype=float),
    )

    hour = _hour_from_time(frame["order_time"])
    frame["hour_of_day"] = hour
    hour_bucket = hour.astype(int)
    frame["is_peak_hour"] = hour_bucket.isin([8, 9, 10, 11, 17, 18, 19, 20, 21]).astype(int)
    weekday = pd.to_datetime(frame["order_date"], errors="coerce").dt.weekday
    frame["is_weekend"] = weekday.isin([5, 6]).fillna(False).astype(int)

    if "prep_time_min" not in frame:
        frame["prep_time_min"] = 0.0
    frame["prep_time_min"] = pd.to_numeric(frame["prep_time_min"], errors="coerce")
    derived_prep = frame.get("order_type", pd.Series("", index=frame.index)).map(
        lambda value: PREP_TIME_BY_TYPE.get(str(value), 8.0)
    )
    frame["prep_time_min"] = frame["prep_time_min"].fillna(derived_prep)

    frame["traffic_density"] = frame.get("traffic_density", pd.Series("Low", index=frame.index)).fillna("Low")
    frame["weather"] = frame.get("weather", pd.Series("Sunny", index=frame.index)).fillna("Sunny")
    frame["vehicle_type"] = frame.get("vehicle_type", pd.Series("Motorcycle", index=frame.index)).fillna("Motorcycle")
    frame["order_type"] = frame.get("order_type", pd.Series("Meals & Food", index=frame.index)).fillna("Meals & Food")
    frame["city_type"] = frame.get("city_type", pd.Series("Urban", index=frame.index)).fillna("Urban")

    frame["traffic_score"] = frame["traffic_density"].map(TRAFFIC_SCORE).fillna(1.0)
    frame["weather_score"] = frame["weather"].map(WEATHER_SCORE).fillna(0.0)
    frame["vehicle_condition"] = pd.to_numeric(frame.get("vehicle_condition"), errors="coerce").fillna(7)
    frame["multiple_deliveries"] = (
        pd.to_numeric(frame.get("multiple_deliveries"), errors="coerce").fillna(0).clip(0, 3)
    )
    frame["festival"] = pd.to_numeric(frame.get("festival"), errors="coerce").fillna(0).clip(0, 1)

    for column in NUMERIC_FEATURES:
        frame[column] = pd.to_numeric(frame[column], errors="coerce")

    return frame[NUMERIC_FEATURES + CATEGORICAL_FEATURES]


class FeatureEngineer(BaseEstimator, TransformerMixin):
    """Stateless transformer: raw order columns -> engineered feature DataFrame."""

    def fit(self, X: Iterable, y: Any = None) -> FeatureEngineer:
        return self

    def transform(self, X: Iterable) -> pd.DataFrame:
        if isinstance(X, pd.DataFrame):
            raw = X
        else:
            raw = pd.DataFrame(X)
        engineered = build_feature_frame(raw)
        return engineered.fillna(engineered.median(numeric_only=True)).fillna(0)

    def get_feature_names_out(self, input_features: Any = None) -> np.ndarray:
        return np.asarray(NUMERIC_FEATURES + CATEGORICAL_FEATURES, dtype=object)
