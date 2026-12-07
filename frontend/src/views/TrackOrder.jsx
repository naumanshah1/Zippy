import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  Bike,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  MapPin,
  Package,
  QrCode,
  Route,
  ScanLine,
  ShieldCheck,
  Star,
  TriangleAlert,
  Truck,
  Zap,
} from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import QRVerifier from "../components/QRVerifier";
import { EtaGauge } from "../components/Charts";
import { Badge, EmptyState, RiskBadge, Skeleton, Spinner } from "../components/ui";
import {
  cx,
  dateTime,
  inr,
  initials,
  number,
  STATUS,
  timeOnly,
  weightLabel,
} from "../lib/format";

function Stepper({ order }) {
  const currentStep = STATUS[order.status]?.step ?? 0;
  const steps = [
    {
      key: "PRE_DELIVERY",
      title: "Pre-Delivery",
      helper: "Validated & assigned",
      timestamp: order.timeline.created_at,
      icon: ClipboardCheck,
    },
    {
      key: "IN_TRANSIT",
      title: "Delivery",
      helper: "Out for delivery / in-transit",
      timestamp: order.timeline.dispatched_at,
      icon: Bike,
    },
    {
      key: "COMPLETED",
      title: "Post-Delivery",
      helper: "QR verified & completed",
      timestamp: order.timeline.completed_at,
      icon: ShieldCheck,
    },
  ];

  return (
    <div className="surface-card animate-rise p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-muted">Delivery lifecycle</p>
        <Badge tone={STATUS[order.status]?.tone}>{STATUS[order.status]?.helper}</Badge>
      </div>
      <ol className="grid gap-2 sm:grid-cols-3">
        {steps.map((step, index) => {
          const Icon = step.icon;
          const done = index < currentStep || order.status === "COMPLETED";
          const active = index === currentStep && order.status !== "COMPLETED";
          return (
            <li
              key={step.key}
              className={cx(
                "relative flex items-start gap-3 rounded-xl border px-3 py-3 transition",
                active
                  ? "border-brand"
                  : done
                    ? "border-line bg-elevated"
                    : "border-line bg-surface",
              )}
              style={active ? { background: "color-mix(in srgb, var(--brand) 7%, var(--surface))" } : undefined}
            >
              <span
                className={cx(
                  "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                  done
                    ? "border-brand bg-brand-bg text-brand-ink"
                    : active
                      ? "border-brand text-brand"
                      : "border-line text-muted",
                )}
              >
                {done ? <CheckCircle2 size={16} /> : <Icon size={16} />}
              </span>
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  <span className="tabular">{String(index + 1).padStart(2, "0")}</span>
                  <span className={cx("h-1 w-1 rounded-full", active ? "bg-brand" : "bg-muted")} />
                  {step.title}
                </p>
                <p className="mt-0.5 text-[12px] font-semibold leading-snug text-ink">{step.helper}</p>
                <p className="tabular mt-1 text-[10.5px] text-muted">
                  {step.timestamp ? dateTime(step.timestamp) : index === currentStep + 1 ? "Pending" : "Not started"}
                </p>
              </div>
              {active ? <span className="live-dot absolute right-3 top-3" /> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export default function TrackOrder() {
  const { orderId } = useParams();
  const { notify, user, isStaff, isCourier } = useApp();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [verifierOpen, setVerifierOpen] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [now, setNow] = useState(Date.now());
  const orderRef = useRef(null);

  orderRef.current = order;

  const load = useCallback(async () => {
    try {
      const data = await api.getOrder(orderId);
      setOrder(data);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    setLoading(true);
    load();
    const interval = window.setInterval(() => {
      if (orderRef.current?.status !== "COMPLETED") load();
    }, 12000);
    return () => window.clearInterval(interval);
  }, [load]);

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(tick);
  }, []);

  const elapsed = useMemo(() => {
    if (!order) return 0;
    if (order.status === "COMPLETED") return order.actual_minutes ?? 0;
    return Math.max(0, (now - new Date(order.timeline.created_at).getTime()) / 60000);
  }, [order, now]);

  const simulateArrival = async () => {
    if (!order) return;
    if (!isStaff && !isCourier) {
      notify("Sign in as a courier or dispatcher to move this delivery forward.", "info");
      return;
    }
    if (order.status === "COMPLETED") {
      notify("This delivery is already QR-verified and closed.", "error");
      return;
    }
    try {
      if (order.status === "PRE_DELIVERY") {
        setDispatching(true);
        const updated = await api.dispatch(order.id);
        setOrder(updated);
        notify(`${order.courier.name} is out for delivery with ${order.code}.`);
      }
      setVerifierOpen(true);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setDispatching(false);
    }
  };

  const copyPayload = async () => {
    try {
      await navigator.clipboard.writeText(order.qr.payload);
      notify("QR payload copied to clipboard.");
    } catch {
      notify("Clipboard is blocked in this browser — copy the token from the verifier modal.", "error");
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32 w-full" />
        <div className="grid gap-4 lg:grid-cols-5">
          <Skeleton className="h-72 lg:col-span-3" />
          <Skeleton className="h-72 lg:col-span-2" />
        </div>
      </div>
    );
  }

  if (error || !order) {
    return (
      <EmptyState
        icon={Package}
        title="Order not found"
        description={error || `No Zippy order matches “${orderId}”.`}
        action={
          <Link to="/track" className="btn btn-primary btn-sm">
            <ArrowLeft size={13} /> Back to tracking
          </Link>
        }
      />
    );
  }

  const prediction = order.prediction;
  const completed = order.status === "COMPLETED";
  const progress = completed
    ? 100
    : order.status === "PRE_DELIVERY"
      ? 3
      : Math.min(97, Math.round((elapsed / Math.max(1, prediction.eta_minutes)) * 100));
  const remaining = Math.max(0, prediction.eta_minutes - elapsed);
  const variance = order.actual_minutes != null ? order.actual_minutes - prediction.eta_minutes : null;
  const baselineFactors = prediction.baseline
    ? [
        { label: `${number(prediction.baseline.travel_minutes, 1)} km travel leg`, impact: prediction.baseline.travel_minutes, direction: "baseline" },
        { label: "Kitchen / packing prep", impact: prediction.baseline.prep_minutes, direction: "baseline" },
      ]
    : prediction.factors.filter((factor) => factor.direction === "baseline");
  const delayFactors = prediction.factors.filter((factor) => factor.direction !== "baseline");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to="/track" className="mb-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-muted hover:text-ink">
            <ArrowLeft size={12} /> All deliveries
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">{order.code}</h1>
            <Badge tone={STATUS[order.status]?.tone}>{STATUS[order.status]?.label}</Badge>
            {completed ? (
              <Badge tone="success" icon={<ShieldCheck size={11} />}>
                QR verified
              </Badge>
            ) : (
              <Badge tone="brand" icon={<Zap size={11} />}>
                {prediction.model}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-[11.5px] text-muted">
            Placed {dateTime(order.timeline.created_at)} · {order.customer.name} · {order.zone.name}, Bengaluru
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="chip">#{order.id}</span>
          <button type="button" onClick={() => load()} className="btn btn-secondary btn-sm">
            Sync status
          </button>
        </div>
      </div>

      <Stepper order={order} />

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          {/* ETA card */}
          <section className="surface-card animate-rise p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                  <Clock size={12} /> ML ETA &amp; SLA
                </p>
                <div className="mt-1.5 flex flex-wrap items-end gap-2.5">
                  <span className="tabular font-display text-[38px] font-semibold leading-none tracking-tight text-ink">
                    {number(completed ? order.actual_minutes : prediction.eta_minutes, 1)}
                    <span className="ml-1 text-base font-medium text-muted">min</span>
                  </span>
                  <RiskBadge level={prediction.risk_level} />
                  {completed ? (
                    <Badge tone={order.sla_met ? "success" : "danger"}>{order.sla_met ? "SLA met" : "SLA breached"}</Badge>
                  ) : null}
                </div>
                <p className="mt-1.5 text-[11.5px] text-muted">
                  {completed ? "Actual doorstep handoff time" : `Predicted at order placement · ${prediction.model}`} ·{" "}
                  {number(prediction.distance_km, 2)} km road distance
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 text-right">
                <div className="surface-card-soft px-3 py-2">
                  <p className="text-[9.5px] uppercase tracking-[0.1em] text-muted">Typical range</p>
                  <p className="tabular mt-0.5 text-[12px] font-semibold text-ink">
                    ±{number((prediction.confidence_high - prediction.confidence_low) / 2, 1)} min
                  </p>
                </div>
                <div className="surface-card-soft px-3 py-2">
                  <p className="text-[9.5px] uppercase tracking-[0.1em] text-muted">SLA target</p>
                  <p className="tabular mt-0.5 text-[12px] font-semibold text-ink">{prediction.sla_minutes} min</p>
                </div>
              </div>
            </div>

            <div className="mt-4">
              <EtaGauge
                low={prediction.confidence_low}
                high={prediction.confidence_high}
                eta={completed ? order.actual_minutes : prediction.eta_minutes}
                sla={prediction.sla_minutes}
              />
            </div>

            <div className="mt-4 rounded-xl border border-line bg-canvas px-3 py-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                <span className="font-semibold uppercase tracking-[0.12em] text-muted">
                  {completed ? "Delivered" : order.status === "PRE_DELIVERY" ? "Awaiting courier dispatch" : "Courier progress"}
                </span>
                <span className="tabular text-muted">
                  {completed
                    ? `closed at ${timeOnly(order.timeline.completed_at)}`
                    : order.status === "PRE_DELIVERY"
                      ? "not dispatched"
                      : `${number(elapsed, 0)} / ${number(prediction.eta_minutes, 0)} min`}
                </span>
              </div>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{
                    width: `${progress}%`,
                    background: prediction.delay_risk && !completed ? "var(--danger)" : "var(--brand)",
                  }}
                />
              </div>
              <p className="mt-1.5 text-[10.5px] text-muted">
                {completed
                  ? `Actual ${number(order.actual_minutes, 1)} min vs predicted ${number(prediction.eta_minutes, 1)} min · variance ${
                      variance != null ? `${variance >= 0 ? "+" : ""}${number(variance, 1)} min` : "—"
                    }`
                  : order.status === "PRE_DELIVERY"
                    ? `Courier ${order.courier.name} assigned · pickup ${timeOnly(order.timeline.created_at)}`
                    : remaining > 0
                      ? `≈ ${number(remaining, 0)} min remaining at the current pace`
                      : "Courier is arriving now — scan the customer QR pass"}
              </p>
            </div>

            <div className="mt-4">
              <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                <TriangleAlert size={12} /> ETA explanation · {prediction.summary}
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {delayFactors.slice(0, 6).map((factor) => (
                  <div
                    key={`${factor.label}-${factor.impact}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-line bg-elevated px-2.5 py-1.5"
                  >
                    <span className="text-[11px] text-ink">{factor.label}</span>
                    <span
                      className={cx(
                        "tabular text-[11px] font-semibold",
                        factor.direction === "delay" ? "text-danger" : "text-success",
                      )}
                    >
                      {factor.impact >= 0 ? "+" : ""}
                      {number(factor.impact, 1)} min
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {baselineFactors.map((factor) => (
                  <span key={factor.label} className="chip">
                    <Route size={10} /> {factor.label} · {number(factor.impact, 1)} min
                  </span>
                ))}
              </div>
            </div>
          </section>

          {/* Items & route */}
          <section className="surface-card p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                <Package size={12} /> Order contents
              </p>
              <Badge>{order.item_count} items · {weightLabel(order.weight_g)}</Badge>
            </div>
            <ul className="divide-y divide-line">
              {order.items.map((item) => (
                <li key={item.product_id} className="flex items-center gap-3 py-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-elevated text-lg">{item.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-semibold text-ink">{item.name}</p>
                    <p className="text-[10.5px] text-muted">
                      {item.category} · {item.prep_time} min prep · {weightLabel(item.weight_g)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="tabular text-[12px] font-semibold text-ink">{inr(item.line_total)}</p>
                    <p className="tabular text-[10px] text-muted">× {item.quantity}</p>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex items-center justify-between border-t border-line pt-3">
              <span className="text-[11px] text-muted">Order total</span>
              <span className="tabular font-display text-base font-semibold text-ink">{inr(order.pricing?.total ?? order.subtotal)}</span>
            </div>

            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-line bg-canvas p-3">
                <p className="flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted">
                  <MapPin size={11} className="text-brand" /> Pickup hub
                </p>
                <p className="mt-1 text-[12px] font-semibold text-ink">{order.pickup.label}</p>
                <p className="tabular mt-0.5 text-[10px] text-muted">
                  {number(order.pickup.lat, 4)}, {number(order.pickup.lon, 4)}
                </p>
              </div>
              <div className="rounded-xl border border-line bg-canvas p-3">
                <p className="flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted">
                  <MapPin size={11} className="text-danger" /> Drop-off
                </p>
                <p className="mt-1 text-[12px] font-semibold text-ink">{order.customer.address}</p>
                <p className="tabular mt-0.5 text-[10px] text-muted">
                  {order.zone.name} · {number(order.dropoff.lat, 4)}, {number(order.dropoff.lon, 4)}
                </p>
              </div>
            </div>
          </section>

          {order.exceptions.length > 0 ? (
            <section className="surface-card p-4 sm:p-5">
              <p className="mb-2 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                <TriangleAlert size={12} /> Exception log
              </p>
              <ul className="space-y-2">
                {order.exceptions.map((entry) => (
                  <li key={entry.id} className="rounded-lg border border-line bg-elevated px-3 py-2">
                    <p className="text-[11.5px] font-semibold text-warn">{entry.reason}</p>
                    {entry.note ? <p className="mt-0.5 text-[11px] text-muted">{entry.note}</p> : null}
                    <p className="tabular mt-0.5 text-[10px] text-muted">{dateTime(entry.created_at)}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>

        {/* Right rail */}
        <div className="space-y-4 lg:col-span-2">
          <section className="surface-card animate-rise overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                <QrCode size={12} /> Customer QR pass
              </p>
              {completed ? (
                <Badge tone="success" icon={<ShieldCheck size={10} />}>
                  Verified
                </Badge>
              ) : (
                <Badge tone="accent">Replaces OTP</Badge>
              )}
            </div>

            <div className="px-4 py-4">
              <div className={cx("mx-auto w-fit qr-frame", completed && "opacity-80")}>
                <QRCodeSVG
                  value={order.qr.payload}
                  size={176}
                  level="M"
                  bgColor="#ffffff"
                  fgColor="#0f172a"
                  marginSize={1}
                  aria-label="Delivery verification QR code"
                />
              </div>
              <p className="mt-3 text-center font-mono text-[10px] leading-relaxed text-muted break-all">
                {order.qr.payload}
              </p>
              <div className="mt-1 flex items-center justify-center gap-2">
                <button type="button" onClick={copyPayload} className="btn btn-ghost btn-sm">
                  <Copy size={12} /> Copy payload
                </button>
                <span className="text-[10px] text-muted">SHA-256 signed</span>
              </div>

              <div className="mt-3 space-y-2">
                <button
                  type="button"
                  onClick={simulateArrival}
                  disabled={dispatching || completed}
                  className="btn btn-primary w-full"
                >
                  {dispatching ? <Spinner size={14} /> : completed ? <ShieldCheck size={14} /> : <ScanLine size={14} />}
                  {completed
                    ? "Handoff verified & closed"
                    : dispatching
                      ? "Dispatching courier…"
                      : order.status === "PRE_DELIVERY"
                        ? "Dispatch & simulate courier arrival"
                        : "Simulate courier arrival"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!isStaff && !isCourier) {
                      notify("Sign in as a courier or dispatcher to scan the delivery pass.", "info");
                      return;
                    }
                    setVerifierOpen(true);
                  }}
                  disabled={completed}
                  className="btn btn-secondary w-full"
                >
                  <QrCode size={14} /> {isStaff || isCourier ? "Open courier QR scanner" : "Courier sign-in required to scan"}
                </button>
              </div>
              {!user ? (
                <p className="mt-2 text-center text-[10.5px] text-muted">
                  Handoff completion is restricted to assigned couriers and dispatch staff. Only the QR pass holder can
                  close this delivery.
                </p>
              ) : null}

              <p className="mt-2.5 text-center text-[10px] leading-relaxed text-muted">
                {completed
                  ? `Handoff closed ${dateTime(order.timeline.completed_at)} · proof token single-use.`
                  : "Customer shows this pass at the doorstep. The courier scans it to close the order — no numeric OTP is spoken or entered."}
              </p>
            </div>
          </section>

          {completed ? (
            <section className="surface-card animate-rise p-4">
              <div className="mb-3 flex items-center gap-2">
                <span
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-success"
                  style={{ background: "color-mix(in srgb, var(--success) 14%, transparent)" }}
                >
                  <ShieldCheck size={16} />
                </span>
                <div>
                  <p className="text-[12px] font-semibold text-ink">Proof-of-delivery receipt</p>
                  <p className="text-[10px] text-muted">QR token verified · {dateTime(order.timeline.completed_at)}</p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="surface-card-soft px-2 py-2 text-center">
                  <p className="text-[9px] uppercase tracking-wide text-muted">Predicted</p>
                  <p className="tabular mt-0.5 text-[13px] font-semibold text-ink">{number(prediction.eta_minutes, 1)}m</p>
                </div>
                <div className="surface-card-soft px-2 py-2 text-center">
                  <p className="text-[9px] uppercase tracking-wide text-muted">Actual</p>
                  <p className="tabular mt-0.5 text-[13px] font-semibold text-ink">{number(order.actual_minutes, 1)}m</p>
                </div>
                <div className="surface-card-soft px-2 py-2 text-center">
                  <p className="text-[9px] uppercase tracking-wide text-muted">Variance</p>
                  <p
                    className={cx(
                      "tabular mt-0.5 text-[13px] font-semibold",
                      variance != null && variance > 0 ? "text-danger" : "text-success",
                    )}
                  >
                    {variance != null ? `${variance >= 0 ? "+" : ""}${number(variance, 1)}m` : "—"}
                  </p>
                </div>
              </div>
              <p className="mt-2 text-[10.5px] leading-relaxed text-muted">
                {order.sla_met
                  ? `Delivered inside the ${prediction.sla_minutes}-min SLA window.`
                  : `Delivered outside the ${prediction.sla_minutes}-min SLA — delay logged for model review.`}
              </p>
            </section>
          ) : null}

          <section className="surface-card p-4">
            <p className="mb-3 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
              <Bike size={12} /> Assigned courier
            </p>
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-bg font-display text-sm font-bold text-brand-ink">
                {initials(order.courier.name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-ink">{order.courier.name}</p>
                <p className="text-[10.5px] text-muted">
                  {order.courier.id} · {order.courier.age} yrs · {order.courier.vehicle_type}
                </p>
              </div>
              <span className="chip chip-brand">
                <Star size={10} /> {number(order.courier.rating, 1)}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-[10.5px]">
              <div className="rounded-lg border border-line bg-canvas px-2.5 py-2">
                <p className="text-muted">Vehicle condition</p>
                <div className="mt-1 flex items-center gap-1">
                  {Array.from({ length: 5 }).map((_, index) => (
                    <span
                      key={index}
                      className="h-1.5 flex-1 rounded-full"
                      style={{
                        background:
                          index < Math.round(order.courier.vehicle_condition / 2) ? "var(--brand)" : "var(--line)",
                      }}
                    />
                  ))}
                  <span className="tabular ml-1 text-[10px] text-ink">{order.courier.vehicle_condition}/10</span>
                </div>
              </div>
              <div className="rounded-lg border border-line bg-canvas px-2.5 py-2">
                <p className="text-muted">Conditions</p>
                <p className="mt-1 text-[10.5px] font-medium text-ink">
                  {order.conditions.traffic_density} traffic · {order.conditions.weather}
                </p>
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <span className="chip">{order.conditions.vehicle_type}</span>
              {order.conditions.festival ? <span className="chip chip-warn">Festival</span> : null}
              {order.conditions.multiple_deliveries > 0 ? (
                <span className="chip">{order.conditions.multiple_deliveries} batched stops</span>
              ) : null}
            </div>
          </section>

          <section className="surface-card flex items-center justify-between gap-3 p-4">
            <div>
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">Customer</p>
              <p className="mt-1 text-[12.5px] font-semibold text-ink">{order.customer.name}</p>
              <p className="text-[10.5px] text-muted">{order.customer.phone}</p>
            </div>
            <Link to="/dispatch" className="btn btn-secondary btn-sm">
              <Truck size={13} /> Dispatch board
            </Link>
          </section>
        </div>
      </div>

      <QRVerifier
        order={order}
        open={verifierOpen}
        onClose={() => setVerifierOpen(false)}
        onVerified={(updated) => {
          setOrder(updated);
          load();
        }}
      />
    </div>
  );
}
