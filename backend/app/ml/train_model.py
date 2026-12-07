"""Zippy Delivery — synthetic dataset generation + ML model training.

Run standalone:
    python -m app.ml.train_model --rows 5000 --seed 42

The generated dataset mimics Bengaluru last-mile operations with all 16 domain
features. Feature engineering (Haversine distance, hour of day, peak/weekend
flags, prep time) happens *inside* the scikit-learn pipeline, so no target
information leaks into cross-validation.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import time
from datetime import UTC, datetime, timedelta

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LinearRegression
from sklearn.model_selection import KFold, cross_validate, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from app.config import (
    ARTIFACT_DIR,
    CATEGORIES,
    DATASET_PATH,
    METADATA_PATH,
    MODEL_PATH,
    PRODUCTS,
    WEATHER_OPTIONS,
    ZONES,
)
from app.ml.features import (
    CATEGORICAL_FEATURES,
    FEATURE_LABELS,
    NUMERIC_FEATURES,
    PREP_TIME_BY_TYPE,
    TARGET,
    TRAFFIC_MULTIPLIER,
    VEHICLE_SPEED_KMPH,
    WEATHER_MULTIPLIER,
    FeatureEngineer,
    build_feature_frame,
    haversine_km,
)

try:  # XGBoost is preferred but the pipeline stays usable without it.
    from xgboost import XGBRegressor

    HAS_XGBOOST = True
except Exception:  # pragma: no cover - environment dependent
    XGBRegressor = None  # type: ignore[assignment]
    HAS_XGBOOST = False

RAW_COLUMNS = [
    "courier_age",
    "courier_rating",
    "pickup_lat",
    "pickup_lon",
    "dropoff_lat",
    "dropoff_lon",
    "order_date",
    "order_time",
    "pickup_time",
    "weather",
    "traffic_density",
    "vehicle_condition",
    "order_type",
    "vehicle_type",
    "multiple_deliveries",
    "festival",
    "city_type",
    TARGET,
]

RANDOM_SEED = 42


def _weighted_choice(rng: np.random.Generator, values: list, probabilities: list, size: int) -> np.ndarray:
    return rng.choice(np.asarray(values, dtype=object), size=size, p=np.asarray(probabilities, dtype=float))


def _peak_weights() -> list[float]:
    weights = []
    for hour in range(24):
        if 8 <= hour <= 10 or 17 <= hour <= 21:
            weights.append(4.2)
        elif 12 <= hour <= 14:
            weights.append(2.4)
        elif 0 <= hour <= 5:
            weights.append(0.15)
        else:
            weights.append(1.0)
    return weights


def generate_dataset(rows: int = 5000, seed: int = RANDOM_SEED) -> pd.DataFrame:
    """Create a realistic, reproducible Bengaluru last-mile delivery dataset."""
    rng = np.random.default_rng(seed)
    n = int(rows)

    zone_ids = [zone["id"] for zone in ZONES]
    zone_lookup = {zone["id"]: zone for zone in ZONES}
    zone_probabilities = [0.19, 0.17, 0.14, 0.1, 0.12, 0.1, 0.08, 0.1]

    drop_zones = _weighted_choice(rng, zone_ids, zone_probabilities, n)
    cross_zone = rng.random(n) < 0.22
    pickup_zones = np.where(cross_zone, _weighted_choice(rng, zone_ids, zone_probabilities, n), drop_zones)

    pickup_lat = np.empty(n)
    pickup_lon = np.empty(n)
    dropoff_lat = np.empty(n)
    dropoff_lon = np.empty(n)
    city_type = np.empty(n, dtype=object)

    for i in range(n):
        pickup = zone_lookup[pickup_zones[i]]
        dropoff = zone_lookup[drop_zones[i]]
        pickup_lat[i] = pickup["hub_lat"] + rng.normal(0, 0.0025)
        pickup_lon[i] = pickup["hub_lon"] + rng.normal(0, 0.0025)
        dropoff_lat[i] = dropoff["lat"] + rng.normal(0, 0.012)
        dropoff_lon[i] = dropoff["lon"] + rng.normal(0, 0.012)
        city_type[i] = dropoff["city_type"]

    distances = haversine_km(pickup_lat, pickup_lon, dropoff_lat, dropoff_lon)
    # A small share of extreme-distance orders (inter-zone courier runs).
    long_haul = rng.random(n) < 0.04
    distances = np.where(long_haul, distances * rng.uniform(1.6, 2.4, n), distances)
    distances = np.clip(distances, 0.8, 24.0)

    today = datetime.now(UTC).date()
    day_offsets = rng.integers(0, 180, n)
    order_dates = [today - timedelta(days=int(offset)) for offset in day_offsets]
    weekday = np.array([date.weekday() for date in order_dates])
    is_weekend = (weekday >= 5).astype(int)

    peak_bias = np.where(np.isin(weekday, [0, 1, 2, 3, 4]), 0.72, 0.5)
    peak_hours = np.array([8, 9, 10, 17, 18, 19, 20])
    off_hours = np.array([6, 7, 11, 12, 13, 14, 15, 16, 21, 22, 23, 0, 1, 2, 3, 4, 5])
    hour_values = np.where(
        rng.random(n) < peak_bias,
        rng.choice(peak_hours, n),
        rng.choice(off_hours, n),
    )
    minutes = rng.integers(0, 60, n)
    order_times = [f"{int(hour):02d}:{int(minute):02d}" for hour, minute in zip(hour_values, minutes, strict=False)]
    is_peak = np.isin(hour_values, peak_hours).astype(int)

    month = np.array([date.month for date in order_dates])
    monsoon = np.isin(month, [6, 7, 8, 9, 10])
    weather = np.empty(n, dtype=object)
    for i in range(n):
        probs = [0.42, 0.22, 0.13, 0.23] if monsoon[i] else [0.64, 0.2, 0.08, 0.08]
        weather[i] = rng.choice(WEATHER_OPTIONS, p=probs)
    weather_score = pd.Series(weather).map({w: i for i, w in enumerate(WEATHER_OPTIONS)}).to_numpy()

    traffic = np.empty(n, dtype=object)
    for i in range(n):
        if is_peak[i] and is_weekend[i]:
            probs = [0.12, 0.36, 0.36, 0.16]
        elif is_peak[i]:
            probs = [0.08, 0.28, 0.4, 0.24]
        elif is_weekend[i]:
            probs = [0.34, 0.4, 0.2, 0.06]
        else:
            probs = [0.46, 0.36, 0.14, 0.04]
        if weather_score[i] == 3:
            probs = [probs[0] * 0.45, probs[1], probs[2] * 1.4, probs[3] * 1.9]
        traffic[i] = rng.choice(["Low", "Medium", "High", "Jam"], p=np.asarray(probs) / np.sum(probs))

    festival = (rng.random(n) < np.where(np.isin(month, [10, 11]), 0.22, 0.06)).astype(int)

    order_types = _weighted_choice(rng, CATEGORIES, [0.46, 0.32, 0.22], n)
    vehicle = np.empty(n, dtype=object)
    for i in range(n):
        if order_types[i] == "Daily Groceries":
            probs = [0.5, 0.42, 0.08]
        elif order_types[i] == "Express Parcels":
            probs = [0.62, 0.3, 0.08]
        else:
            probs = [0.7, 0.27, 0.03]
        vehicle[i] = rng.choice(["Motorcycle", "Scooter", "Bicycle"], p=probs)

    multiple_deliveries = rng.choice([0, 1, 2, 3], size=n, p=[0.56, 0.25, 0.13, 0.06])
    courier_age = rng.integers(20, 47, n)
    courier_rating = np.round(rng.normal(4.55, 0.32, n).clip(3.5, 5.0), 2)
    vehicle_condition = rng.choice([4, 5, 6, 7, 8, 9, 10], size=n, p=[0.04, 0.08, 0.15, 0.24, 0.26, 0.17, 0.06])

    product_lookup = {category: [p for p in PRODUCTS if p["category"] == category] for category in CATEGORIES}
    prep_time = np.array(
        [
            PREP_TIME_BY_TYPE[cat] + rng.integers(0, 8)
            for cat in order_types
        ],
        dtype=float,
    )

    speed = np.array([VEHICLE_SPEED_KMPH[v] for v in vehicle])
    condition_factor = 1.0 + (7 - vehicle_condition) * 0.038
    rating_factor = 1.0 + (4.55 - courier_rating) * 0.07
    age_factor = 1.0 + np.abs(courier_age - 29) * 0.0035

    travel_min = (
        distances
        / np.maximum(speed / condition_factor / rating_factor / age_factor, 6.0)
        * 60.0
        * np.array([TRAFFIC_MULTIPLIER[t] for t in traffic])
        * np.array([WEATHER_MULTIPLIER[w] for w in weather])
    )
    batching = multiple_deliveries * rng.uniform(3.6, 5.4, n)
    festival_extra = festival * rng.uniform(2.0, 4.2, n)
    weekend_extra = is_weekend * rng.uniform(0.2, 1.4, n)

    noise = rng.normal(0, 2.6, n)
    time_taken = np.clip(travel_min + prep_time + batching + festival_extra + weekend_extra + noise, 5.0, 180.0).round(1)

    dataset = pd.DataFrame(
        {
            "courier_age": courier_age,
            "courier_rating": courier_rating,
            "pickup_lat": pickup_lat.round(6),
            "pickup_lon": pickup_lon.round(6),
            "dropoff_lat": dropoff_lat.round(6),
            "dropoff_lon": dropoff_lon.round(6),
            "order_date": [date.isoformat() for date in order_dates],
            "order_time": order_times,
            "pickup_time": [
                (datetime.strptime(t, "%H:%M") + timedelta(minutes=float(p))).strftime("%H:%M")
                for t, p in zip(order_times, prep_time, strict=False)
            ],
            "weather": weather,
            "traffic_density": traffic,
            "vehicle_condition": vehicle_condition,
            "order_type": order_types,
            "vehicle_type": vehicle,
            "multiple_deliveries": multiple_deliveries,
            "festival": festival,
            "city_type": city_type,
            TARGET: time_taken,
        }
    )
    _ = product_lookup
    return dataset[RAW_COLUMNS]


def build_pipeline(model) -> Pipeline:
    numeric_pipe = Pipeline(
        steps=[
            ("impute", SimpleImputer(strategy="median")),
            ("scale", StandardScaler()),
        ]
    )
    categorical_pipe = Pipeline(
        steps=[
            ("impute", SimpleImputer(strategy="most_frequent")),
            ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
        ]
    )
    transformer = ColumnTransformer(
        transformers=[
            ("num", numeric_pipe, NUMERIC_FEATURES),
            ("cat", categorical_pipe, CATEGORICAL_FEATURES),
        ],
        remainder="drop",
    )
    return Pipeline(
        steps=[
            ("features", FeatureEngineer()),
            ("prep", transformer),
            ("model", model),
        ]
    )


def candidate_models() -> dict:
    models = {
        "Linear Regression": LinearRegression(),
        "Random Forest": RandomForestRegressor(
            n_estimators=260,
            max_depth=16,
            min_samples_leaf=2,
            random_state=RANDOM_SEED,
            n_jobs=-1,
        ),
        "Gradient Boosting": GradientBoostingRegressor(
            n_estimators=320,
            learning_rate=0.06,
            max_depth=4,
            subsample=0.9,
            random_state=RANDOM_SEED,
        ),
    }
    if HAS_XGBOOST:
        models["XGBoost"] = XGBRegressor(
            n_estimators=420,
            learning_rate=0.05,
            max_depth=6,
            subsample=0.9,
            colsample_bytree=0.9,
            reg_lambda=1.2,
            objective="reg:squarederror",
            random_state=RANDOM_SEED,
            n_jobs=-1,
            tree_method="hist",
        )
    return models


def _importance_from_pipeline(pipeline: Pipeline) -> list[dict]:
    prep: ColumnTransformer = pipeline.named_steps["prep"]
    model = pipeline.named_steps["model"]
    try:
        names = list(prep.get_feature_names_out())
    except Exception:  # pragma: no cover - defensive
        names = [f"f{i}" for i in range(len(getattr(model, "coef_", []) or []))]

    if hasattr(model, "feature_importances_"):
        weights = np.asarray(model.feature_importances_, dtype=float)
    elif hasattr(model, "coef_"):
        weights = np.abs(np.asarray(model.coef_, dtype=float).ravel())
    else:  # pragma: no cover - defensive
        weights = np.zeros(len(names))

    totals: dict[str, float] = {}
    for name, weight in zip(names, weights, strict=False):
        raw_name = name.split("__", 1)[-1]
        base = None
        for feature in NUMERIC_FEATURES:
            if raw_name == feature:
                base = feature
                break
        if base is None:
            for feature in CATEGORICAL_FEATURES:
                if raw_name.startswith(f"{feature}_"):
                    base = feature
                    break
        base = base or raw_name
        totals[base] = totals.get(base, 0.0) + float(weight)

    total_weight = sum(totals.values()) or 1.0
    rows = [
        {
            "feature": feature,
            "label": FEATURE_LABELS.get(feature, feature.replace("_", " ").title()),
            "importance": round(value / total_weight, 4),
        }
        for feature, value in totals.items()
    ]
    return sorted(rows, key=lambda row: row["importance"], reverse=True)


def train_and_save(rows: int = 5000, seed: int = RANDOM_SEED) -> dict:
    ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)
    DATASET_PATH.parent.mkdir(parents=True, exist_ok=True)

    dataset = generate_dataset(rows=rows, seed=seed)
    dataset.to_csv(DATASET_PATH, index=False)

    feature_columns = [column for column in RAW_COLUMNS if column != TARGET]
    X = dataset[feature_columns]
    y = dataset[TARGET]

    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=seed)
    cv = KFold(n_splits=5, shuffle=True, random_state=seed)
    scoring = {
        "mae": "neg_mean_absolute_error",
        "rmse": "neg_root_mean_squared_error",
        "r2": "r2",
    }

    leaderboard: list[dict] = []
    fitted: dict[str, Pipeline] = {}
    for name, estimator in candidate_models().items():
        started = time.time()
        pipeline = build_pipeline(estimator)
        scores = cross_validate(pipeline, X_train, y_train, cv=cv, scoring=scoring, n_jobs=-1)
        pipeline.fit(X_train, y_train)
        predictions = pipeline.predict(X_test)
        test_mae = float(np.mean(np.abs(y_test - predictions)))
        test_rmse = float(np.sqrt(np.mean((y_test - predictions) ** 2)))
        test_r2 = float(1 - np.sum((y_test - predictions) ** 2) / np.sum((y_test - np.mean(y_test)) ** 2))
        fitted[name] = pipeline
        leaderboard.append(
            {
                "name": name,
                "cv_mae": round(float(-scores["test_mae"].mean()), 3),
                "cv_rmse": round(float(-scores["test_rmse"].mean()), 3),
                "cv_r2": round(float(scores["test_r2"].mean()), 4),
                "test_mae": round(test_mae, 3),
                "test_rmse": round(test_rmse, 3),
                "test_r2": round(test_r2, 4),
                "fit_seconds": round(time.time() - started, 2),
            }
        )

    leaderboard.sort(key=lambda row: (row["test_rmse"], -row["test_r2"]))
    best = leaderboard[0]
    best_pipeline = fitted[best["name"]]
    predictions = best_pipeline.predict(X_test)
    residuals = np.asarray(y_test) - predictions
    residual_std = float(np.std(residuals))

    rng = np.random.default_rng(seed)
    sample_size = min(320, len(predictions))
    indices = np.sort(rng.choice(len(predictions), size=sample_size, replace=False))
    test_predictions = [
        {
            "actual": round(float(y_test.iloc[i]), 1),
            "predicted": round(float(predictions[i]), 1),
            "order_type": str(X_test.iloc[i]["order_type"]),
            "traffic_density": str(X_test.iloc[i]["traffic_density"]),
            "weather": str(X_test.iloc[i]["weather"]),
            "distance_km": round(
                float(
                    haversine_km(
                        X_test.iloc[i]["pickup_lat"],
                        X_test.iloc[i]["pickup_lon"],
                        X_test.iloc[i]["dropoff_lat"],
                        X_test.iloc[i]["dropoff_lon"],
                    )
                ),
                2,
            ),
        }
        for i in indices
    ]

    engineered = build_feature_frame(dataset)
    trained_at = datetime.now(UTC)
    version_id = "v" + trained_at.strftime("%Y%m%dT%H%M%SZ")
    dataset_sha256 = hashlib.sha256(DATASET_PATH.read_bytes()).hexdigest()
    training_profile = {
        "numeric": {
            "eta_minutes": {
                "mean": round(float(dataset[TARGET].mean()), 2),
                "std": round(float(dataset[TARGET].std()), 2),
            },
            "distance_km": {
                "mean": round(float(engineered["distance_km"].mean()), 2),
                "std": round(float(engineered["distance_km"].std()), 2),
            },
            "prep_time_min": {
                "mean": round(float(engineered["prep_time_min"].mean()), 2),
                "std": round(float(engineered["prep_time_min"].std()), 2),
            },
        },
        "categorical": {
            column: {
                str(key): round(float(value), 4)
                for key, value in engineered[column].value_counts(normalize=True).items()
            }
            for column in CATEGORICAL_FEATURES
        },
    }
    metadata = {
        "version": version_id,
        "best_model": best["name"],
        "trained_at": trained_at.isoformat(),
        "dataset_sha256": dataset_sha256,
        "rows": int(len(dataset)),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "metrics": {
            "mae": best["test_mae"],
            "rmse": best["test_rmse"],
            "r2": best["test_r2"],
            "cv_mae": best["cv_mae"],
            "cv_rmse": best["cv_rmse"],
            "cv_r2": best["cv_r2"],
        },
        "residual_std": round(residual_std, 3),
        "leaderboard": leaderboard,
        "feature_importance": _importance_from_pipeline(best_pipeline),
        "test_predictions": test_predictions,
        "dataset_summary": {
            "avg_time_min": round(float(dataset[TARGET].mean()), 1),
            "median_time_min": round(float(dataset[TARGET].median()), 1),
            "avg_distance_km": round(float(engineered["distance_km"].mean()), 2),
            "peak_share": round(float(engineered["is_peak_hour"].mean()), 3),
            "weekend_share": round(float(engineered["is_weekend"].mean()), 3),
            "date_from": str(dataset["order_date"].min()),
            "date_to": str(dataset["order_date"].max()),
            "zones": len(ZONES),
            "xgboost_available": HAS_XGBOOST,
        },
        "feature_columns": feature_columns,
        "feature_definitions": {
            **{column: {"type": "numeric", "engineered": True} for column in NUMERIC_FEATURES},
            **{column: {"type": "categorical", "engineered": False} for column in CATEGORICAL_FEATURES},
        },
        "training_profile": training_profile,
        "target": TARGET,
        "evaluation": {
            "basis": "synthetic_dataset",
            "note": (
                "Metrics describe held-out rows from the generated dataset and are not "
                "evidence of real-world accuracy. Operational error is reported separately."
            ),
        },
    }

    joblib.dump(best_pipeline, MODEL_PATH)
    METADATA_PATH.write_text(json.dumps(metadata, indent=2), encoding="utf-8")

    from app.ml import registry

    return registry.archive(metadata)


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Zippy Delivery ETA models.")
    parser.add_argument("--rows", type=int, default=5000, help="Synthetic dataset row count")
    parser.add_argument("--seed", type=int, default=RANDOM_SEED, help="Random seed")
    args = parser.parse_args()

    metadata = train_and_save(rows=args.rows, seed=args.seed)
    print(f"Dataset rows : {metadata['rows']}")
    print(f"Best model   : {metadata['best_model']}")
    print(f"MAE / RMSE / R2: {metadata['metrics']['mae']} / {metadata['metrics']['rmse']} / {metadata['metrics']['r2']}")
    print("Leaderboard:")
    for row in metadata["leaderboard"]:
        print(
            f"  {row['name']:<20} MAE {row['test_mae']:>6.2f}  RMSE {row['test_rmse']:>6.2f}  "
            f"R2 {row['test_r2']:>6.3f}  CV-RMSE {row['cv_rmse']:>6.2f}"
        )
    print(f"Model saved  : {MODEL_PATH}")


if __name__ == "__main__":
    main()
