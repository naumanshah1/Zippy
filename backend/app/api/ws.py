"""In-process realtime hub with one-time WebSocket tickets.

The frontend subscribes to order updates and automatically falls back to
polling when the socket is unavailable. Tickets are short-lived and single use
so access tokens never appear in WebSocket URLs.
"""
from __future__ import annotations

import asyncio
import secrets
import threading
from datetime import timedelta
from typing import Any

from fastapi import APIRouter, Depends, Query, WebSocket, WebSocketDisconnect

from app.api import deps
from app.db import utcnow
from app.models import User

router = APIRouter(tags=["realtime"])


class Hub:
    def __init__(self) -> None:
        self._connections: set[WebSocket] = set()
        self._loops: dict[WebSocket, asyncio.AbstractEventLoop] = {}
        self._lock = threading.Lock()
        self._loop: asyncio.AbstractEventLoop | None = None

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        with self._lock:
            self._connections.add(websocket)
            self._loops[websocket] = asyncio.get_running_loop()

    def disconnect(self, websocket: WebSocket) -> None:
        with self._lock:
            self._connections.discard(websocket)
            self._loops.pop(websocket, None)

    async def _broadcast(self, payload: dict[str, Any]) -> None:
        with self._lock:
            targets = list(self._connections)
        for connection in targets:
            try:
                await connection.send_json(payload)
            except Exception:
                self.disconnect(connection)

    def publish(self, event: str, data: dict[str, Any]) -> None:
        """Thread-safe publish used from sync request handlers."""
        loop = self._loop
        if loop is None:
            return
        payload = {"type": event, "at": utcnow().isoformat() + "Z", **data}
        try:
            asyncio.run_coroutine_threadsafe(self._broadcast(payload), loop)
        except RuntimeError:  # pragma: no cover - loop shutting down
            pass


hub = Hub()
_tickets: dict[str, tuple[int, Any]] = {}
_ticket_lock = threading.Lock()


@router.post("/api/realtime/ticket")
def issue_ticket(user: User = Depends(deps.current_user)):
    ticket = secrets.token_urlsafe(24)
    with _ticket_lock:
        now = utcnow()
        for key, (_, expiry) in list(_tickets.items()):
            if expiry < now:
                _tickets.pop(key, None)
        _tickets[ticket] = (user.id, now + timedelta(seconds=60))
    return {"ticket": ticket, "expires_in": 60, "url": "/api/ws/orders"}


@router.websocket("/api/ws/orders")
async def orders_socket(websocket: WebSocket, ticket: str = Query(default="")):
    with _ticket_lock:
        entry = _tickets.pop(ticket, None)
    if entry is None or entry[1] < utcnow():
        await websocket.close(code=4401)
        return
    await hub.connect(websocket)
    try:
        await websocket.send_json({"type": "connected", "user_id": entry[0]})
        while True:
            message = await websocket.receive_text()
            if message == "ping":
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        hub.disconnect(websocket)
    except Exception:
        hub.disconnect(websocket)


def publish_order(order, event: str = "order.updated") -> None:
    hub.publish(
        event,
        {
            "order_id": order.id,
            "code": order.code,
            "status": order.status,
            "status_label": order.status,
            "courier_id": order.courier_id,
        },
    )
