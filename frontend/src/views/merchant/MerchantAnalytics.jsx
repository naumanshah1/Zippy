import { useEffect, useMemo, useState } from "react";
import { Package } from "lucide-react";
import { api } from "../../lib/api";
import { useApp } from "../../lib/app-context";
import { MerchantPageHeader, MerchantSkeleton } from "../../components/MerchantLayout";
import { EmptyState } from "../../components/ui";
import { cx, inr, number, statusMeta } from "../../lib/format";

const RANGES = [7, 30, 90];

export default function MerchantAnalytics() {
  const { notify } = useApp();
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);

  useEffect(() => {
    setData(null);
    api
      .merchantAnalytics(days)
      .then(setData)
      .catch((error) => {
        notify(error.message, "error");
        setData({ daily: [], top_products: [], status_breakdown: {} });
      });
  }, [days, notify]);

  const peak = useMemo(() => Math.max(1, ...(data?.daily || []).map((row) => row.revenue)), [data]);

  if (!data) return <MerchantSkeleton />;

  return (
    <div className="space-y-4">
      <MerchantPageHeader
        title="Analytics"
        description="Orders, revenue and your best sellers for the selected window."
        actions={
          <div className="flex gap-1">
            {RANGES.map((range) => (
              <button
                key={range}
                type="button"
                onClick={() => setDays(range)}
                className={cx("nav-pill", days === range && "nav-pill-active")}
              >
                {range} days
              </button>
            ))}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {[
          ["Orders", number(data.orders)],
          ["Delivered", number(data.completed)],
          ["Revenue", inr(data.revenue)],
          ["Avg order value", inr(data.average_order_value)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-line bg-surface p-3.5">
            <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-muted">{label}</p>
            <p className="tabular mt-1 font-display text-[18px] font-extrabold text-ink">{value}</p>
          </div>
        ))}
      </div>

      <section className="rounded-2xl border border-line bg-surface p-4">
        <h2 className="font-display text-[15px] font-bold text-ink">Daily revenue</h2>
        {data.daily.length === 0 ? (
          <p className="mt-3 text-[11.5px] text-muted">No orders in this window yet.</p>
        ) : (
          <div className="mt-4 flex h-40 items-end gap-[3px]">
            {data.daily.map((row) => (
              <div key={row.date} className="group relative flex flex-1 flex-col items-center justify-end">
                <div
                  className="w-full rounded-t bg-brand/80 transition group-hover:bg-brand"
                  style={{ height: `${Math.max(3, (row.revenue / peak) * 100)}%` }}
                  title={`${row.date}: ${inr(row.revenue)} · ${row.orders} orders`}
                />
              </div>
            ))}
          </div>
        )}
        <div className="mt-2 flex justify-between text-[9.5px] text-muted">
          <span>{data.daily[0]?.date || ""}</span>
          <span>{data.daily.at(-1)?.date || ""}</span>
        </div>
      </section>

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="rounded-2xl border border-line bg-surface p-4">
          <h2 className="font-display text-[15px] font-bold text-ink">Top products</h2>
          {data.top_products.length === 0 ? (
            <EmptyState icon={Package} title="No sales yet" description="Sold products rank here." />
          ) : (
            <ul className="mt-2 space-y-2">
              {data.top_products.map((row, index) => (
                <li key={row.product_id} className="flex items-center gap-2 text-[11.5px]">
                  <span className="flex h-5 w-5 items-center justify-center rounded bg-elevated text-[9.5px] font-bold text-muted">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-ink">{row.name}</span>
                  <span className="text-muted">{row.quantity} sold</span>
                  <span className="tabular font-semibold text-ink">{inr(row.revenue)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-line bg-surface p-4">
          <h2 className="font-display text-[15px] font-bold text-ink">Order status mix</h2>
          <ul className="mt-2 space-y-1.5">
            {Object.entries(data.status_breakdown).map(([status, count]) => (
              <li key={status} className="flex items-center justify-between gap-2 text-[11.5px]">
                <span className="text-muted">{statusMeta(status).label}</span>
                <span className="tabular font-semibold text-ink">{count}</span>
              </li>
            ))}
            {Object.keys(data.status_breakdown).length === 0 ? <li className="text-[11.5px] text-muted">No orders yet.</li> : null}
          </ul>
        </section>
      </div>
    </div>
  );
}
