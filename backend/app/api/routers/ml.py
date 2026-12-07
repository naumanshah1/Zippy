"""ETA prediction, model registry and retraining."""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api import deps
from app.core.errors import NotFoundError
from app.db import utcnow
from app.ml import registry
from app.ml.engine import get_engine
from app.ml.monitor import drift_report
from app.models import PredictionLog, User
from app.schemas import ActivateModelRequest, PredictRequest, RetrainRequest
from app.services import audit, catalog

router = APIRouter(prefix="/api", tags=["ml"])
logger = logging.getLogger("zippy.ml")
IST = timezone(timedelta(hours=5, minutes=30))


@router.post("/predict")
def predict(request: PredictRequest, db: Session = Depends(deps.get_db)):
    zone = catalog.get_zone(db, request.zone_id)
    now_ist = datetime.now(IST)
    features = {
        "courier_age": request.courier_age,
        "courier_rating": request.courier_rating,
        "pickup_lat": request.pickup_lat if request.pickup_lat is not None else zone["hub_lat"],
        "pickup_lon": request.pickup_lon if request.pickup_lon is not None else zone["hub_lon"],
        "dropoff_lat": request.dropoff_lat if request.dropoff_lat is not None else zone["lat"],
        "dropoff_lon": request.dropoff_lon if request.dropoff_lon is not None else zone["lon"],
        "order_date": now_ist.strftime("%Y-%m-%d"),
        "order_time": now_ist.strftime("%H:%M"),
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
    db.add(
        PredictionLog(
            model_version=prediction.get("model_version", ""),
            eta_minutes=prediction["eta_minutes"],
            distance_km=prediction["distance_km"],
            latency_ms=prediction.get("latency_ms", 0),
            traffic_density=request.traffic_density,
            weather=request.weather,
            vehicle_type=request.vehicle_type,
        )
    )
    db.commit()
    return {"zone": zone["name"], "prediction": prediction}


@router.get("/model")
def model_metadata():
    metadata = get_engine().metadata
    return metadata


@router.get("/model/versions")
def model_versions(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    return {"versions": registry.list_versions(), "active": registry.active_version()}


@router.post("/model/activate")
def activate_model(
    payload: ActivateModelRequest,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.ops_user),
):
    try:
        metadata = registry.activate(payload.version)
    except FileNotFoundError as exc:
        raise NotFoundError(str(exc)) from exc
    get_engine().reload()
    registry.sync_database(db, metadata)
    audit.record(db, action="model.activated", actor=viewer, entity_type="model", entity_id=payload.version)
    return {"message": f"Model {payload.version} is now serving predictions.", "metadata": metadata}


@router.post("/model/retrain")
def retrain_model(
    request: RetrainRequest,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.ops_user),
):
    from app.ml.train_model import train_and_save

    started = utcnow()
    metadata = train_and_save(rows=request.rows, seed=request.seed)
    get_engine().reload()
    registry.sync_database(db, metadata)
    audit.record(
        db,
        action="model.retrained",
        actor=viewer,
        entity_type="model",
        entity_id=metadata.get("version"),
        detail={"rows": request.rows, "seed": request.seed},
    )
    return {
        "message": f"Trained {len(metadata['leaderboard'])} models on {metadata['rows']} rows",
        "version": metadata.get("version"),
        "duration_seconds": round((utcnow() - started).total_seconds(), 1),
        "metadata": metadata,
    }


@router.get("/model/monitoring")
def monitoring(
    days: int = 7,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    return drift_report(db, days=days)
