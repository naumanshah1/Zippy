"""Programmatic Alembic migration runner used at startup and by the CLI."""
from __future__ import annotations

import logging
import os

from alembic import command
from alembic.config import Config

from app.core.settings import BACKEND_DIR, settings

logger = logging.getLogger("zippy.migrate")


def alembic_config() -> Config:
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    # Alembic's ConfigParser interpolates '%', so escape it in the URL.
    config.set_main_option("sqlalchemy.url", settings.database_url.replace("%", "%%"))
    return config


def run_migrations() -> None:
    if os.getenv("ZIPPY_SKIP_MIGRATIONS", "").strip() in {"1", "true", "yes"}:
        logger.info("migrations skipped by ZIPPY_SKIP_MIGRATIONS")
        return
    command.upgrade(alembic_config(), "head")
    # Alembic's fileConfig replaces the root logging setup with WARN + no
    # handlers, which would hide every later startup log line.
    from app.core.logging import configure_logging

    configure_logging(force=True)
    logger.info("database migrations up to date")
