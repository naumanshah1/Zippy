"""Operations analytics and model monitoring."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api import deps
from app.ml import monitor
from app.ml.engine import get_engine
from app.models import User
from app.services import analytics

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


@router.get("")
def dashboard(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    payload = analytics.dashboard(db)
    payload["model"] = {
        "algorithm": get_engine().metadata.get("best_model"),
        "version": get_engine().metadata.get("version"),
        "evaluation_basis": "synthetic_dataset",
    }
    return payload


@router.get("/monitoring")
def monitoring(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    return monitor.drift_report(db)


@router.get("/overview")
def overview(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    return {
        "totals": analytics.totals(db),
        "by_status": analytics.by_status(db),
        "by_zone": analytics.by_zone(db),
        "couriers": analytics.courier_performance(db),
        "daily": analytics.delivery_trend(db),
    }
