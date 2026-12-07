"""Small in-process rate limiter.

Good enough for a single-instance deployment and for brute-force protection in
front of login/QR endpoints. For multi-instance deployments swap the backend
for Redis — the interface is intentionally narrow.
"""
from __future__ import annotations

import threading
import time
from collections import defaultdict, deque

from app.core.errors import RateLimitError


class RateLimiter:
    def __init__(self, limit: int, window_seconds: int):
        self.limit = limit
        self.window = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str) -> None:
        now = time.monotonic()
        with self._lock:
            bucket = self._hits[key]
            while bucket and now - bucket[0] > self.window:
                bucket.popleft()
            if len(bucket) >= self.limit:
                retry = max(1, int(self.window - (now - bucket[0])))
                raise RateLimitError(f"Too many attempts. Try again in {retry}s.")
            bucket.append(now)

    def reset(self, key: str) -> None:
        with self._lock:
            self._hits.pop(key, None)


login_limiter = RateLimiter(limit=8, window_seconds=300)
register_limiter = RateLimiter(limit=5, window_seconds=3600)
verify_limiter = RateLimiter(limit=12, window_seconds=300)
telemetry_limiter = RateLimiter(limit=240, window_seconds=60)
write_limiter = RateLimiter(limit=60, window_seconds=60)
