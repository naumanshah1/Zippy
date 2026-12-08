import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { ArrowRight, CheckCircle2, ClipboardList, Package, RefreshCw, Star, Truck, Wallet, XCircle } from "lucide-react";
import { api } from "../../lib/api";
import { useApp } from "../../lib/app-context";
import { MerchantPageHeader, MerchantSkeleton, StoreStatusBadge } from "../../components/MerchantLayout";
import { StatusBadge } from "../../components/ui";
import { cx, dateTime, inr, timeAgo } from "../../lib/format";

export default function MerchantDashboard() {
  const { notify } = useApp();
  const { store } = useOutletContext();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await api.merchantDashboard());
    } catch (error) {
      notify(error.message, "error");
    }
  }, [notify]);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 45000);
    return () => window.clearInterval(timer);
  }, [load]);

  const act = async (code, action) => {
    setBusy(code);
    try {
      if (action === "accept") await api.merchantAccept(code);
      if (action === "preparing") await api.merchantPreparing(code);
      if (action === "packed") await api.merchantPacked(code);
      notify("Order updated.");
      await load();
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  };

  if (!data) return <MerchantSkeleton />;

  const { counts, revenue, recent_orders: orders } = data;
  const pending = orders.filter((row) => row.status === "PRE_DELIVERY");
  const cards = [
    { label: "Today’s orders", value: counts.today_orders, sub: `${counts.completed_today} delivered`, icon: ClipboardList },
    { label: "Needs action", value: counts.pending, sub: "Awaiting acceptance", icon: Package, tone: "text-accent" },
    { label: "Packing now", value: counts.preparing + counts.packed, sub: `${counts.packed} packed`, icon: Truck },
    { label: "Low stock", value: counts.low_stock + counts.out_of_stock, sub: `${counts.out_of_stock} sold out`, icon: Package, tone: "text-warn" },
  ];

  return (
    <div className="space-y-5">
      <MerchantPageHeader
        title={`Good to see you, ${store.name}`}
        description="Live orders, stock warnings and today's numbers — everything your shop needs at a glance."
        actions={
          <button type="button" onClick={load} className="btn btn-secondary btn-sm">
            <RefreshCw size={13} /> Refresh
          </button>
        }
      />

      {store.status !== "APPROVED" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[11.5px]">
          <span className="flex items-center gap-2 text-muted">
            Store status <StoreStatusBadge status={store.status} />
          </span>
          <Link to="/merchant/store" className="font-semibold text-brand">
            Complete store details <ArrowRight size={12} className="inline" />
          </Link>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="rounded-xl border border-line bg-surface p-3.5">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">{card.label}</p>
                <Icon size={14} className="text-muted" />
              </div>
              <p className={cx("tabular mt-1.5 font-display text-[24px] font-extrabold", card.tone || "text-ink")}>{card.value}</p>
              <p className="mt-0.5 text-[10.5px] text-muted">{card.sub}</p>
            </div>
          );
        })}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-line bg-surface p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Revenue today</p>
          <p className="tabular mt-1 font-display text-[20px] font-extrabold text-ink">{inr(revenue.today)}</p>
          <p className="mt-0.5 text-[10.5px] text-muted">Completed orders, after discounts</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Revenue this month</p>
          <p className="tabular mt-1 font-display text-[20px] font-extrabold text-ink">{inr(revenue.month)}</p>
          <p className="mt-0.5 text-[10.5px] text-muted">Before Zippy commission</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Store rating</p>
          <p className="mt-1 flex items-center gap-1.5 font-display text-[20px] font-extrabold text-ink">
            <Star size={16} className="fill-warn text-warn" /> {store.rating || "New"}
          </p>
          <p className="mt-0.5 text-[10.5px] text-muted">{store.review_count} customer reviews</p>
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="font-display text-[15px] font-bold text-ink">Needs your attention</h2>
          <Link to="/merchant/orders" className="text-[11.5px] font-semibold text-brand">
            All orders
          </Link>
        </div>
        {pending.length === 0 ? (
          <p className="flex items-center gap-2 px-4 py-8 text-[12px] text-muted">
            <CheckCircle2 size={15} className="text-success" /> No new orders waiting. You’re all caught up.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {pending.map((order) => (
              <li key={order.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[12.5px] font-semibold text-ink">
                    {order.code} · {order.item_count} items · {inr(order.pricing.total)}
                  </p>
                  <p className="truncate text-[11px] text-muted">
                    {order.customer.name} · {order.customer.address}
                  </p>
                  <p className="text-[10px] text-muted">Placed {timeAgo(order.created_at)}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => act(order.code, "accept")}
                    className="btn btn-primary btn-sm"
                    disabled={busy === order.code}
                  >
                    Accept
                  </button>
                  <Link to="/merchant/orders" className="btn btn-secondary btn-sm">
                    Review
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="border-b border-line px-4 py-3">
          <h2 className="font-display text-[15px] font-bold text-ink">Recent orders</h2>
        </div>
        {orders.length === 0 ? (
          <p className="px-4 py-8 text-[12px] text-muted">No orders yet. Once your store is live, orders appear here instantly.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-left text-[11.5px]">
              <thead className="bg-elevated text-[10px] uppercase tracking-[0.08em] text-muted">
                <tr>
                  <th className="px-4 py-2 font-semibold">Order</th>
                  <th className="px-2 py-2 font-semibold">Customer</th>
                  <th className="px-2 py-2 font-semibold">Status</th>
                  <th className="px-2 py-2 font-semibold">Placed</th>
                  <th className="px-4 py-2 text-right font-semibold">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td className="px-4 py-2.5 font-semibold text-ink">{order.code}</td>
                    <td className="px-2 py-2.5 text-muted">{order.customer.name}</td>
                    <td className="px-2 py-2.5">
                      <StatusBadge status={order.status} />
                    </td>
                    <td className="px-2 py-2.5 text-muted">{dateTime(order.created_at)}</td>
                    <td className="tabular px-4 py-2.5 text-right font-semibold text-ink">{inr(order.pricing.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { to: "/merchant/products", label: "Manage products", copy: "Prices, stock and photos.", icon: Package },
          { to: "/merchant/offers", label: "Create an offer", copy: "Bring customers back this week.", icon: Wallet },
          { to: "/merchant/reviews", label: "Reply to reviews", copy: "Build trust with a short reply.", icon: Star },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <Link key={item.to} to={item.to} className="group rounded-xl border border-line bg-surface p-3.5 transition hover:border-brand/40">
              <Icon size={16} className="text-brand" />
              <p className="mt-2 text-[12.5px] font-semibold text-ink">{item.label}</p>
              <p className="text-[10.5px] text-muted">{item.copy}</p>
              <span className="mt-1 inline-flex items-center gap-1 text-[10.5px] font-semibold text-brand">
                Open <ArrowRight size={11} />
              </span>
            </Link>
          );
        })}
      </div>

      {counts.pending ? (
        <p className="flex items-center gap-1.5 text-[10.5px] text-warn">
          <XCircle size={12} /> {counts.pending} order{counts.pending > 1 ? "s" : ""} will auto-expire if not accepted soon.
        </p>
      ) : null}
    </div>
  );
}
