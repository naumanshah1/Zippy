import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Heart,
  Headphones,
  Home,
  LogOut,
  Mail,
  MapPin,
  Package,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  Trash2,
  Truck,
  UserRound,
  Wallet,
} from "lucide-react";
import { EmptyState, Field, Skeleton, Spinner, Stat, StatusBadge } from "../components/ui";
import { ProductCard, ProductImage, QuickView } from "../components/shop";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { cx, dateTime, inr, minutes, statusMeta, timeAgo } from "../lib/format";

const TABS = [
  { id: "overview", label: "Overview", icon: Home },
  { id: "orders", label: "Orders", icon: Package },
  { id: "tracking", label: "Live tracking", icon: Truck },
  { id: "addresses", label: "Addresses", icon: MapPin },
  { id: "wishlist", label: "Wishlist", icon: Heart },
  { id: "payments", label: "Payments", icon: CreditCard },
  { id: "profile", label: "Profile & security", icon: UserRound },
  { id: "support", label: "Help & support", icon: Headphones },
];

const ACTIVE = ["PRE_DELIVERY", "CONFIRMED", "PREPARING", "PACKED", "IN_TRANSIT"];
const STEPS = ["PRE_DELIVERY", "CONFIRMED", "PREPARING", "PACKED", "IN_TRANSIT", "COMPLETED"];

const EMPTY_ADDRESS = {
  label: "Home",
  line1: "",
  zone_id: "",
  phone: "",
  instructions: "",
  is_default: false,
};

function MailIcon(props) {
  return <Mail {...props} />;
}

