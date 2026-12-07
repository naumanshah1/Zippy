import { useEffect, useRef } from "react";
import { api } from "./api";

/**
 * Subscribe to order events over WebSocket with an automatic polling fallback.
 * The socket uses a single-use ticket so access tokens never appear in URLs.
 */
export function useOrderStream(onEvent, { enabled = true, pollMs = 15000 } = {}) {
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    if (!enabled) return undefined;
    let closed = false;
    let socket = null;
    let pollTimer = null;
    let heartbeat = null;
    let reconnectTimer = null;
    let attempts = 0;

    const startPolling = () => {
      if (pollTimer || closed) return;
      pollTimer = window.setInterval(() => {
        handler.current?.({ type: "poll" });
      }, pollMs);
    };

    const stopPolling = () => {
      if (pollTimer) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const connect = async () => {
      if (closed) return;
      try {
        const ticket = await api.realtimeTicket();
        const scheme = window.location.protocol === "https:" ? "wss" : "ws";
        socket = new WebSocket(`${scheme}://${window.location.host}${ticket.url}?ticket=${encodeURIComponent(ticket.ticket)}`);
        socket.onopen = () => {
          attempts = 0;
          stopPolling();
          heartbeat = window.setInterval(() => {
            if (socket?.readyState === WebSocket.OPEN) socket.send("ping");
          }, 25000);
        };
        socket.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data);
            if (payload.type !== "pong" && payload.type !== "connected") handler.current?.(payload);
          } catch {
            /* ignore malformed frames */
          }
        };
        socket.onclose = () => {
          if (heartbeat) window.clearInterval(heartbeat);
          heartbeat = null;
          if (closed) return;
          startPolling();
          attempts += 1;
          if (attempts <= 3) {
            reconnectTimer = window.setTimeout(connect, Math.min(20000, 2000 * attempts));
          }
        };
        socket.onerror = () => {
          startPolling();
        };
      } catch {
        startPolling();
      }
    };

    connect();
    return () => {
      closed = true;
      stopPolling();
      if (heartbeat) window.clearInterval(heartbeat);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (socket && socket.readyState <= WebSocket.OPEN) socket.close();
    };
  }, [enabled, pollMs]);
}
