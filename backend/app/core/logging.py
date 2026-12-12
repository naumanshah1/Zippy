"""Structured JSON logging with request correlation IDs."""
from __future__ import annotations

import contextvars
import json
import logging
import sys
from datetime import UTC, datetime
from typing import Any

_request_id: contextvars.ContextVar[str] = contextvars.ContextVar("request_id", default="-")


def set_request_id(value: str) -> None:
    _request_id.set(value)


def get_request_id() -> str:
    return _request_id.get()


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "ts": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "request_id": get_request_id(),
        }
        for attr in ("event", "order_id", "user_id", "latency_ms", "method", "path", "status_code"):
            value = getattr(record, attr, None)
            if value is not None:
                payload[attr] = value
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str)


def configure_logging(level: str = "INFO", force: bool = False) -> None:
    """Install the JSON formatter. Alembic's fileConfig disables our handlers,
    so `force=True` reinstalls them after migrations."""
    root = logging.getLogger()
    if getattr(root, "_zippy_configured", False) and not force:
        return
    for name in list(logging.root.manager.loggerDict):
        if name.startswith(("zippy", "uvicorn", "app")):
            logging.getLogger(name).disabled = False
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root.handlers = [handler]
    root.setLevel(level.upper())
    logging.getLogger("uvicorn.access").disabled = True
    root._zippy_configured = True  # type: ignore[attr-defined]