function StepTimeline({ status }) {
  const current = STEPS.indexOf(status);
  const cancelled = ["CANCELLED", "FAILED"].includes(status);
  return (
    <ol className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
      {STEPS.map((step, index) => {
        const meta = statusMeta(step);
        const done = !cancelled && index <= current;
        return (
          <li key={step} className="flex flex-col items-center gap-1 text-center">
            <span
              className={cx(
                "flex h-7 w-7 items-center justify-center rounded-full border text-[10px] font-bold",
                done
                  ? "border-brand bg-brand text-brand-ink"
                  : "border-line bg-surface text-muted",
              )}
            >
              {done ? <CheckCircle2 size={14} /> : index + 1}
            </span>
            <span className={cx("text-[10px] font-semibold leading-tight", done ? "text-ink" : "text-muted")}>
              {meta.short}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function ActiveOrderCard({ order, onTrack }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-brand">Live order</p>
          <p className="mt-0.5 font-display text-[15px] font-bold text-ink">
            {order.store?.name || "Your order"} · {order.code}
          </p>
        </div>
        <StatusBadge status={order.status} />
      </div>
      <div className="px-4 py-3">
        <p className="text-[11.5px] text-muted">{statusMeta(order.status).helper}</p>
        <StepTimeline status={order.status} />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-elevated px-3 py-2">
          <span className="flex items-center gap-1.5 text-[11.5px] text-muted">
            <Truck size={13} /> ETA {minutes(order.prediction?.eta_minutes, 0)}
            {order.courier?.name ? ` · ${order.courier.name}` : ""}
          </span>
          <button type="button" onClick={onTrack} className="btn btn-primary btn-sm">
            Track live <ArrowRight size={12} />
          </button>
        </div>
      </div>
    </section>
  );
}

export default function Account() {
  const { user, config, notify, logout, refreshSession } = useApp();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "overview";
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState(null);
  const [orders, setOrders] = useState([]);
  const [addresses, setAddresses] = useState([]);
  const [payments, setPayments] = useState([]);
  const [wishlist, setWishlist] = useState([]);
  const [selected, setSelected] = useState("");
  const [track, setTrack] = useState(null);
  const [quick, setQuick] = useState(null);
  const [busy, setBusy] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [profile, setProfile] = useState({ name: "", phone: "" });
  const [passwords, setPasswords] = useState({ current_password: "", new_password: "" });
  const [addressDraft, setAddressDraft] = useState(EMPTY_ADDRESS);
  const [editingId, setEditingId] = useState(null);
  const [ticket, setTicket] = useState({ subject: "", message: "" });

  const load = useCallback(async () => {
    try {
      const [summaryData, orderData, addressData] = await Promise.all([
        api.accountSummary(),
        api.myOrders({ limit: 40 }),
        api.addresses(),
      ]);
      setSummary(summaryData);
      setOrders(orderData.orders || []);
      setAddresses(addressData.addresses || []);
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    if (!user) return;
    setProfile({ name: user.name || "", phone: user.phone || "" });
    setAddressDraft((current) => ({ ...current, zone_id: current.zone_id || config?.zones?.[0]?.id || "" }));
    load();
  }, [user, load, config]);

  useEffect(() => {
    if (!user) return;
    if (tab === "payments") {
      api
        .accountPayments()
        .then((data) => setPayments(data.payments || []))
        .catch((error) => notify(error.message, "error"));
    }
    if (tab === "wishlist") {
      api
        .wishlist()
        .then((data) => setWishlist(data.items || []))
        .catch((error) => notify(error.message, "error"));
    }
  }, [tab, user, notify]);

  const active = useMemo(() => orders.filter((row) => ACTIVE.includes(row.status)), [orders]);
  const selectedOrder = useMemo(
    () => orders.find((row) => row.code === selected) || active[0] || null,
    [orders, selected, active],
  );

  useEffect(() => {
    if (tab !== "tracking" || !selectedOrder) {
      setTrack(null);
      return undefined;
    }
    let alive = true;
    const fetchTrack = () =>
      api
        .trackOrder(selectedOrder.code)
        .then((data) => alive && setTrack(data))
        .catch(() => {});
    fetchTrack();
    const timer = window.setInterval(fetchTrack, 20000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [tab, selectedOrder]);

  const visibleOrders = useMemo(
    () => (statusFilter === "ALL" ? orders : orders.filter((row) => row.status === statusFilter)),
    [orders, statusFilter],
  );

  const goTab = (id) => setParams(id === "overview" ? {} : { tab: id });

  const saveProfile = async (event) => {
    event.preventDefault();
    setBusy("profile");
    try {
      await api.updateProfile(profile);
      await refreshSession();
      notify("Profile updated.");
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  };

  const savePassword = async (event) => {
    event.preventDefault();
    setBusy("password");
    try {
      await api.changePassword(passwords);
      setPasswords({ current_password: "", new_password: "" });
      notify("Password updated. Other sessions were signed out.");
      await refreshSession();
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  };

  const saveAddress = async (event) => {
    event.preventDefault();
    setBusy("address");
    try {
      if (editingId) await api.updateAddress(editingId, addressDraft);
      else await api.createAddress(addressDraft);
      notify(editingId ? "Address updated." : "Address saved.");
      setAddressDraft({ ...EMPTY_ADDRESS, zone_id: addressDraft.zone_id });
      setEditingId(null);
      const data = await api.addresses();
      setAddresses(data.addresses || []);
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  };

  const editAddress = (address) => {
    setEditingId(address.id);
    setAddressDraft({
      label: address.label || "Home",
      line1: address.line1 || "",
      zone_id: address.zone_id || "",
      phone: address.phone || "",
      instructions: address.instructions || "",
      is_default: Boolean(address.is_default),
    });
  };

  const removeAddress = async (id) => {
    try {
      await api.deleteAddress(id);
      setAddresses((current) => current.filter((row) => row.id !== id));
      notify("Address removed.");
    } catch (error) {
      notify(error.message, "error");
    }
  };

  const sendTicket = async (event) => {
    event.preventDefault();
    setBusy("support");
    try {
      await api.contact({ name: user?.name || "", email: user?.email || "", message: ticket.message, subject: ticket.subject });
      setTicket({ subject: "", message: "" });
      notify("Message sent. Support will reply by email.");
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full" />
        <div className="grid gap-3 sm:grid-cols-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand/10 text-[16px] font-bold text-brand">
            {(user?.name || "Z")
              .split(" ")
              .filter(Boolean)
              .slice(0, 2)
              .map((part) => part[0].toUpperCase())
              .join("")}
          </span>
          <div>
            <h1 className="font-display text-[20px] font-extrabold tracking-tight text-ink">
              Hi {user?.name?.split(" ")[0] || "there"}
            </h1>
            <p className="text-[11.5px] text-muted">
              {user?.email} · {active.length ? `${active.length} order${active.length > 1 ? "s" : ""} in progress` : "No active orders"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={async () => {
            await logout();
            notify("Signed out.");
          }}
          className="btn btn-secondary btn-sm"
        >
          <LogOut size={13} /> Sign out
        </button>
      </section>

      {user?.must_change_password ? (
        <div className="flex items-start gap-2 rounded-xl border border-line bg-[#fdf3ea] px-3.5 py-3">
          <ShieldCheck size={16} className="mt-0.5 text-warn" />
          <p className="text-[12px] text-ink">
            You are using a temporary password.{" "}
            <button type="button" onClick={() => goTab("profile")} className="font-semibold text-brand underline">
              Set a new one
            </button>{" "}
            before continuing.
          </p>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[210px_1fr]">
        <nav className="flex gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1 lg:flex-col lg:overflow-visible" aria-label="Account sections">
          {TABS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => goTab(item.id)}
                className={cx(
                  "flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-[12px] font-semibold transition lg:w-full",
                  tab === item.id ? "bg-brand/10 text-brand" : "text-muted hover:bg-elevated hover:text-ink",
                )}
              >
                <Icon size={14} /> {item.label}
                {item.id === "wishlist" && wishlist.length ? (
                  <span className="ml-auto rounded-full bg-accent px-1.5 text-[9.5px] font-bold text-white">{wishlist.length}</span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="min-w-0 space-y-4">
          {tab === "overview" ? (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label="Orders" value={summary?.orders ?? 0} icon={Package} sub="All time" />
                <Stat label="Active" value={summary?.active ?? 0} icon={Truck} tone="accent" sub="In progress" />
                <Stat label="Delivered" value={summary?.completed ?? 0} icon={CheckCircle2} tone="success" sub="QR verified" />
                <Stat label="Spend" value={inr(summary?.total_spend ?? 0)} icon={Wallet} sub="Delivered orders" />
              </div>

              {active[0] ? (
                <ActiveOrderCard order={active[0]} onTrack={() => goTab("tracking")} />
              ) : null}

              <section className="overflow-hidden rounded-2xl border border-line bg-surface">
                <div className="flex items-center justify-between border-b border-line px-4 py-3">
                  <h2 className="font-display text-[15px] font-bold text-ink">Recent orders</h2>
                  <button type="button" onClick={() => goTab("orders")} className="text-[11.5px] font-semibold text-brand">
                    View all
                  </button>
                </div>
                {orders.length === 0 ? (
                  <EmptyState
                    icon={Package}
                    title="No orders yet"
                    description="Your first Zippy order will appear here with live tracking and receipts."
                    action={
                      <Link to="/search" className="btn btn-primary btn-sm">
                        Start shopping
                      </Link>
                    }
                  />
                ) : (
                  <ul className="divide-y divide-line">
                    {orders.slice(0, 5).map((order) => (
                      <li key={order.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelected(order.code);
                            goTab("tracking");
                          }}
                          className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-elevated"
                        >
                          <div className="min-w-0">
                            <p className="flex items-center gap-2 text-[12.5px] font-semibold text-ink">
                              {order.store?.name || order.code}
                              <StatusBadge status={order.status} />
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-muted">
                              {order.code} · {dateTime(order.timeline?.created_at)} · {order.item_count} items
                            </p>
                          </div>
                          <span className="tabular text-[12.5px] font-semibold text-ink">{inr(order.pricing?.total)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          ) : null}

          {tab === "orders" ? (
            <section className="overflow-hidden rounded-2xl border border-line bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                <h2 className="font-display text-[15px] font-bold text-ink">Your orders</h2>
                <select className="field !w-auto !py-1 text-[11.5px]" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                  <option value="ALL">All statuses</option>
                  {["PRE_DELIVERY", "CONFIRMED", "PREPARING", "PACKED", "IN_TRANSIT", "COMPLETED", "CANCELLED", "FAILED"].map((value) => (
                    <option key={value} value={value}>
                      {statusMeta(value).label}
                    </option>
                  ))}
                </select>
              </div>
              {visibleOrders.length === 0 ? (
                <EmptyState icon={Package} title="Nothing here" description="No orders match this filter." />
              ) : (
                <ul className="divide-y divide-line">
                  {visibleOrders.map((order) => (
                    <li key={order.id} className="px-4 py-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-ink">
                            {order.store?.name || "Order"} <StatusBadge status={order.status} />
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted">
                            {order.code} · placed {timeAgo(order.timeline?.created_at)} · {order.item_count} items
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {(order.items || []).slice(0, 3).map((item, index) => (
                              <span key={`${item.name}-${index}`} className="chip">
                                {item.quantity} × {item.name}
                              </span>
                            ))}
                            {(order.items || []).length > 3 ? (
                              <span className="chip">+{order.items.length - 3} more</span>
                            ) : null}
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="tabular text-[13px] font-bold text-ink">{inr(order.pricing?.total)}</p>
                          <p className="text-[10.5px] text-muted">
                            {order.payment?.status === "paid" ? "Paid" : order.payment?.method === "COD" ? "Cash on delivery" : "Payment pending"}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setSelected(order.code);
                              goTab("tracking");
                            }}
                            className="mt-1 text-[11px] font-semibold text-brand"
                          >
                            {ACTIVE.includes(order.status) ? "Track order" : "View details"}
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}

          {tab === "tracking" ? (
            <div className="space-y-4">
              {active.length === 0 ? (
                <EmptyState
                  icon={Truck}
                  title="No live orders"
                  description="When you place an order you can follow the store, the packing and the delivery partner here."
                  action={
                    <Link to="/search" className="btn btn-primary btn-sm">
                      Shop something
                    </Link>
                  }
                />
              ) : (
                <>
                  <div className="flex gap-2 overflow-x-auto">
                    {active.map((order) => (
                      <button
                        key={order.id}
                        type="button"
                        onClick={() => setSelected(order.code)}
                        className={cx(
                          "shrink-0 rounded-xl border px-3 py-2 text-left text-[11.5px] transition",
                          selectedOrder?.code === order.code
                            ? "border-brand bg-brand/5 text-ink"
                            : "border-line bg-surface text-muted hover:text-ink",
                        )}
                      >
                        <span className="block font-semibold">{order.store?.name || order.code}</span>
                        <span className="block text-[10px]">{order.code}</span>
                      </button>
                    ))}
                  </div>

                  {selectedOrder ? (
                    <section className="overflow-hidden rounded-2xl border border-line bg-surface">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                        <div>
                          <p className="font-display text-[16px] font-bold text-ink">{selectedOrder.store?.name || "Order"}</p>
                          <p className="text-[11px] text-muted">{selectedOrder.code} · {inr(selectedOrder.pricing?.total)}</p>
                        </div>
                        <StatusBadge status={track?.order?.status || selectedOrder.status} />
                      </div>

                      <div className="px-4 py-4">
                        <StepTimeline status={track?.order?.status || selectedOrder.status} />
                        <p className="mt-3 text-[12px] text-muted">
                          {statusMeta(track?.order?.status || selectedOrder.status).helper}
                        </p>

                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                          <div className="rounded-xl bg-elevated p-3">
                            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Delivery ETA</p>
                            <p className="mt-1 font-display text-[20px] font-bold text-ink">
                              {minutes(track?.order?.prediction?.eta_minutes ?? selectedOrder.prediction?.eta_minutes, 0)}
                            </p>
                            <p className="mt-0.5 text-[10.5px] text-muted">
                              {selectedOrder.prediction?.distance_km ? `${selectedOrder.prediction.distance_km} km away` : "Live updates every 20s"}
                            </p>
                          </div>
                          <div className="rounded-xl bg-elevated p-3">
                            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Delivery partner</p>
                            <p className="mt-1 text-[13px] font-semibold text-ink">
                              {track?.order?.courier?.name || selectedOrder.courier?.name || "Assigning soon"}
                            </p>
                            <p className="mt-0.5 flex items-center gap-1 text-[10.5px] text-muted">
                              <Phone size={11} />{" "}
                              {track?.order?.courier?.phone || "Contact support for courier details"}
                            </p>
                          </div>
                        </div>

                        {(track?.events || []).length ? (
                          <ul className="mt-4 space-y-2 border-l border-line pl-3">
                            {track.events.slice().reverse().map((event, index) => (
                              <li key={`${event.label}-${index}`} className="relative">
                                <span className="absolute -left-[17px] top-1.5 h-2 w-2 rounded-full bg-brand" />
                                <p className="text-[12px] font-semibold text-ink">{event.label || event.status}</p>
                                <p className="text-[10.5px] text-muted">{dateTime(event.created_at)}</p>
                              </li>
                            ))}
                          </ul>
                        ) : null}

                        <div className="mt-4 flex flex-wrap gap-2">
                          <Link to={`/track/${selectedOrder.code}`} className="btn btn-secondary btn-sm">
                            Full tracking page <ChevronRight size={12} />
                          </Link>
                          <Link to="/account?tab=support" className="btn btn-secondary btn-sm">
                            <Headphones size={12} /> Need help?
                          </Link>
                        </div>
                      </div>

                      <div className="border-t border-line px-4 py-3">
                        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Delivering to</p>
                        <p className="mt-1 text-[12px] text-ink">{selectedOrder.customer?.address || "Saved address"}</p>
                        <div className="mt-3 divide-y divide-line">
                          {(selectedOrder.items || []).map((item, index) => (
                            <div key={`${item.name}-${index}`} className="flex items-center justify-between gap-2 py-1.5 text-[11.5px]">
                              <span className="text-ink">
                                {item.quantity} × {item.name}
                              </span>
                              <span className="tabular font-semibold text-ink">{inr(item.line_total)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </section>
                  ) : null}
                </>
              )}
            </div>
          ) : null}

          {tab === "addresses" ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <section className="rounded-2xl border border-line bg-surface p-4">
                <h2 className="flex items-center gap-2 font-display text-[15px] font-bold text-ink">
                  <MapPin size={15} /> Saved addresses
                </h2>
                {addresses.length === 0 ? (
                  <p className="mt-3 rounded-xl border border-dashed border-line px-3 py-8 text-center text-[12px] text-muted">
                    No saved addresses yet.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {addresses.map((address) => (
                      <li
                        key={address.id}
                        className={cx(
                          "rounded-xl border px-3 py-2.5",
                          address.is_default ? "border-brand/40 bg-brand/5" : "border-line",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="flex items-center gap-2 text-[12.5px] font-semibold text-ink">
                              {address.label}
                              {address.is_default ? <span className="chip chip-brand">Default</span> : null}
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted">{address.line1}</p>
                            <p className="text-[10.5px] text-muted">
                              {address.phone ? `${address.phone} · ` : ""}
                              {address.instructions || "No delivery notes"}
                            </p>
                          </div>
                          <div className="flex gap-1">
                            <button type="button" onClick={() => editAddress(address)} className="icon-btn h-7 w-7" aria-label="Edit address">
                              <Pencil size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeAddress(address.id)}
                              className="icon-btn h-7 w-7 text-danger"
                              aria-label="Delete address"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <form onSubmit={saveAddress} className="space-y-2.5 rounded-2xl border border-line bg-surface p-4">
                <h2 className="flex items-center gap-2 font-display text-[15px] font-bold text-ink">
                  {editingId ? <Pencil size={15} /> : <Plus size={15} />} {editingId ? "Edit address" : "Add an address"}
                </h2>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="Label">
                    <input className="field" value={addressDraft.label} onChange={(event) => setAddressDraft({ ...addressDraft, label: event.target.value })} />
                  </Field>
                  <Field label="Delivery area">
                    <select
                      className="field"
                      value={addressDraft.zone_id}
                      onChange={(event) => setAddressDraft({ ...addressDraft, zone_id: event.target.value })}
                      required
                    >
                      <option value="">Select an area</option>
                      {(config?.zones || []).map((zone) => (
                        <option key={zone.id} value={zone.id}>
                          {zone.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Field label="Address line">
                  <input
                    className="field"
                    required
                    minLength={5}
                    value={addressDraft.line1}
                    onChange={(event) => setAddressDraft({ ...addressDraft, line1: event.target.value })}
                    placeholder="Flat, street, landmark"
                  />
                </Field>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="Phone">
                    <input className="field" value={addressDraft.phone} onChange={(event) => setAddressDraft({ ...addressDraft, phone: event.target.value })} />
                  </Field>
                  <Field label="Instructions">
                    <input
                      className="field"
                      value={addressDraft.instructions}
                      onChange={(event) => setAddressDraft({ ...addressDraft, instructions: event.target.value })}
                      placeholder="Leave at the door"
                    />
                  </Field>
                </div>
                <label className="flex items-center gap-2 text-[11.5px] text-muted">
                  <input
                    type="checkbox"
                    checked={addressDraft.is_default}
                    onChange={(event) => setAddressDraft({ ...addressDraft, is_default: event.target.checked })}
                  />
                  Make this my default address
                </label>
                <div className="flex gap-2">
                  <button type="submit" className="btn btn-primary flex-1" disabled={busy === "address"}>
                    {busy === "address" ? <Spinner size={14} /> : <Plus size={14} />} {editingId ? "Save changes" : "Save address"}
                  </button>
                  {editingId ? (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        setEditingId(null);
                        setAddressDraft({ ...EMPTY_ADDRESS, zone_id: addressDraft.zone_id });
                      }}
                    >
                      Cancel
                    </button>
                  ) : null}
                </div>
              </form>
            </div>
          ) : null}

          {tab === "wishlist" ? (
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-[16px] font-bold text-ink">Saved products</h2>
                <span className="chip">{wishlist.length} saved</span>
              </div>
              {wishlist.length === 0 ? (
                <EmptyState
                  icon={Heart}
                  title="Your wishlist is empty"
                  description="Tap the heart on any product to save it for later."
                  action={
                    <Link to="/search" className="btn btn-primary btn-sm">
                      Browse products
                    </Link>
                  }
                />
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                  {wishlist.map((product) => (
                    <ProductCard key={product.id} product={product} onQuickView={setQuick} />
                  ))}
                </div>
              )}
              <QuickView product={quick} onClose={() => setQuick(null)} />
            </section>
          ) : null}

          {tab === "payments" ? (
            <section className="overflow-hidden rounded-2xl border border-line bg-surface">
              <div className="border-b border-line px-4 py-3">
                <h2 className="flex items-center gap-2 font-display text-[15px] font-bold text-ink">
                  <CreditCard size={15} /> Payments & refunds
                </h2>
                <p className="mt-0.5 text-[11px] text-muted">Every charge and refund on your Zippy orders.</p>
              </div>
              {payments.length === 0 ? (
                <EmptyState icon={CreditCard} title="No payments yet" description="Payment records appear once you place an order." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[600px] text-left text-[11.5px]">
                    <thead className="bg-elevated text-[10px] uppercase tracking-[0.08em] text-muted">
                      <tr>
                        <th className="px-4 py-2 font-semibold">Order</th>
                        <th className="px-2 py-2 font-semibold">Method</th>
                        <th className="px-2 py-2 font-semibold">Reference</th>
                        <th className="px-2 py-2 font-semibold">Status</th>
                        <th className="px-4 py-2 text-right font-semibold">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {payments.map((row) => (
                        <tr key={row.id}>
                          <td className="px-4 py-2.5">
                            <p className="font-semibold text-ink">{row.order_code}</p>
                            <p className="text-[10px] text-muted">{dateTime(row.created_at)}</p>
                          </td>
                          <td className="px-2 py-2.5 text-muted">{row.method || row.provider}</td>
                          <td className="px-2 py-2.5 font-mono text-[10px] text-muted">{row.reference || "—"}</td>
                          <td className="px-2 py-2.5">
                            <span className={cx("chip", row.status === "paid" ? "chip-success" : row.status === "failed" ? "chip-danger" : "chip-warn")}>
                              {row.status}
                            </span>
                            {row.refunded ? <span className="ml-1 text-[10px] text-muted">· {inr(row.refunded)} refunded</span> : null}
                          </td>
                          <td className="tabular px-4 py-2.5 text-right font-semibold text-ink">{inr(row.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}

          {tab === "profile" ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <form onSubmit={saveProfile} className="rounded-2xl border border-line bg-surface p-4">
                <h2 className="flex items-center gap-2 font-display text-[15px] font-bold text-ink">
                  <UserRound size={15} /> Profile
                </h2>
                <div className="mt-3 space-y-3">
                  <Field label="Full name">
                    <input className="field" value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} />
                  </Field>
                  <Field label="Phone">
                    <input className="field" value={profile.phone} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} />
                  </Field>
                  <Field label="Email" hint="Contact support to change the email on your account.">
                    <div className="relative">
                      <MailIcon size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                      <input className="field pl-9" value={user?.email || ""} disabled />
                    </div>
                  </Field>
                  <button type="submit" className="btn btn-primary w-full" disabled={busy === "profile"}>
                    {busy === "profile" ? <Spinner size={14} /> : null} Save profile
                  </button>
                </div>
              </form>

              <form onSubmit={savePassword} className="rounded-2xl border border-line bg-surface p-4">
                <h2 className="flex items-center gap-2 font-display text-[15px] font-bold text-ink">
                  <ShieldCheck size={15} /> Password & security
                </h2>
                <div className="mt-3 space-y-3">
                  <Field label="Current password">
                    <input
                      type="password"
                      className="field"
                      required
                      value={passwords.current_password}
                      onChange={(event) => setPasswords({ ...passwords, current_password: event.target.value })}
                    />
                  </Field>
                  <Field label="New password" hint="At least 10 characters with a letter and a digit.">
                    <input
                      type="password"
                      className="field"
                      required
                      minLength={10}
                      value={passwords.new_password}
                      onChange={(event) => setPasswords({ ...passwords, new_password: event.target.value })}
                    />
                  </Field>
                  <button type="submit" className="btn btn-secondary w-full" disabled={busy === "password"}>
                    {busy === "password" ? <Spinner size={14} /> : null} Update password
                  </button>
                  <p className="text-[10.5px] leading-relaxed text-muted">
                    Updating your password signs out other sessions. We never store card numbers on Zippy — payments are
                    handled by the payment provider.
                  </p>
                </div>
              </form>
            </div>
          ) : null}

          {tab === "support" ? (
            <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
              <section className="rounded-2xl border border-line bg-surface p-4">
                <h2 className="flex items-center gap-2 font-display text-[15px] font-bold text-ink">
                  <Headphones size={15} /> Contact support
                </h2>
                <form onSubmit={sendTicket} className="mt-3 space-y-3">
                  <Field label="Subject">
                    <input
                      className="field"
                      required
                      minLength={3}
                      value={ticket.subject}
                      onChange={(event) => setTicket({ ...ticket, subject: event.target.value })}
                      placeholder="Missing item in order ZIP-1234"
                    />
                  </Field>
                  <Field label="How can we help?">
                    <textarea
                      className="field min-h-[130px]"
                      required
                      minLength={10}
                      value={ticket.message}
                      onChange={(event) => setTicket({ ...ticket, message: event.target.value })}
                      placeholder="Share the order code and what went wrong."
                    />
                  </Field>
                  <button type="submit" className="btn btn-primary" disabled={busy === "support"}>
                    {busy === "support" ? <Spinner size={14} /> : <MailIcon size={14} />} Send to support
                  </button>
                </form>
              </section>

              <section className="rounded-2xl border border-line bg-surface p-4">
                <h2 className="font-display text-[15px] font-bold text-ink">Quick answers</h2>
                <dl className="mt-3 space-y-3">
                  {[
                    ["Where is my order?", "Open Live tracking to see the store, packing and courier stages in real time."],
                    ["Can I change the address?", "Address changes are only possible before the store accepts. Contact support otherwise."],
                    ["My order was cancelled", "Rejected or cancelled orders are refunded to the original payment method within 3–5 days."],
                    ["How do I report an item?", "Use the form here with your order code; attach details in the message."],
                  ].map(([question, answer]) => (
                    <div key={question}>
                      <dt className="text-[12px] font-semibold text-ink">{question}</dt>
                      <dd className="mt-0.5 text-[11px] leading-relaxed text-muted">{answer}</dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-4 rounded-xl bg-elevated p-3 text-[11px] text-muted">
                  <p className="flex items-center gap-1.5 font-semibold text-ink">
                    <Phone size={12} /> 8am – 11pm, every day
                  </p>
                  <p className="mt-1">Average first reply: under 20 minutes.</p>
                </div>
              </section>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
