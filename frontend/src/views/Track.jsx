import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Clock, MapPin, Package, QrCode, Radar, RefreshCw, Search, Truck } from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { Badge, EmptyState, PageHeader, RiskBadge, Skeleton, Spinner, Stat, StatusBadge } from "../components/ui";
import { cx, dateTime, inr, minutes, number, timeAgo } from "../lib/format";

const TABS = [
  { id: "ALL", label: "All orders" },
  { id: "PRE_DELIVERY", label: "Pre-Delivery" },
  { id: "IN_TRANSIT", label: "In-Transit" },
  { id: "COMPLETED", label: "Post-Delivery" },
];

export default function Track() {
  const { notify } = useApp();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("ALL");
  const [search, setSearch] = useState("");

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      try {
        const data = await api.listOrders({ limit: 120 });
        setOrders(data.orders);
        setError(null);
      } catch (err) {
        setError(err.message);
        if (silent) notify(err.message, "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    load();
    const interval = window.setInterval(() => load(true), 20000);
    return () => window.clearInterval(interval);
  }, [load]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return orders.filter((order) => {
      const matchesTab = tab === "ALL" || order.status === tab;
      const matchesSearch =
        !needle ||
        order.code.toLowerCase().includes(needle) ||
        order.customer.name.toLowerCase().includes(needle) ||
        order.zone.name.toLowerCase().includes(needle) ||
        order.courier.name.toLowerCase().includes(needle);
      return matchesTab && matchesSearch;
    });
  }, [orders, tab, search]);

  const active = orders.filter((order) => order.status !== "COMPLETED");
  const atRisk = active.filter((order) => order.prediction.delay_risk);
  const completed = orders.filter((order) => order.status === "COMPLETED");

  return (
    <div>
      <PageHeader
        eyebrow="Customer tracking"
        title="Every parcel, one live timeline."
        description="Follow an order through pre-delivery validation, in-transit movement and QR-verified handoff. The delivery QR pass replaces the numeric doorstep OTP."
        actions={
          <button type="button" onClick={() => load(true)} className="btn btn-secondary" disabled={refreshing}>
            {refreshing ? <Spinner size={14} /> : <RefreshCw size={14} />} Refresh
          </button>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Active orders" value={active.length} icon={Truck} tone="accent" sub="Pre-delivery + in-transit" />
        <Stat label="At delay risk" value={atRisk.length} icon={Clock} tone={atRisk.length ? "danger" : "success"} sub="ML risk score ≥ 50%" />
        <Stat label="Completed" value={completed.length} icon={QrCode} tone="success" sub="QR verified handoffs" />
        <Stat
          label="Network value"
          value={inr(orders.reduce((sum, order) => sum + order.subtotal, 0))}
          icon={Package}
          sub="Catalog subtotal in flight"
        />
      </div>

      <div className="surface-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-1 overflow-x-auto">
            {TABS.map((item) => {
              const count =
                item.id === "ALL" ? orders.length : orders.filter((order) => order.status === item.id).length;
              return (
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
                  <span className="ml-1.5 opacity-60">{count}</span>
                </button>
              );
            })}
          </div>
          <label className="relative w-full sm:w-72">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search order, customer, courier…"
              className="field pl-8"
              aria-label="Search orders"
            />
          </label>
        </div>

        {loading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((key) => (
              <Skeleton key={key} className="h-20 w-full" />
            ))}
          </div>
        ) : error ? (
          <EmptyState
            icon={Radar}
            title="Could not load orders"
            description={error}
            action={
              <button type="button" onClick={() => load(true)} className="btn btn-secondary btn-sm">
                Try again
              </button>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Package}
            title="No orders in this lane"
            description="Place a new order from the storefront or switch the status filter."
            action={
              <Link to="/" className="btn btn-primary btn-sm">
                Order now <ArrowRight size={13} />
              </Link>
            }
          />
        ) : (
          <ul className="divide-y divide-line">
            {filtered.map((order) => (
              <li key={order.id}>
                <Link
                  to={`/track/${order.id}`}
                  className="group flex flex-col gap-3 px-4 py-3.5 transition hover:bg-elevated sm:grid sm:grid-cols-[1.1fr_1fr_0.9fr_auto] sm:items-center"
                >
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-elevated text-base">
                      {order.items[0]?.emoji || "📦"}
                    </span>
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-[12.5px] font-semibold text-ink">
                        {order.code}
                        <StatusBadge status={order.status} />
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-muted">
                        {order.item_count} item{order.item_count === 1 ? "" : "s"} · {inr(order.subtotal)} ·{" "}
                        {timeAgo(order.timeline.created_at)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 text-[11px] text-muted sm:block">
                    <p className="flex items-center gap-1.5 truncate">
                      <MapPin size={12} className="shrink-0 text-brand" /> {order.zone.name}
                    </p>
                    <p className="mt-1 truncate text-[10.5px]">{order.customer.name} · {order.courier.name}</p>
                  </div>

                  <div className="flex items-center justify-between gap-2 sm:block">
                    <div className="flex items-center gap-2">
                      <p className="tabular text-[13px] font-semibold text-ink">
                        {order.status === "COMPLETED"
                          ? minutes(order.actual_minutes, 1)
                          : minutes(order.prediction.eta_minutes, 1)}
                      </p>
                      <RiskBadge level={order.prediction.risk_level} />
                    </div>
                    <p className="mt-0.5 text-[10.5px] text-muted">
                      {order.status === "COMPLETED" ? "actual delivery" : `predicted · ${number(order.prediction.distance_km, 1)} km`}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-3 sm:justify-end">
                    <span className="text-[10.5px] text-muted sm:hidden">{dateTime(order.timeline.created_at)}</span>
                    <span className="flex items-center gap-1 text-[11px] font-semibold text-brand">
                      Open <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
