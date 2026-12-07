"""Model registry: immutable versioned artifacts plus an active pointer."""
from __future__ import annotations

import json
import shutil
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy.orm import Session

from app.config import ARTIFACT_DIR, METADATA_PATH, MODEL_PATH
from app.models import ModelVersion

VERSIONS_DIR = ARTIFACT_DIR / "versions"
INDEX_PATH = VERSIONS_DIR / "index.json"


def _index() -> list[dict[str, Any]]:
    if INDEX_PATH.is_file():
        try:
            return json.loads(INDEX_PATH.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            return []
    return []


def _write_index(rows: list[dict[str, Any]]) -> None:
    VERSIONS_DIR.mkdir(parents=True, exist_ok=True)
    INDEX_PATH.write_text(json.dumps(rows, indent=2), encoding="utf-8")


def archive(metadata: dict[str, Any]) -> dict[str, Any]:
    """Copy the freshly trained artifacts into an immutable version folder."""
    version = metadata.get("version") or datetime.now(UTC).strftime("v%Y%m%dT%H%M%SZ")
    metadata["version"] = version
    target = VERSIONS_DIR / version
    target.mkdir(parents=True, exist_ok=True)
    shutil.copy2(MODEL_PATH, target / "eta_model.joblib")
    (target / "metadata.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")

    rows = [row for row in _index() if row["version"] != version]
    rows.append(
        {
            "version": version,
            "algorithm": metadata.get("best_model"),
            "trained_at": metadata.get("trained_at"),
            "metrics": metadata.get("metrics", {}),
            "rows": metadata.get("rows"),
            "dataset_sha256": metadata.get("dataset_sha256"),
            "active": True,
        }
    )
    for row in rows:
        row["active"] = row["version"] == version
    rows.sort(key=lambda row: row.get("trained_at") or "", reverse=True)
    _write_index(rows)
    return metadata


def list_versions() -> list[dict[str, Any]]:
    return _index()


def active_version() -> str | None:
    for row in _index():
        if row.get("active"):
            return row["version"]
    return None


def activate(version: str) -> dict[str, Any]:
    source = VERSIONS_DIR / version
    if not source.is_dir():
        raise FileNotFoundError(f"Unknown model version '{version}'")
    shutil.copy2(source / "eta_model.joblib", MODEL_PATH)
    shutil.copy2(source / "metadata.json", METADATA_PATH)
    rows = _index()
    found = False
    for row in rows:
        row["active"] = row["version"] == version
        found = found or row["version"] == version
    if not found:
        raise FileNotFoundError(f"Unknown model version '{version}'")
    _write_index(rows)
    return json.loads(METADATA_PATH.read_text(encoding="utf-8"))


def sync_database(db: Session, metadata: dict[str, Any], artifact_path: Path | None = None) -> ModelVersion:
    """Upsert the active model version into the database (for audit/monitoring)."""
    version = metadata.get("version") or "unversioned"
    row = db.query(ModelVersion).filter(ModelVersion.version == version).first()
    trained_raw = metadata.get("trained_at")
    try:
        trained_at = datetime.fromisoformat(str(trained_raw).replace("Z", "+00:00")).replace(tzinfo=None)
    except (TypeError, ValueError):
        trained_at = datetime.now(UTC).replace(tzinfo=None)
    if row is None:
        row = ModelVersion(version=version)
        db.add(row)
    row.algorithm = metadata.get("best_model", "")
    row.trained_at = trained_at
    row.dataset_rows = int(metadata.get("rows") or 0)
    row.metrics = metadata.get("metrics", {})
    row.artifact_path = str(artifact_path or (VERSIONS_DIR / version / "eta_model.joblib"))
    row.dataset_sha256 = metadata.get("dataset_sha256", "")
    row.notes = "Synthetic-data evaluation; not a real-world accuracy claim."
    db.query(ModelVersion).filter(ModelVersion.version != version).update({"is_active": False})
    row.is_active = True
    db.commit()
    db.refresh(row)
    return row
