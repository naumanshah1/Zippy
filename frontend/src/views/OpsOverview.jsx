import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  BarChart3,
  Bike,
  CheckCircle2,
  Clock,
  IndianRupee,
  MapPin,
  RefreshCw,
  TriangleAlert,
  Truck,
} from "lucide-react";
import { Badge, EmptyState, PageHeader, Skeleton, Spinner, Stat, StatusBadge } from "../components/ui";
import { api } from "../lib/api";
import { useOrderStream } from "../lib/realtime";
import { cx, dateTime, inr, minutes, number, timeAgo } from "../lib/format";

export default function OpsOverview() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      try {
        const payload = await api.analytics();
        setData(payload);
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

  useOrderStream((event) => {
    if (event.type !== "pong") load(true);
  }, { pollMs: 20000 });

  const maxDaily = useMemo(
    () => Math.max(1, ...(data?.daily || []).map((row) => row.orders)),
    [data],
  );

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((key) => (
            <Skeleton key={key} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <EmptyState
        icon={TriangleAlert}
        title="Could not load the operations overview"
        description={error || "The analytics endpoint is unavailable."}
        action={
          <button type="button" onClick={() => load()} className="btn btn-secondary btn-sm">
            Retry
          </button>
        }
      />
    );
  }

  const totals = data.totals;
  const monitoring = data.monitoring;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Operations command center"
        title="The network at a glance."
        description="Every figure is computed from persisted orders, deliveries and verified payments — no placeholder metrics."
        actions={
          <>
            <button type="button" onClick={() => load(true)} className="btn btn-secondary" disabled={refreshing}>
              {refreshing ? <Spinner size={14} /> : <RefreshCw size={14} />} Refresh
            </button>
            <Link to="/dispatch" className="btn btn-primary">
              <Truck size={14} /> Open dispatch board
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total orders" value={totals.orders} icon={BarChart3} sub={`${totals.last_24h} in the last 24h`} />
        <Stat label="Active deliveries" value={totals.active} icon={Truck} tone="accent" sub={`${totals.delayed} flagged at risk`} />
        <Stat
          label="On-time rate"
          value={totals.on_time_rate != null ? `${Math.round(totals.on_time_rate * 100)}%` : "—"}
          icon={CheckCircle2}
          tone="success"
          sub={`${totals.completed} completed`}
        />
        <Stat
          label="Avg delivery"
          value={totals.avg_delivery_minutes != null ? minutes(totals.avg_delivery_minutes, 1) : "—"}
          icon={Clock}
          sub={totals.avg_eta_error != null ? `ETA error ${number(totals.avg_eta_error, 1)} min` : "No completed orders yet"}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Collected revenue"
          value={inr(totals.revenue.collected)}
          icon={IndianRupee}
          tone="brand"
          sub={`${inr(totals.revenue.online)} online · ${inr(totals.revenue.cash_on_delivery)} COD`}
        />
        <Stat label="Active couriers" value={totals.active_couriers} icon={Bike} sub="Available fleet" />
        <Stat
          label="ETA bias"
          value={totals.bias_minutes != null ? `${totals.bias_minutes > 0 ? "+" : ""}${number(totals.bias_minutes, 1)} min` : "—"}
          icon={Activity}
          sub="Actual minus predicted"
        />
        <Stat label="Open exceptions" value={totals.exceptions} icon={TriangleAlert} tone={totals.exceptions ? "warn" : "success"} sub="All logged exceptions" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.35fr_0.65fr]">
        <section className="surface-card p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[15px] font-semibold text-ink">Delivery volume</h2>
            <Badge tone="accent">last 7 days</Badge>
          </div>
          <div className="mt-5 flex h-40 items-end gap-2">
            {(data.daily || []).map((row) => (
              <div key={row.date} className="flex flex-1 flex-col items-center gap-1.5">
                <div className="flex w-full flex-1 items-end justify-center gap-1">
                  <div
                    className="w-full rounded-t-md bg-brand/70"
                    style={{ height: `${Math.max(4, (row.orders / maxDaily) * 100)}%` }}
                    title={`${row.orders} orders`}
                  />
                  <div
                    className="w-full rounded-t-md bg-accent/60"
                    style={{ height: `${Math.max(2, (row.completed / maxDaily) * 100)}%` }}
                    title={`${row.completed} completed`}
                  />
                </div>
                <span className="text-[9.5px] text-muted">{row.date.slice(5)}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-4 text-[10.5px] text-muted">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm bg-brand/70" /> Created
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm bg-accent/60" /> Completed
            </span>
          </div>
        </section>

        <section className="surface-card p-4">
          <h2 className="font-display text-[15px] font-semibold text-ink">Stage breakdown</h2>
          <ul className="mt-3 space-y-2.5">
            {Object.entries(data.by_status || {}).map(([status, count]) => (
              <li key={status} className="flex items-center justify-between gap-2">
                <StatusBadge status={status} />
                <span className="tabular text-[13px] font-semibold text-ink">{count}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 border-t border-line pt-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Model serving</p>
            <p className="mt-1 text-[12.5px] font-semibold text-ink">
              {data.model?.algorithm || "—"} <span className="text-muted">· {data.model?.version || "unversioned"}</span>
            </p>
            <p className="mt-1 text-[10.5px] leading-snug text-muted">
              p95 prediction latency {monitoring?.latency_ms?.p95 != null ? `${monitoring.latency_ms.p95} ms` : "—"} ·{" "}
              {monitoring?.predictions ?? 0} predictions in the last 7 days
            </p>
            <Link to="/analytics" className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-brand">
              Model lab <ArrowRight size={12} />
            </Link>
          </div>
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <section className="surface-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="font-display text-[15px] font-semibold text-ink">Zone performance</h2>
            <span className="text-[10.5px] text-muted">orders · on-time</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead className="bg-elevated text-[10px] uppercase tracking-[0.08em] text-muted">
                <tr>
                  <th className="px-4 py-2 font-semibold">Zone</th>
                  <th className="px-2 py-2 font-semibold">Orders</th>
                  <th className="px-2 py-2 font-semibold">Avg ETA</th>
                  <th className="px-2 py-2 font-semibold">Avg actual</th>
                  <th className="px-4 py-2 text-right font-semibold">On-time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(data.by_zone || []).map((row) => (
                  <tr key={row.zone_id}>
                    <td className="px-4 py-2.5 font-medium text-ink">{row.zone}</td>
                    <td className="tabular px-2 py-2.5 text-muted">{row.orders}</td>
                    <td className="tabular px-2 py-2.5 text-muted">{minutes(row.avg_eta, 0)}</td>
                    <td className="tabular px-2 py-2.5 text-muted">{row.avg_actual != null ? minutes(row.avg_actual, 0) : "—"}</td>
                    <td className="tabular px-4 py-2.5 text-right font-semibold text-ink">
                      {row.on_time_rate != null ? `${Math.round(row.on_time_rate * 100)}%` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="surface-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="font-display text-[15px] font-semibold text-ink">Live deliveries</h2>
            <span className="chip">
              <span className="live-dot" /> streaming
            </span>
          </div>
          {(data.live || []).length === 0 ? (
            <p className="px-4 py-8 text-center text-[12px] text-muted">No active deliveries right now.</p>
          ) : (
            <ul className="max-h-80 divide-y divide-line overflow-y-auto">
              {data.live.map((row) => (
                <li key={row.order_id} className="px-4 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <Link to={`/track/${row.code}`} className="text-[12px] font-semibold text-ink hover:text-brand">
                      {row.code}
                    </Link>
                    <StatusBadge status={row.status} />
                  </div>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-muted">
                    <span className="flex items-center gap-1">
                      <MapPin size={10} /> {row.zone}
                    </span>
                    <span>· {row.courier || "unassigned"}</span>
                    <span>· ETA {minutes(row.eta_minutes, 0)}</span>
                    {row.position ? (
                      <span className={cx("chip", row.position.simulated ? "chip-warn" : "chip-success")}>
                        {row.position.simulated ? "simulated ping" : "live GPS"} · {timeAgo(row.position.recorded_at)}
                      </span>
                    ) : (
                      <span className="chip">no telemetry</span>
                    )}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-line px-4 py-2 text-[9.5px] leading-snug text-muted">
            Positions come from authenticated telemetry. Demo readings are explicitly marked simulated.
          </div>
        </section>
      </div>

      <section className="surface-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="font-display text-[15px] font-semibold text-ink">Recent orders</h2>
          <Link to="/dispatch" className="text-[11px] font-semibold text-brand">
            Full board
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-[11.5px]">
            <thead className="bg-elevated text-[10px] uppercase tracking-[0.08em] text-muted">
              <tr>
                <th className="px-4 py-2 font-semibold">Order</th>
                <th className="px-2 py-2 font-semibold">Zone</th>
                <th className="px-2 py-2 font-semibold">Courier</th>
                <th className="px-2 py-2 font-semibold">Status</th>
                <th className="px-2 py-2 font-semibold">ETA</th>
                <th className="px-4 py-2 text-right font-semibold">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(data.recent || []).map((order) => (
                <tr key={order.id} className="transition hover:bg-elevated">
                  <td className="px-4 py-2.5">
                    <Link to={`/track/${order.code}`} className="font-semibold text-ink hover:text-brand">
                      {order.code}
                    </Link>
                    <p className="text-[10px] text-muted">{order.customer.name}</p>
                  </td>
                  <td className="px-2 py-2.5 text-muted">{order.zone.name}</td>
                  <td className="px-2 py-2.5 text-muted">{order.courier.name || "—"}</td>
                  <td className="px-2 py-2.5">
                    <StatusBadge status={order.status} />
                  </td>
                  <td className="tabular px-2 py-2.5 text-muted">
                    {order.status === "COMPLETED" && order.actual_minutes != null
                      ? minutes(order.actual_minutes, 0)
                      : minutes(order.prediction.eta_minutes, 0)}
                  </td>
                  <td className="px-4 py-2.5 text-right text-[10.5px] text-muted">{dateTime(order.timeline.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
