import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, History, MapPin, Package, Radar, Search, ShieldCheck } from "lucide-react";
import { Badge, EmptyState, PageHeader, Skeleton, Spinner, StatusBadge } from "../components/ui";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { dateTime, inr, minutes, timeAgo } from "../lib/format";

export default function Track() {
  const { user } = useApp();
  const navigate = useNavigate();
  const [reference, setReference] = useState("");
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(Boolean(user));

  const lookup = useCallback(
    async (value, silent = false) => {
      const ref = (value || "").trim();
      if (!ref) return;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const data = await api.getOrder(ref);
        setOrder(data);
        setError(null);
        navigate(`/track/${data.code}`, { replace: true });
      } catch (err) {
        if (!silent) {
          setOrder(null);
          setError(err.message);
        }
      } finally {
        setLoading(false);
      }
    },
    [navigate],
  );

  useEffect(() => {
    if (!user) {
      setHistoryLoading(false);
      return;
    }
    api
      .myOrders({ limit: 6 })
      .then((data) => setHistory(data.orders))
      .catch(() => {})
      .finally(() => setHistoryLoading(false));
  }, [user]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Tracking"
        title="Where is my delivery?"
        description="Enter the order code from your confirmation (for example ZPY-261207-AB12). Tracking is read-only and never exposes your full phone number."
        actions={
          <Link to="/store" className="btn btn-secondary">
            <Package size={14} /> Order again
          </Link>
        }
      />

      <section className="surface-card p-4 sm:p-5">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            lookup(reference);
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <label className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder="Order code (ZPY-…)"
              className="field h-11 pl-9"
              aria-label="Order code"
            />
          </label>
          <button type="submit" disabled={loading || !reference.trim()} className="btn btn-primary h-11">
            {loading ? <Spinner size={14} /> : <Radar size={15} />} Track delivery
          </button>
        </form>
        {error ? (
          <p className="mt-3 rounded-lg border border-line bg-elevated px-3 py-2 text-[12px] text-danger">{error}</p>
        ) : null}
        <p className="mt-2 flex items-center gap-1.5 text-[10.5px] text-muted">
          <ShieldCheck size={12} className="text-success" /> Only the order reference is needed — no OTP, no account.
        </p>
      </section>

      {order ? (
        <section className="surface-card animate-rise overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <div>
              <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                {order.code} <StatusBadge status={order.status} />
              </p>
              <p className="mt-0.5 text-[11px] text-muted">
                {order.item_count} item{order.item_count === 1 ? "" : "s"} · {inr(order.pricing.total)} · placed{" "}
                {timeAgo(order.timeline.created_at)}
              </p>
            </div>
            <Link to={`/track/${order.code}`} className="btn btn-primary btn-sm">
              Open live timeline <ArrowRight size={13} />
            </Link>
          </div>
          <div className="grid gap-3 px-4 py-3 text-[12px] sm:grid-cols-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Destination</p>
              <p className="mt-1 flex items-center gap-1 text-ink">
                <MapPin size={12} className="text-brand" /> {order.zone.name}
              </p>
              <p className="mt-0.5 text-[11px] text-muted">{order.customer.address}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Courier</p>
              <p className="mt-1 text-ink">{order.courier.name || "Assigning…"}</p>
              <p className="mt-0.5 text-[11px] text-muted">{order.courier.vehicle_type}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                {order.status === "COMPLETED" ? "Delivered in" : "Predicted ETA"}
              </p>
              <p className="tabular mt-1 font-semibold text-ink">
                {order.status === "COMPLETED"
                  ? minutes(order.actual_minutes ?? 0, 1)
                  : minutes(order.prediction.eta_minutes, 1)}
              </p>
              <p className="mt-0.5 text-[11px] text-muted">
                {order.status === "COMPLETED" ? dateTime(order.timeline.completed_at) : `SLA ${order.prediction.sla_minutes} min`}
              </p>
            </div>
          </div>
        </section>
      ) : null}

      <section className="surface-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="flex items-center gap-2 font-display text-[15px] font-semibold text-ink">
            <History size={15} /> {user ? "Your recent orders" : "How tracking works"}
          </h2>
          {user ? <Badge tone="accent">{history.length}</Badge> : null}
        </div>
        {!user ? (
          <div className="px-4 py-6 text-[12.5px] leading-relaxed text-muted">
            <p>
              Tracking is available to anyone holding the order code. Sign in to keep every order, receipt and QR pass
              in one place.
            </p>
            <div className="mt-3 flex gap-2">
              <Link to="/login" className="btn btn-secondary btn-sm">
                Sign in
              </Link>
              <Link to="/register" className="btn btn-ghost btn-sm">
                Create an account
              </Link>
            </div>
          </div>
        ) : historyLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((key) => (
              <Skeleton key={key} className="h-14 w-full" />
            ))}
          </div>
        ) : history.length === 0 ? (
          <EmptyState
            icon={Package}
            title="No orders on this account yet"
            description="Orders placed while signed in appear here automatically."
            action={
              <Link to="/store" className="btn btn-primary btn-sm">
                Browse the store
              </Link>
            }
          />
        ) : (
          <ul className="divide-y divide-line">
            {history.map((row) => (
              <li key={row.id}>
                <Link
                  to={`/track/${row.code}`}
                  className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-elevated"
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-[12.5px] font-semibold text-ink">
                      {row.code} <StatusBadge status={row.status} />
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-muted">
                      {row.zone.name} · {dateTime(row.timeline.created_at)} · {inr(row.pricing.total)}
                    </p>
                  </div>
                  <ArrowRight size={14} className="shrink-0 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
