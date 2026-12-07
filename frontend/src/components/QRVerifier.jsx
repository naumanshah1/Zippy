import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, KeyRound, QrCode, ScanLine, ShieldAlert, ShieldCheck, Sparkles } from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { Badge, Modal, Spinner } from "./ui";
import { cx, minutes, number } from "../lib/format";

export default function QRVerifier({ order, open, onClose, onVerified }) {
  const { notify } = useApp();
  const [tab, setTab] = useState("camera");
  const [payload, setPayload] = useState("");
  const [error, setError] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [cameraReady, setCameraReady] = useState(false);
  const scannerRef = useRef(null);
  const verifyingRef = useRef(false);
  const orderRef = useRef(order);
  const verifiedRef = useRef(onVerified);
  const closeRef = useRef(onClose);

  orderRef.current = order;
  verifiedRef.current = onVerified;
  closeRef.current = onClose;

  const orderId = order?.id;

  useEffect(() => {
    if (open && orderRef.current) {
      setPayload(orderRef.current.qr?.payload || "");
      setError(null);
      setTab("camera");
      setCameraReady(false);
      setCameraError(null);
    }
  }, [open, orderId]);

  const verify = useCallback(
    async (token) => {
      const current = orderRef.current;
      if (!current || verifyingRef.current) return;
      verifyingRef.current = true;
      setVerifying(true);
      setError(null);
      try {
        const result = await api.verifyQr(current.id, token);
        const verification = result.verification;
        notify(
          verification?.message ||
            `Handoff verified · ${minutes(result.actual_minutes ?? 0, 1)} actual vs ${minutes(result.prediction.eta_minutes, 1)} predicted.`,
        );
        verifiedRef.current?.(result);
        closeRef.current?.();
      } catch (err) {
        const message =
          err.status === 401
            ? "Sign in as a courier or dispatcher before scanning a delivery pass."
            : err.status === 403
              ? "This delivery is assigned to a different courier."
              : err.message;
        setError(message);
        notify(message, "error");
      } finally {
        verifyingRef.current = false;
        setVerifying(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    if (!open || tab !== "camera") return undefined;
    let cancelled = false;
    let scanner = null;

    const startScanner = async () => {
      try {
        const module = await import("html5-qrcode");
        if (cancelled) return;
        scanner = new module.Html5Qrcode("zippy-qr-reader", { verbose: false });
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decoded) => {
            if (cancelled) return;
            setPayload(decoded);
            verify(decoded);
          },
          () => {},
        );
        if (!cancelled) setCameraReady(true);
      } catch (err) {
        if (!cancelled) {
          setCameraError(
            err?.message?.includes("permission") || err?.name === "NotAllowedError"
              ? "Camera permission was denied. Allow camera access or verify with the token below."
              : "No camera stream available in this browser session. Use the manual token verifier below.",
          );
        }
      }
    };

    startScanner();
    return () => {
      cancelled = true;
      setCameraReady(false);
      const current = scannerRef.current;
      scannerRef.current = null;
      if (current) {
        current
          .stop()
          .then(() => current.clear())
          .catch(() => {});
      }
    };
  }, [open, tab, verify]);

  const tamper = () => {
    const parts = (order?.qr?.payload || "ZIPPY-POD|v2|ORDER|nonce|token").split("|");
    const last = parts.length - 1;
    const token = parts[last] || "token";
    parts[last] = `${token.slice(0, Math.max(8, token.length - 4))}beef`;
    setPayload(parts.join("|"));
    setError(null);
  };

  if (!order) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Courier QR verifier"
      subtitle={`Order ${order.code} · cryptographic proof-of-delivery`}
      width="max-w-2xl"
    >
      <div className="flex gap-1 rounded-xl border border-line bg-canvas p-1">
        <button
          type="button"
          onClick={() => setTab("camera")}
          className={cx(
            "flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[12px] font-semibold transition",
            tab === "camera" ? "bg-brand-bg text-brand-ink" : "text-muted hover:text-ink",
          )}
        >
          <Camera size={14} /> Camera scan
        </button>
        <button
          type="button"
          onClick={() => setTab("manual")}
          className={cx(
            "flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[12px] font-semibold transition",
            tab === "manual" ? "bg-brand-bg text-brand-ink" : "text-muted hover:text-ink",
          )}
        >
          <KeyRound size={14} /> Manual token
        </button>
      </div>

      {tab === "camera" ? (
        <div className="mt-3">
          <div className="scan-frame">
            <div id="zippy-qr-reader" className="h-full w-full [&_video]:h-full [&_video]:w-full [&_video]:object-cover" />
            {!cameraReady ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#05080c]/85 px-6 text-center">
                {cameraError ? (
                  <>
                    <ShieldAlert size={22} className="text-warn" />
                    <p className="max-w-sm text-[12px] leading-relaxed text-slate-300">{cameraError}</p>
                    <button type="button" onClick={() => setTab("manual")} className="btn btn-secondary btn-sm mt-1">
                      Switch to manual token
                    </button>
                  </>
                ) : (
                  <>
                    <ScanLine size={24} className="animate-pulse text-[#c8f751]" />
                    <p className="text-[12px] text-slate-300">Starting rear camera…</p>
                  </>
                )}
              </div>
            ) : (
              <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-medium text-white">
                Align the customer QR inside the frame
              </span>
            )}
          </div>
          <p className="mt-2 text-center text-[11px] text-muted">
            Camera decoding runs fully in-browser via html5-qrcode. Nothing is uploaded until the token is verified.
          </p>
        </div>
      ) : (
        <div className="mt-3 space-y-2.5">
          <label className="field-label" htmlFor="qr-token">
            QR verification payload
          </label>
          <textarea
            id="qr-token"
            value={payload}
            onChange={(event) => setPayload(event.target.value)}
            rows={3}
            className="field font-mono text-[11px] leading-relaxed"
            placeholder="ZIPPY-POD|v2|ORDER_ID|nonce|signature"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setPayload(order.qr?.payload || "");
                  setError(null);
                }}
                className="btn btn-secondary btn-sm"
              >
                <QrCode size={13} /> Load valid token
              </button>
              <button type="button" onClick={tamper} className="btn btn-danger btn-sm">
                <ShieldAlert size={13} /> Try tampered token
              </button>
            </div>
            <span className="text-[10px] text-muted">HMAC-SHA256 · order-bound · expires · single use</span>
          </div>
        </div>
      )}

      {error ? (
        <div className="soft-danger animate-pop mt-3 flex items-start gap-2 rounded-xl border px-3 py-2.5">
          <ShieldAlert size={16} className="mt-0.5 shrink-0 text-danger" />
          <div>
            <p className="text-[12px] font-semibold text-danger">Verification rejected</p>
            <p className="mt-0.5 text-[11px] leading-snug text-danger">{error}</p>
          </div>
        </div>
      ) : null}

      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1.5 text-[10.5px] text-muted">
          <ShieldCheck size={13} className="text-success" />
          Expecting token bound to {order.id}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => verify(payload.trim())}
            disabled={verifying || !payload.trim()}
            className="btn btn-primary"
          >
            {verifying ? <Spinner size={14} /> : <Sparkles size={14} />}
            {verifying ? "Verifying…" : "Scan / verify customer QR token"}
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-elevated px-3 py-2">
        <Badge tone="accent">
          <QrCode size={10} /> QR replaces OTP
        </Badge>
        <span className="text-[10.5px] text-muted">
          On success the order closes as Post-Delivery with actual {number(order.actual_minutes ?? 0, 1)} min vs predicted{" "}
          {number(order.prediction.eta_minutes, 1)} min.
        </span>
      </div>
    </Modal>
  );
}
