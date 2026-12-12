"""Process-wide readiness flag.

The API starts listening immediately so a hosting platform can detect the port,
then runs migrations, model loading and the demo seed on a background thread.
Until that finishes, data routes answer 503 instead of touching a missing schema.
"""
from __future__ import annotations

import threading

ready = threading.Event()


def is_ready() -> bool:
    return ready.is_set()


def mark_ready() -> None:
    ready.set()
