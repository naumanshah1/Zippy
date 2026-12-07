import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bike,
  ClipboardCheck,
  Clock,
  Layers,
  MapPin,
  PackageCheck,
  RefreshCw,
  ScanLine,
  Search,
  ShieldCheck,
  TriangleAlert,
  Truck,
} from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import QRVerifier from "../components/QRVerifier";
import { Badge, EmptyState, Field, Modal, PageHeader, RiskBadge, Skeleton, Spinner, Stat, StatusBadge } from "../components/ui";
import { cx, dateTime, inr, minutes, number, timeAgo } from "../lib/format";

const STAGES = [
  { id: "PRE_DELIVERY", label: "Pre-Delivery", helper: "Validated · courier assigned", icon: ClipboardCheck, tone: "accent" },
  { id: "IN_TRANSIT", label: "In-Transit", helper: "Out for delivery", icon: Bike, tone: "warn" },
  { id: "COMPLETED", label: "Post-Delivery", helper: "QR verified handoff", icon: ShieldCheck, tone: "success" },
];

export default function Dispatch() {
  const { config, notify } = useApp();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("ALL");
  const [zoneFilter, setZoneFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [verifierOrder, setVerifierOrder] = useState(null);
  const [exceptionOrder, setExceptionOrder] = useState(null);
  const [exceptionForm, setExceptionForm] = useState({ reason: "", note: "" });
  const [savingException, setSavingException] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    try {
      const data = await api.listOrders({ limit: 200 });
      setOrders(data.orders);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
    const interval = window.setInterval(() => load(true), 15000);
    return () => window.clearInterval(interval);
  }, [load]);

  const dispatchOrder = async (order) => {
    setBusyId(order.id);
    try {
      const updated = await api.dispatch(order.id);
      setOrders((current) => current.map((item) => (item.id === order.id ? { ...updated, exceptions: item.exceptions } : item)));
      notify(`${order.code} is out for delivery · courier ${order.courier.name}.`);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusyId(null);
    }
  };

  const openException = (order) => {
    setExceptionOrder(order);
    setExceptionForm({ reason: config?.exception_reasons?.[0] || "Customer unreachable", note: "" });
  };

  const submitException = async () => {
    if (!exceptionOrder) return;
    setSavingException(true);
    try {
      await api.logException(exceptionOrder.id, exceptionForm);
      notify(`Exception logged on ${exceptionOrder.code}: ${exceptionForm.reason}.`);
      setExceptionOrder(null);
      load(true);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSavingException(false);
    }
  };

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return orders.filter((order) => {
      const matchesTab = tab === "ALL" || order.status === tab;
      const matchesZone = zoneFilter === "ALL" || order.zone.id === zoneFilter;
      const matchesSearch =
        !needle ||
        order.code.toLowerCase().includes(needle) ||
        order.customer.name.toLowerCase().includes(needle) ||
        order.courier.name.toLowerCase().includes(needle) ||
        order.zone.name.toLowerCase().includes(needle);
      return matchesTab && matchesZone && matchesSearch;
    });
  }, [orders, tab, zoneFilter, search]);

  const counts = {
    ALL: orders.length,
    PRE_DELIVERY: orders.filter((order) => order.status === "PRE_DELIVERY").length,
    IN_TRANSIT: orders.filter((order) => order.status === "IN_TRANSIT").length,
    COMPLETED: orders.filter((order) => order.status === "COMPLETED").length,
  };
  const atRisk = orders.filter((order) => order.status !== "COMPLETED" && order.prediction.delay_risk).length;
  const exceptions = orders.reduce((sum, order) => sum + order.exceptions.length, 0);

  return (
    <div>
      <PageHeader
        eyebrow="Operator console"
        title="Dispatch board"
        description="Move every Bengaluru order through the three delivery stages, monitor ML delay risk and log operational exceptions without leaving the board."
        actions={
          <>
            <button type="button" onClick={() => load(true)} className="btn btn-secondary" disabled={refreshing}>
              {refreshing ? <Spinner size={14} /> : <RefreshCw size={14} />} Sync board
            </button>
            <Link to="/" className="btn btn-primary">
              <Truck size={14} /> New order
            </Link>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Pre-delivery" value={counts.PRE_DELIVERY} icon={ClipboardCheck} tone="accent" sub="Awaiting dispatch" />
        <Stat label="In-transit" value={counts.IN_TRANSIT} icon={Bike} tone="warn" sub="Live on the road" />
        <Stat label="Delay risk" value={atRisk} icon={Clock} tone={atRisk ? "danger" : "success"} sub="Active orders ≥ 50% risk" />
        <Stat label="Exceptions" value={exceptions} icon={TriangleAlert} tone={exceptions ? "warn" : "success"} sub="Logged interventions" />
      </div>

      <div className="mb-4 grid gap-2 md:grid-cols-3">
        {STAGES.map((stage) => {
          const Icon = stage.icon;
          const total = counts[stage.id];
          const delayed = orders.filter((order) => order.status === stage.id && order.prediction.delay_risk).length;
          return (
            <button
              key={stage.id}
              type="button"
              onClick={() => setTab(stage.id)}
              className={cx(
                "surface-card flex items-center gap-3 p-3.5 text-left transition hover:border-muted",
                tab === stage.id && "border-brand",
              )}
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-elevated text-brand">
                <Icon size={17} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-ink">
                  {stage.label} <span className="tabular text-muted">· {total}</span>
                </p>
                <p className="truncate text-[10px] text-muted">{stage.helper}</p>
              </div>
              {delayed > 0 ? <Badge tone="danger">{delayed} risk</Badge> : <Badge tone="success">clear</Badge>}
            </button>
          );
        })}
      </div>

      <div className="surface-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex gap-1 overflow-x-auto">
            {[
              { id: "ALL", label: "All" },
              { id: "PRE_DELIVERY", label: "Pre-Delivery" },
              { id: "IN_TRANSIT", label: "In-Transit" },
              { id: "COMPLETED", label: "Post-Delivery" },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={cx(
                  "shrink-0 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition",
                  tab === item.id ? "bg-brand-bg text-brand-ink" : "text-muted hover:bg-elevated hover:text-ink",
                )}
              >
                {item.label}
                <span className="ml-1.5 opacity-60">{counts[item.id]}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <select
              value={zoneFilter}
              onChange={(event) => setZoneFilter(event.target.value)}
              className="field sm:w-48"
              aria-label="Filter by zone"
            >
              <option value="ALL">All Bengaluru zones</option>
              {(config?.zones ?? []).map((zone) => (
                <option key={zone.id} value={zone.id}>
                  {zone.name}
                </option>
              ))}
            </select>
            <label className="relative sm:w-64">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Order, courier, customer…"
                className="field pl-8"
                aria-label="Search dispatch board"
              />
            </label>
          </div>
        </div>

        {loading ? (
          <div className="space-y-2 p-3">
            {[0, 1, 2, 3, 4].map((key) => (
              <Skeleton key={key} className="h-14 w-full" />
            ))}
          </div>
        ) : error ? (
          <EmptyState
            icon={Layers}
            title="Dispatch board unavailable"
            description={error}
            action={
              <button type="button" onClick={() => load(true)} className="btn btn-secondary btn-sm">
                Retry
              </button>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Layers}
            title="No orders match these filters"
            description="Clear the search or choose another zone / stage."
            action={
              <button type="button" onClick={() => { setTab("ALL"); setZoneFilter("ALL"); setSearch(""); }} className="btn btn-secondary btn-sm">
                Reset filters
              </button>
            }
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[940px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-line bg-elevated text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                    <th className="px-3 py-2.5">Order</th>
                    <th className="px-3 py-2.5">Stage</th>
                    <th className="px-3 py-2.5">Zone / courier</th>
                    <th className="px-3 py-2.5">ETA vs SLA</th>
                    <th className="px-3 py-2.5">Risk</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filtered.map((order) => {
                    const eta = order.status === "COMPLETED" ? order.actual_minutes : order.prediction.eta_minutes;
                    const etaPct = Math.min(100, (eta / Math.max(order.prediction.sla_minutes, 1)) * 100);
                    return (
                      <tr key={order.id} className="text-[11.5px] transition hover:bg-elevated">
                        <td className="px-3 py-2.5">
                          <Link to={`/track/${order.id}`} className="flex items-center gap-2.5">
                            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-elevated text-base">
                              {order.items[0]?.emoji || "📦"}
                            </span>
                            <span>
                              <span className="block font-semibold text-ink">{order.code}</span>
                              <span className="block text-[10px] text-muted">
                                {order.customer.name} · {order.item_count} items · {inr(order.subtotal)}
                              </span>
                            </span>
                          </Link>
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusBadge status={order.status} />
                          <p className="mt-1 text-[10px] text-muted">{timeAgo(order.timeline.created_at)}</p>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="flex items-center gap-1 text-ink">
                            <MapPin size={11} className="text-brand" /> {order.zone.name}
                          </p>
                          <p className="mt-0.5 text-[10px] text-muted">
                            {order.courier.name} · {order.courier.vehicle_type}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="tabular text-[12px] font-semibold text-ink">{minutes(eta, 1)}</span>
                            <span className="text-[10px] text-muted">/ {order.prediction.sla_minutes}m</span>
                          </div>
                          <div className="mt-1 h-1 w-24 overflow-hidden rounded-full bg-line">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.max(4, etaPct)}%`,
                                background: eta > order.prediction.sla_minutes ? "var(--danger)" : "var(--brand)",
                              }}
                            />
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <RiskBadge level={order.prediction.risk_level} />
                          <p className="tabular mt-1 text-[10px] text-muted">
                            {Math.round(order.prediction.risk_probability * 100)}% delay probability
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center justify-end gap-1.5">
                            {order.status === "PRE_DELIVERY" ? (
                              <button
                                type="button"
                                onClick={() => dispatchOrder(order)}
                                disabled={busyId === order.id}
                                className="btn btn-primary btn-sm"
                              >
                                {busyId === order.id ? <Spinner size={12} /> : <Bike size={12} />} Dispatch
                              </button>
                            ) : null}
                            {order.status === "IN_TRANSIT" ? (
                              <button type="button" onClick={() => setVerifierOrder(order)} className="btn btn-primary btn-sm">
                                <ScanLine size={12} /> Verify QR
                              </button>
                            ) : null}
                            {order.status === "COMPLETED" ? (
                              <Link to={`/track/${order.id}`} className="btn btn-secondary btn-sm">
                                <PackageCheck size={12} /> Receipt
                              </Link>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => openException(order)}
                              className="icon-btn h-7 w-7"
                              title="Log exception"
                              aria-label={`Log exception for ${order.code}`}
                            >
                              <TriangleAlert size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-line md:hidden">
              {filtered.map((order) => (
                <li key={order.id} className="space-y-2.5 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-elevated text-base">
                        {order.items[0]?.emoji || "📦"}
                      </span>
                      <div>
                        <p className="text-[12px] font-semibold text-ink">{order.code}</p>
                        <p className="text-[10px] text-muted">
                          {order.zone.name} · {inr(order.subtotal)} · {timeAgo(order.timeline.created_at)}
                        </p>
                      </div>
                    </div>
                    <StatusBadge status={order.status} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-muted">
                    <span>{order.customer.name}</span>
                    <span>·</span>
                    <span>{order.courier.name}</span>
                    <span>·</span>
                    <span className="tabular">{minutes(order.status === "COMPLETED" ? order.actual_minutes : order.prediction.eta_minutes, 1)}</span>
                    <RiskBadge level={order.prediction.risk_level} />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {order.status === "PRE_DELIVERY" ? (
                      <button type="button" onClick={() => dispatchOrder(order)} disabled={busyId === order.id} className="btn btn-primary btn-sm">
                        {busyId === order.id ? <Spinner size={12} /> : <Bike size={12} />} Dispatch
                      </button>
                    ) : null}
                    {order.status === "IN_TRANSIT" ? (
                      <button type="button" onClick={() => setVerifierOrder(order)} className="btn btn-primary btn-sm">
                        <ScanLine size={12} /> Verify QR
                      </button>
                    ) : null}
                    {order.status === "COMPLETED" ? (
                      <Link to={`/track/${order.id}`} className="btn btn-secondary btn-sm">
                        Receipt
                      </Link>
                    ) : null}
                    <button type="button" onClick={() => openException(order)} className="btn btn-secondary btn-sm">
                      <TriangleAlert size={12} /> Exception
                    </button>
                    <span className="tabular ml-auto text-[10px] text-muted">
                      {Math.round(order.prediction.risk_probability * 100)}% risk
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <QRVerifier
        order={verifierOrder}
        open={Boolean(verifierOrder)}
        onClose={() => setVerifierOrder(null)}
        onVerified={(updated) => {
          setOrders((current) =>
            current.map((item) => (item.id === updated.id ? { ...updated, exceptions: item.exceptions } : item)),
          );
          setVerifierOrder(null);
          load(true);
        }}
      />

      <Modal
        open={Boolean(exceptionOrder)}
        onClose={() => setExceptionOrder(null)}
        title="Log an operational exception"
        subtitle={exceptionOrder ? `${exceptionOrder.code} · ${exceptionOrder.zone.name} · ${exceptionOrder.courier.name}` : ""}
        width="max-w-lg"
        footer={
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-muted">Exceptions feed the operator audit trail.</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setExceptionOrder(null)} className="btn btn-secondary">
                Cancel
              </button>
              <button type="button" onClick={submitException} disabled={savingException} className="btn btn-primary">
                {savingException ? <Spinner size={14} /> : <TriangleAlert size={14} />} Save exception
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-3">
          <Field label="Reason">
            <select
              value={exceptionForm.reason}
              onChange={(event) => setExceptionForm({ ...exceptionForm, reason: event.target.value })}
              className="field"
            >
              {(config?.exception_reasons ?? []).map((reason) => (
                <option key={reason} value={reason}>
                  {reason}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Operator note" hint="Visible on the customer timeline and the audit trail.">
            <textarea
              rows={3}
              value={exceptionForm.note}
              onChange={(event) => setExceptionForm({ ...exceptionForm, note: event.target.value })}
              placeholder="Security desk delay, customer asked for a call before handoff…"
              className="field resize-none"
            />
          </Field>
          {exceptionOrder ? (
            <div className="rounded-xl border border-line bg-elevated px-3 py-2.5 text-[11px] text-muted">
              <p className="font-semibold text-ink">{exceptionOrder.customer.name}</p>
              <p className="mt-0.5">
                {exceptionOrder.customer.address} · {exceptionOrder.customer.phone}
              </p>
              <p className="tabular mt-0.5">
                Placed {dateTime(exceptionOrder.timeline.created_at)} · ETA {number(exceptionOrder.prediction.eta_minutes, 1)} min
              </p>
            </div>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
