import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bike,
  CheckCircle2,
  Clock,
  MapPin,
  Navigation,
  Package,
  Phone,
  QrCode,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  Truck,
} from "lucide-react";
import QRVerifier from "../components/QRVerifier";
import { Badge, EmptyState, Field, Modal, PageHeader, RiskBadge, Skeleton, Spinner, Stat, StatusBadge } from "../components/ui";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { useOrderStream } from "../lib/realtime";
import { cx, dateTime, inr, minutes, number, timeAgo } from "../lib/format";

export default function Courier() {
  const { config, notify } = useApp();
  const [profile, setProfile] = useState(null);
  const [assignments, setAssignments] = useState([]);
  const [history, setHistory] = useState([]);
  const [performance, setPerformance] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [verifierOrder, setVerifierOrder] = useState(null);
  const [exceptionOrder, setExceptionOrder] = useState(null);
  const [exceptionForm, setExceptionForm] = useState({ reason: "", note: "" });
  const [locationState, setLocationState] = useState({ status: "idle", message: "" });
  const [tab, setTab] = useState("active");

  const load = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      try {
        const [me, list, past, stats] = await Promise.all([
          api.courierMe(),
          api.courierAssignments(),
          api.courierHistory(12),
          api.courierPerformance(),
        ]);
        setProfile(me.courier);
        setAssignments(list.assignments);
        setHistory(past.history);
        setPerformance(stats);
        setError(null);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [],
  );

  useEffect(() => {
    load();
  }, [load]);

  useOrderStream(() => load(true), { enabled: Boolean(profile), pollMs: 20000 });

  const activeOrders = useMemo(
    () => assignments.filter((order) => ["PRE_DELIVERY", "IN_TRANSIT"].includes(order.status)),
    [assignments],
  );

  const run = async (order, action, successMessage) => {
    setBusyId(order.id);
    try {
      await action();
      notify(successMessage);
      await load(true);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusyId(null);
    }
  };

  const toggleStatus = async () => {
    if (!profile) return;
    const next = profile.status === "available" ? "off_duty" : "available";
    try {
      await api.courierStatus(next);
      setProfile({ ...profile, status: next });
      notify(next === "available" ? "You are available for assignments." : "You are marked off duty.");
    } catch (err) {
      notify(err.message, "error");
    }
  };

  const shareLocation = async (order, mode = "gps") => {
    if (mode === "simulated") {
      setBusyId(order.id);
      try {
        const jitter = () => (Math.random() - 0.5) * 0.008;
        await api.shareLocation(order.id, {
          lat: order.pickup.lat + (order.dropoff.lat - order.pickup.lat) * 0.5 + jitter(),
          lon: order.pickup.lon + (order.dropoff.lon - order.pickup.lon) * 0.5 + jitter(),
          speed_kph: 24,
          heading: 90,
          battery_pct: 85,
          source: "simulated",
          recorded_at: new Date().toISOString(),
        });
        notify("Simulated telemetry sent — clearly labelled as simulated in the operations map.");
        await load(true);
      } catch (err) {
        notify(err.message, "error");
      } finally {
        setBusyId(null);
      }
      return;
    }

    if (!navigator.geolocation) {
      setLocationState({ status: "unsupported", message: "This browser has no geolocation API." });
      return;
    }
    setLocationState({ status: "requesting", message: "Waiting for location permission…" });
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          await api.shareLocation(order.id, {
            lat: position.coords.latitude,
            lon: position.coords.longitude,
            accuracy_m: position.coords.accuracy,
            speed_kph: position.coords.speed != null ? Math.max(0, position.coords.speed * 3.6) : null,
            heading: position.coords.heading ?? null,
            source: "gps",
            recorded_at: new Date().toISOString(),
          });
          setLocationState({ status: "sent", message: `Location shared (${Math.round(position.coords.accuracy)} m accuracy).` });
          notify("Live location shared with operations.");
          await load(true);
        } catch (err) {
          setLocationState({ status: "error", message: err.message });
        }
      },
      (geoError) => {
        setLocationState({
          status: "denied",
          message:
            geoError.code === geoError.PERMISSION_DENIED
              ? "Location permission was denied. Enable it in the browser or use simulated telemetry for the demo."
              : "Location could not be determined right now.",
        });
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 },
    );
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <EmptyState
        icon={TriangleAlert}
        title="Courier workspace unavailable"
        description={error}
        action={
          <button type="button" onClick={() => load()} className="btn btn-secondary btn-sm">
            Retry
          </button>
        }
      />
    );
  }

  const level = performance;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Courier application"
        title={profile ? `Good to see you, ${profile.name.split(" ")[0]}.` : "Courier workspace"}
        description="Assignments, pickup confirmation, QR handoff and your delivery record — designed for one-handed use on the road."
        actions={
          <>
            <button type="button" onClick={() => load(true)} className="btn btn-secondary" disabled={refreshing}>
              {refreshing ? <Spinner size={14} /> : <RefreshCw size={14} />} Sync
            </button>
            <button
              type="button"
              onClick={toggleStatus}
              className={cx("btn", profile?.status === "available" ? "btn-secondary" : "btn-primary")}
            >
              <span className={cx("h-2 w-2 rounded-full", profile?.status === "available" ? "bg-success" : "bg-warn")} />
              {profile?.status === "available" ? "Available" : "Off duty"}
            </button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Active" value={activeOrders.length} icon={Truck} tone="accent" sub="Pre-delivery + transit" />
        <Stat label="Completed" value={level?.completed ?? 0} icon={CheckCircle2} tone="success" sub="All time" />
        <Stat
          label="On-time rate"
          value={level?.on_time_rate != null ? `${Math.round(level.on_time_rate * 100)}%` : "—"}
          icon={Clock}
          sub="Against zone SLA"
        />
        <Stat
          label="Avg variance"
          value={level?.avg_eta_variance != null ? `${level.avg_eta_variance > 0 ? "+" : ""}${number(level.avg_eta_variance, 1)}m` : "—"}
          icon={Navigation}
          sub="Actual vs predicted"
        />
      </div>

      {locationState.message ? (
        <div
          className={cx(
            "rounded-xl border px-3.5 py-2.5 text-[11.5px]",
            locationState.status === "error" || locationState.status === "denied"
              ? "soft-danger text-danger"
              : "soft-accent text-ink",
          )}
        >
          {locationState.message}
        </div>
      ) : null}

      <div className="flex gap-1 rounded-xl border border-line bg-surface p-1">
        {[
          { id: "active", label: `Active (${activeOrders.length})` },
          { id: "history", label: "History" },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cx(
              "flex-1 rounded-lg px-3 py-2 text-[12px] font-semibold transition",
              tab === item.id ? "bg-brand-bg text-brand-ink" : "text-muted hover:text-ink",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "active" ? (
        activeOrders.length === 0 ? (
          <EmptyState
            icon={Bike}
            title="No active assignments"
            description="New deliveries appear here in real time when dispatch assigns them to you."
          />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {activeOrders.map((order) => (
              <article key={order.id} className="surface-card animate-rise overflow-hidden">
                <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-ink">
                      {order.code}
                      <StatusBadge status={order.status} />
                      <RiskBadge level={order.prediction.risk_level} />
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {order.customer.name} · {timeAgo(order.timeline.created_at)} · {inr(order.pricing.total)}
                    </p>
                  </div>
                  <span className="tabular shrink-0 text-right">
                    <span className="block font-display text-lg font-semibold text-ink">
                      {minutes(order.prediction.eta_minutes, 0)}
                    </span>
                    <span className="block text-[9.5px] text-muted">predicted</span>
                  </span>
                </div>

                <div className="space-y-2.5 px-4 py-3">
                  <div className="flex gap-2 text-[11.5px]">
                    <MapPin size={14} className="mt-0.5 shrink-0 text-brand" />
                    <div>
                      <p className="font-semibold text-ink">{order.pickup.label}</p>
                      <p className="text-muted">Pickup · {order.zone.name}</p>
                    </div>
                  </div>
                  <div className="flex gap-2 text-[11.5px]">
                    <Navigation size={14} className="mt-0.5 shrink-0 text-accent" />
                    <div>
                      <p className="font-semibold text-ink">{order.customer.address}</p>
                      <p className="text-muted">
                        Drop-off · {number(order.prediction.distance_km, 1)} km · SLA {order.prediction.sla_minutes}m
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
                    <a href={`tel:${order.customer.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1 hover:text-ink">
                      <Phone size={11} /> {order.customer.phone}
                    </a>
                    {order.customer.notes ? <span className="chip">“{order.customer.notes}”</span> : null}
                    <span className="chip">{order.payment.method === "COD" ? `Collect ${inr(order.pricing.total)}` : "Paid online"}</span>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {order.status === "PRE_DELIVERY" ? (
                      <>
                        <button
                          type="button"
                          onClick={() => run(order, () => api.acceptAssignment(order.id), "Assignment accepted.")}
                          disabled={busyId === order.id}
                          className="btn btn-primary flex-1"
                        >
                          <CheckCircle2 size={14} /> Accept
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            run(order, () => api.rejectAssignment(order.id), "Assignment released to dispatch.")
                          }
                          disabled={busyId === order.id}
                          className="btn btn-secondary"
                        >
                          Decline
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => run(order, () => api.arriveOrder(order.id), "Arrival recorded.")}
                          disabled={busyId === order.id}
                          className="btn btn-secondary flex-1"
                        >
                          <MapPin size={14} /> I’ve arrived
                        </button>
                        <button
                          type="button"
                          onClick={() => setVerifierOrder(order)}
                          className="btn btn-primary flex-1"
                        >
                          <QrCode size={14} /> Scan QR
                        </button>
                      </>
                    )}
                    {order.status === "PRE_DELIVERY" ? (
                      <button
                        type="button"
                        onClick={() => run(order, () => api.pickupOrder(order.id), "Pickup confirmed — order is now in transit.")}
                        disabled={busyId === order.id}
                        className="btn btn-secondary flex-1"
                      >
                        <Package size={14} /> Confirm pickup
                      </button>
                    ) : null}
                  </div>

                  {order.status === "IN_TRANSIT" ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => shareLocation(order, "gps")}
                        disabled={busyId === order.id}
                        className="btn btn-secondary btn-sm flex-1"
                      >
                        <Navigation size={12} /> Share live location
                      </button>
                      <button
                        type="button"
                        onClick={() => shareLocation(order, "simulated")}
                        disabled={busyId === order.id}
                        className="btn btn-ghost btn-sm"
                        title="Sends telemetry marked as simulated"
                      >
                        Simulate ping
                      </button>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap gap-2 border-t border-line pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setExceptionOrder(order);
                        setExceptionForm({ reason: config?.exception_reasons?.[0] || "Customer unreachable", note: "" });
                      }}
                      className="btn btn-ghost btn-sm"
                    >
                      <TriangleAlert size={12} /> Report exception
                    </button>
                    <Link to={`/track/${order.code}`} className="btn btn-ghost btn-sm">
                      Order details
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )
      ) : (
        <div className="surface-card overflow-hidden">
          {history.length === 0 ? (
            <EmptyState icon={Clock} title="No completed deliveries yet" description="Your closed deliveries will appear here." />
          ) : (
            <ul className="divide-y divide-line">
              {history.map((order) => (
                <li key={order.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-[12.5px] font-semibold text-ink">
                      {order.code}
                      <StatusBadge status={order.status} />
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-muted">
                      {order.zone.name} · {dateTime(order.timeline.completed_at || order.timeline.created_at)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="tabular text-[12.5px] font-semibold text-ink">
                      {order.actual_minutes != null ? minutes(order.actual_minutes, 1) : "—"}
                    </p>
                    <p className="text-[10px] text-muted">
                      predicted {minutes(order.prediction.eta_minutes, 1)}
                      {order.sla_met != null ? ` · ${order.sla_met ? "SLA met" : "SLA missed"}` : ""}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {verifierOrder ? (
        <QRVerifier
          order={verifierOrder}
          open={Boolean(verifierOrder)}
          onClose={() => setVerifierOrder(null)}
          onVerified={() => {
            setVerifierOrder(null);
            load(true);
          }}
        />
      ) : null}

      <Modal
        open={Boolean(exceptionOrder)}
        onClose={() => setExceptionOrder(null)}
        title="Report a delivery exception"
        subtitle={exceptionOrder ? `${exceptionOrder.code} · ${exceptionOrder.zone.name}` : ""}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setExceptionOrder(null)} className="btn btn-secondary">
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                try {
                  await api.reportCourierException(exceptionOrder.id, exceptionForm);
                  notify("Exception reported to operations.");
                  setExceptionOrder(null);
                  load(true);
                } catch (err) {
                  notify(err.message, "error");
                }
              }}
            >
              Submit report
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <Field label="Reason">
            <select
              className="field"
              value={exceptionForm.reason}
              onChange={(event) => setExceptionForm({ ...exceptionForm, reason: event.target.value })}
            >
              {(config?.exception_reasons || ["Customer unreachable"]).map((reason) => (
                <option key={reason} value={reason}>
                  {reason}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Note" hint="Operations sees this immediately.">
            <textarea
              rows={3}
              className="field"
              value={exceptionForm.note}
              onChange={(event) => setExceptionForm({ ...exceptionForm, note: event.target.value })}
              placeholder="What happened at the doorstep?"
            />
          </Field>
          <p className="flex items-center gap-1.5 text-[10.5px] text-muted">
            <ShieldCheck size={12} className="text-success" /> Exceptions are logged with your identity and timestamp.
          </p>
        </div>
      </Modal>
    </div>
  );
}
