import { useEffect, useState } from "react";
import { Banknote, Wallet } from "lucide-react";
import { api } from "../../lib/api";
import { useApp } from "../../lib/app-context";
import { MerchantPageHeader, MerchantSkeleton } from "../../components/MerchantLayout";
import { EmptyState } from "../../components/ui";
import { dateTime, inr } from "../../lib/format";

export default function MerchantEarnings() {
  const { notify } = useApp();
  const [data, setData] = useState(null);

  useEffect(() => {
    api
      .merchantEarnings()
      .then(setData)
      .catch((error) => {
        notify(error.message, "error");
        setData({ orders: [], settlements: [] });
      });
  }, [notify]);

  if (!data) return <MerchantSkeleton />;

  return (
    <div className="space-y-4">
      <MerchantPageHeader
        title="Earnings & settlements"
        description="What customers paid, what Zippy keeps and what lands in your account."
      />

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {[
          ["Gross sales", inr(data.gross_sales)],
          [`Commission (${Math.round((data.commission_rate || 0) * 100)}%)`, inr(data.commission)],
          ["Net earnings", inr(data.net_earnings)],
          ["Pending settlement", inr(data.pending_settlement)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-line bg-surface p-3.5">
            <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-muted">{label}</p>
            <p className="tabular mt-1 font-display text-[18px] font-extrabold text-ink">{value}</p>
          </div>
        ))}
      </div>

      <section className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <Wallet size={15} className="text-brand" />
          <h2 className="font-display text-[15px] font-bold text-ink">Settlements</h2>
        </div>
        {data.settlements.length === 0 ? (
          <EmptyState icon={Banknote} title="No settlements yet" description="Settlements appear after your first payout cycle." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-[11.5px]">
              <thead className="bg-elevated text-[10px] uppercase tracking-[0.08em] text-muted">
                <tr>
                  <th className="px-4 py-2 font-semibold">Period</th>
                  <th className="px-2 py-2 font-semibold">Gross</th>
                  <th className="px-2 py-2 font-semibold">Commission</th>
                  <th className="px-2 py-2 font-semibold">Status</th>
                  <th className="px-4 py-2 text-right font-semibold">Net paid</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.settlements.map((row) => (
                  <tr key={row.id}>
                    <td className="px-4 py-2.5 text-muted">
                      {dateTime(row.period_start)} – {dateTime(row.period_end)}
                    </td>
                    <td className="tabular px-2 py-2.5 text-ink">{inr(row.gross)}</td>
                    <td className="tabular px-2 py-2.5 text-muted">{inr(row.commission)}</td>
                    <td className="px-2 py-2.5">
                      <span className={row.status === "paid" ? "chip chip-success" : "chip chip-warn"}>{row.status}</span>
                    </td>
                    <td className="tabular px-4 py-2.5 text-right font-semibold text-ink">{inr(row.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="border-b border-line px-4 py-3">
          <h2 className="font-display text-[15px] font-bold text-ink">Delivered orders</h2>
          <p className="mt-0.5 text-[10.5px] text-muted">{data.note}</p>
        </div>
        {data.orders.length === 0 ? (
          <EmptyState icon={Banknote} title="No delivered orders yet" description="Completed orders and their commission show up here." />
        ) : (
          <ul className="divide-y divide-line">
            {data.orders.map((row) => (
              <li key={row.order_id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[11.5px]">
                <div>
                  <p className="font-semibold text-ink">{row.code}</p>
                  <p className="text-[10px] text-muted">{dateTime(row.completed_at)} · {row.payment_status}</p>
                </div>
                <div className="flex items-center gap-4 text-right">
                  <span className="text-muted">Gross {inr(row.gross)}</span>
                  <span className="text-muted">Fee {inr(row.commission)}</span>
                  <span className="tabular font-semibold text-ink">{inr(row.net)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
