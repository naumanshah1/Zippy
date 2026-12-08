import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, Phone, RefreshCw } from "lucide-react";
import { api } from "../../lib/api";
import { useApp } from "../../lib/app-context";
import { MerchantPageHeader } from "../../components/MerchantLayout";
import { EmptyState, Modal, StatusBadge, Spinner } from "../../components/ui";
import { cx, dateTime, inr, statusMeta, timeAgo } from "../../lib/format";

const FILTERS = [
  { id: "PRE_DELIVERY", label: "New" },
  { id: "PREPARING", label: "Packing" },
  { id: "PACKED", label: "Ready" },
  { id: "IN_TRANSIT", label: "On the way" },
  { id: "COMPLETED", label: "Delivered" },
  { id: "ALL", label: "All" },
];

export default function MerchantOrders() {
  const { notify } = useApp();
  const [status, setStatus] = useState("PRE_DELIVERY");
  const [orders, setOrders] = useState(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState("");
  const [reject, setReject] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await api.merchantOrders({ status, limit: 60 });
      setOrders(data.orders || []);
    } catch (error) {
      notify(error.message, "error");
      setOrders([]);
    }
  }, [status, notify]);

  useEffect(() => {
    setOrders(null);
    load();
    const timer = window.setInterval(load, 30000);
    return () => window.clearInterval(timer);
  }, [load]);

  const visible = useMemo(() => {
    if (!orders) return [];
    const needle = query.trim().toLowerCase();
    if (!needle) return orders;
    return orders.filter(
      (row) =>
        row.code.toLowerCase().includes(needle) ||
        row.customer.name.toLowerCase().includes(needle) ||
        row.customer.phone.includes(needle),
    );
  }, [orders, query]);

  const act = async (code, action) => {
    setBusy(code);
    try {
      if (action === "accept") await api.merchantAccept(code);
      if (action === "preparing") await api.merchantPreparing(code);
      if (action === "packed") await api.merchantPacked(code);
      notify("Order updated. The customer can see the change.");
      await load();
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  };

  const submitReject = async (event) => {
    event.preventDefault();
    if (!reject) return;
    setBusy(reject.code);
    try {
      await api.merchantReject(reject.code, reason);
      notify("Order rejected. Reserved stock was released and the customer notified.");
      setReject(null);
      setReason("");
      await load();
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  };

  return (
    <div>
      <MerchantPageHeader
        title="Orders"
        description="Accept quickly, pack accurately. The customer sees every status change live."
        actions={
          <>
            <input
              className="field !w-52 !py-1.5 text-[11.5px]"
              placeholder="Search code, name or phone"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <button type="button" onClick={load} className="btn btn-secondary btn-sm">
              <RefreshCw size={13} /> Refresh
            </button>
          </>
        }
      />

      <div className="mb-3 flex gap-1.5 overflow-x-auto">
        {FILTERS.map((filter) => (
          <button
            key={filter.id}
            type="button"
            onClick={() => setStatus(filter.id)}
            className={cx("nav-pill", status === filter.id && "nav-pill-active")}
          >
            {filter.label}
          </button>
        ))}
      </div>

      {orders === null ? (
        <div className="flex justify-center py-14 text-muted">
          <Spinner size={18} />
        </div>
      ) : visible.length === 0 ? (
        <EmptyState
          icon={RefreshCw}
          title={status === "PRE_DELIVERY" ? "No new orders" : "Nothing in this stage"}
          description="Orders move here automatically as customers check out and as you accept, pack and hand over."
          action={
            <Link to="/merchant/dashboard" className="btn btn-secondary btn-sm">
              Back to dashboard
            </Link>
          }
        />
      ) : (
        <ul className="space-y-2.5">
          {visible.map((order) => {
            const expanded = open === order.code;
            return (
              <li key={order.id} className="overflow-hidden rounded-xl border border-line bg-surface">
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3">
                  <button type="button" onClick={() => setOpen(expanded ? "" : order.code)} className="min-w-0 flex-1 text-left">
                    <p className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-ink">
                      {order.code} <StatusBadge status={order.status} />
                      <span className="text-[10.5px] font-medium text-muted">{timeAgo(order.created_at)}</span>
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-muted">
                      {order.customer.name} · {order.item_count} items · {order.payment.method === "COD" ? "Cash on delivery" : `Paid · ${order.payment.status}`}
                    </p>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <span className="tabular mr-1 text-[13px] font-bold text-ink">{inr(order.pricing.total)}</span>
                    {order.status === "PRE_DELIVERY" ? (
                      <>
                        <button type="button" className="btn btn-primary btn-sm" disabled={busy === order.code} onClick={() => act(order.code, "accept")}>
                          Accept
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setReject(order)}>
                          Reject
                        </button>
                      </>
                    ) : null}
                    {order.status === "CONFIRMED" ? (
                      <button type="button" className="btn btn-primary btn-sm" disabled={busy === order.code} onClick={() => act(order.code, "preparing")}>
                        Start packing
                      </button>
                    ) : null}
                    {order.status === "PREPARING" ? (
                      <button type="button" className="btn btn-primary btn-sm" disabled={busy === order.code} onClick={() => act(order.code, "packed")}>
                        Mark packed
                      </button>
                    ) : null}
                    {order.status === "PACKED" ? <span className="chip chip-accent">Waiting for courier</span> : null}
                    <button type="button" className="icon-btn h-7 w-7" onClick={() => setOpen(expanded ? "" : order.code)} aria-label="Toggle details">
                      <ChevronDown size={14} className={cx("transition", expanded && "rotate-180")} />
                    </button>
                  </div>
                </div>

                {expanded ? (
                  <div className="border-t border-line px-3.5 py-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Items to pack</p>
                        <ul className="mt-1.5 divide-y divide-line">
                          {(order.items || []).map((item, index) => (
                            <li key={`${item.name}-${index}`} className="flex items-center justify-between gap-2 py-1.5 text-[11.5px]">
                              <span className="text-ink">
                                <b className="font-semibold">{item.quantity} ×</b> {item.name}
                                {item.unit ? <span className="text-muted"> · {item.unit}</span> : null}
                              </span>
                              <span className="tabular text-muted">{inr(item.line_total)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Deliver to</p>
                        <p className="mt-1 text-[12px] font-semibold text-ink">{order.customer.name}</p>
                        <p className="text-[11px] text-muted">{order.customer.address}</p>
                        {order.customer.notes ? <p className="mt-1 text-[10.5px] italic text-muted">“{order.customer.notes}”</p> : null}
                        {order.customer.phone ? (
                          <a href={`tel:${order.customer.phone}`} className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-brand">
                            <Phone size={11} /> {order.customer.phone}
                          </a>
                        ) : null}
                        <dl className="mt-2 space-y-1 border-t border-line pt-2 text-[10.5px]">
                          {[
                            ["Subtotal", inr(order.pricing.subtotal)],
                            ["Discount", `- ${inr(order.pricing.discount)}`],
                            ["Delivery", inr(order.pricing.delivery_fee)],
                            ["Tax", inr(order.pricing.tax)],
                            ["Total", inr(order.pricing.total)],
                          ].map(([label, value]) => (
                            <div key={label} className="flex justify-between gap-2">
                              <dt className="text-muted">{label}</dt>
                              <dd className="tabular font-semibold text-ink">{value}</dd>
                            </div>
                          ))}
                        </dl>
                        <p className="mt-2 text-[10px] text-muted">
                          Placed {dateTime(order.created_at)}
                          {order.courier.name ? ` · Courier ${order.courier.name}` : ""}
                        </p>
                        {order.rejection_reason ? <p className="mt-1 text-[10.5px] text-danger">Rejected: {order.rejection_reason}</p> : null}
                      </div>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={Boolean(reject)}
        onClose={() => setReject(null)}
        title={`Reject ${reject?.code || "order"}?`}
        subtitle="Reserved stock is released and a refund is started for paid orders."
      >
        <form onSubmit={submitReject} className="space-y-3">
          <label className="block">
            <span className="field-label">Reason for the customer</span>
            <textarea
              className="field min-h-[90px]"
              required
              minLength={3}
              maxLength={240}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="One item just sold out — we’ve released the stock."
            />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => setReject(null)}>
              Keep order
            </button>
            <button type="submit" className="btn btn-danger" disabled={busy === reject?.code}>
              {busy === reject?.code ? <Spinner size={14} /> : null} Reject and refund
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
