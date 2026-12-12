"""Zippy Delivery — FastAPI application factory."""
from __future__ import annotations

import asyncio
import logging
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api import ws
from app.api.routers import (
    account,
    admin,
    analytics,
    auth,
    courier,
    dispatch,
    marketplace,
    merchant,
    ml,
    orders,
    payments,
    system,
    telemetry,
)
from app.core.errors import install_error_handlers
from app.core.logging import configure_logging
from app.core.middleware import RequestContextMiddleware, SecurityHeadersMiddleware
from app.core.readiness import mark_ready, ready
from app.core.settings import FRONTEND_DIST, settings
from app.db import SessionLocal
from app.ml import registry
from app.ml.engine import get_engine

logger = logging.getLogger("zippy.startup")


def _startup_seed() -> None:
    from app.services import bootstrap

    db = SessionLocal()
    try:
        summary = bootstrap.seed_all(db)
        try:
            registry.sync_database(db, get_engine().metadata)
        except Exception:  # pragma: no cover - model sync is best effort
            logger.warning("model registry sync failed", exc_info=True)
        if summary["demo_accounts"]:
            logger.info("demo accounts available: %s", [row["email"] for row in summary["demo_accounts"]])
        logger.info(
            "startup seed complete (orders seeded=%s, backfilled=%s)",
            summary["seeded_orders"],
            summary["backfilled_orders"],
        )
    finally:
        db.close()


def _bootstrap() -> None:
    """Migrations, model loading and the demo seed — off the startup path."""
    from app.migrate import run_migrations

    logger.info("startup: checking database schema")
    try:
        run_migrations()
    except Exception:  # pragma: no cover - keeps the API reachable for diagnosis
        logger.exception("startup migration failed")
    logger.info("startup: preparing ETA model")
    try:
        get_engine().ensure_model()
    except Exception:  # pragma: no cover - training failure surfaces via /api/health
        logger.exception("model could not be prepared at startup")
    logger.info("startup: seeding demo data")
    try:
        _startup_seed()
    except Exception:  # pragma: no cover - keeps the API reachable for diagnosis
        logger.exception("startup seed failed")
    mark_ready()
    logger.info("startup: ready to serve")


@asynccontextmanager
async def lifespan(app: FastAPI):
    configure_logging()
    ws.hub.bind_loop(asyncio.get_running_loop())
    # Uvicorn only opens its listening socket once this lifespan yields. A
    # hosting platform scans for that port, so nothing slow may run here.
    # Tests need the schema in place before the first request, so they stay
    # synchronous.
    if settings.env == "test":
        _bootstrap()
    else:
        threading.Thread(target=_bootstrap, name="zippy-bootstrap", daemon=True).start()
        logger.info("startup: listening now; schema, model and seed run in the background")
    yield


class ReadinessMiddleware:
    """Answer 503 with Retry-After until migrations and the seed finish."""

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") == "http" and not ready.is_set():
            path = scope.get("path", "")
            if path.startswith("/api/") and path != "/api/health":
                response = JSONResponse(
                    {"detail": "Starting up. Retry shortly."},
                    status_code=503,
                    headers={"Retry-After": "5"},
                )
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


def create_app() -> FastAPI:
    configure_logging()
    app = FastAPI(
        title="Zippy Delivery API",
        description=(
            "Intelligent last-mile delivery platform: ML ETA prediction, courier operations, "
            "IoT telemetry and cryptographic QR proof-of-delivery."
        ),
        version=settings.app_version,
        lifespan=lifespan,
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_origin_regex=r"http://(localhost|127\.0\.0\.1):\d+",
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID", "X-Device-Key", "X-Razorpay-Signature"],
        expose_headers=["X-Request-ID"],
        max_age=600,
    )
    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(RequestContextMiddleware)
    # Added last so it is the outermost layer: it must short-circuit before
    # anything touches a database whose schema may not exist yet.
    app.add_middleware(ReadinessMiddleware)
    install_error_handlers(app)

    for router in (
        system.router,
        auth.router,
        marketplace.router,
        merchant.router,
        account.router,
        orders.router,
        dispatch.router,
        courier.router,
        telemetry.router,
        analytics.router,
        ml.router,
        payments.router,
        admin.router,
        ws.router,
    ):
        app.include_router(router)

    _mount_uploads(app)
    _mount_frontend(app)
    return app


def _mount_uploads(app: FastAPI) -> None:
    """Merchant product images uploaded through the portal."""
    upload_dir = Path(settings.uploads_dir)
    upload_dir.mkdir(parents=True, exist_ok=True)
    app.mount("/uploads", StaticFiles(directory=upload_dir), name="uploads")


def _mount_frontend(app: FastAPI) -> None:
    dist: Path = FRONTEND_DIST
    if not (dist / "index.html").exists():
        @app.get("/", include_in_schema=False)
        def api_root():
            return {
                "service": "Zippy Delivery API",
                "version": settings.app_version,
                "docs": "/api/docs",
                "note": "Build the frontend (npm run build) to serve the console from this server.",
            }

        return

    assets = dist / "assets"
    if assets.is_dir():
        app.mount("/assets", StaticFiles(directory=assets), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path.startswith("api"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (dist / full_path).resolve()
        if full_path and candidate.is_file() and str(candidate).startswith(str(dist.resolve())):
            return FileResponse(candidate)
        return FileResponse(dist / "index.html")


app = create_app()
