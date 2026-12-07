import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Home, LogOut, MapPin, Package, Plus, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { Badge, EmptyState, Field, PageHeader, Skeleton, Spinner, Stat, StatusBadge } from "../components/ui";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { dateTime, inr, minutes } from "../lib/format";

export default function Account() {
  const { user, config, notify, logout, refreshSession } = useApp();
  const [summary, setSummary] = useState(null);
  const [orders, setOrders] = useState([]);
  const [addresses, setAddresses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState({ name: "", phone: "" });
  const [passwords, setPasswords] = useState({ current_password: "", new_password: "" });
  const [addressForm, setAddressForm] = useState({
    label: "Home",
    line1: "",
    zone_id: "",
    phone: "",
    instructions: "",
    is_default: false,
  });
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const [summaryData, orderData, addressData] = await Promise.all([
        api.accountSummary(),
        api.myOrders({ limit: 20 }),
        api.addresses(),
      ]);
      setSummary(summaryData);
      setOrders(orderData.orders);
      setAddresses(addressData.addresses);
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    if (user) {
      setProfile({ name: user.name, phone: user.phone || "" });
      load();
    }
  }, [user, load]);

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

  const addAddress = async (event) => {
    event.preventDefault();
    setBusy("address");
    try {
      await api.createAddress(addressForm);
      setAddressForm({ label: "Home", line1: "", zone_id: addressForm.zone_id, phone: "", instructions: "", is_default: false });
      notify("Address saved.");
      await load();
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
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

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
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
      <PageHeader
        eyebrow="My account"
        title={user?.name || "Account"}
        description="Your profile, saved addresses, delivery history and receipts."
        actions={
          <button
            type="button"
            onClick={async () => {
              await logout();
              notify("Signed out.");
            }}
            className="btn btn-secondary"
          >
            <LogOut size={14} /> Sign out
          </button>
        }
      />

      {user?.must_change_password ? (
        <div className="soft-warn flex items-start gap-2 rounded-xl border px-3.5 py-3">
          <ShieldCheck size={16} className="mt-0.5 text-warn" />
          <p className="text-[12px] text-ink">
            You are using a temporary password. Set a new one below before continuing.
          </p>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Orders" value={summary?.orders ?? 0} icon={Package} sub="All time" />
        <Stat label="Active" value={summary?.active ?? 0} icon={ArrowRight} tone="accent" sub="In progress" />
        <Stat label="Completed" value={summary?.completed ?? 0} icon={ShieldCheck} tone="success" sub="QR verified" />
        <Stat label="Spend" value={inr(summary?.total_spend ?? 0)} icon={Home} sub="Completed orders" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <section className="surface-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="font-display text-[15px] font-semibold text-ink">Recent orders</h2>
            <Link to="/store" className="text-[11.5px] font-semibold text-brand">
              New order
            </Link>
          </div>
          {orders.length === 0 ? (
            <EmptyState
              icon={Package}
              title="No orders yet"
              description="Place an order and it will appear here with its QR pass and receipt."
              action={
                <Link to="/store" className="btn btn-primary btn-sm">
                  Browse the store
                </Link>
              }
            />
          ) : (
            <ul className="divide-y divide-line">
              {orders.map((order) => (
                <li key={order.id}>
                  <Link
                    to={`/track/${order.code}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 transition hover:bg-elevated"
                  >
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-[12.5px] font-semibold text-ink">
                        {order.code}
                        <StatusBadge status={order.status} />
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-muted">
                        {order.zone.name} · {dateTime(order.timeline.created_at)} · {inr(order.pricing.total)}
                      </p>
                    </div>
                    <div className="text-right text-[11px] text-muted">
                      <p className="tabular text-[12.5px] font-semibold text-ink">
                        {order.status === "COMPLETED"
                          ? minutes(order.actual_minutes ?? 0, 1)
                          : minutes(order.prediction.eta_minutes, 1)}
                      </p>
                      <p>{order.payment.status === "paid" ? "Paid" : order.payment.method === "COD" ? "Cash on delivery" : "Payment pending"}</p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-4">
          <form onSubmit={saveProfile} className="surface-card p-4">
            <h2 className="flex items-center gap-2 font-display text-[15px] font-semibold text-ink">
              <UserRound size={15} /> Profile
            </h2>
            <div className="mt-3 space-y-3">
              <Field label="Name">
                <input className="field" value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} />
              </Field>
              <Field label="Phone">
                <input className="field" value={profile.phone} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} />
              </Field>
              <Field label="Email">
                <input className="field" value={user?.email || ""} disabled />
              </Field>
              <button type="submit" className="btn btn-primary w-full" disabled={busy === "profile"}>
                {busy === "profile" ? <Spinner size={14} /> : null} Save profile
              </button>
            </div>
          </form>

          <form onSubmit={savePassword} className="surface-card p-4">
            <h2 className="flex items-center gap-2 font-display text-[15px] font-semibold text-ink">
              <ShieldCheck size={15} /> Password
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
            </div>
          </form>
        </div>
      </div>

      <section className="surface-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-display text-[15px] font-semibold text-ink">
            <MapPin size={15} /> Saved addresses
          </h2>
          <Badge tone="accent">{addresses.length} saved</Badge>
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_1fr]">
          <div>
            {addresses.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-[12px] text-muted">
                No saved addresses yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {addresses.map((address) => (
                  <li key={address.id} className="flex items-start justify-between gap-2 rounded-xl border border-line px-3 py-2.5">
                    <div>
                      <p className="text-[12px] font-semibold text-ink">
                        {address.label}
                        {address.is_default ? <span className="chip chip-brand ml-2">Default</span> : null}
                      </p>
                      <p className="text-[11px] text-muted">
                        {address.line1} · {address.zone_id}
                      </p>
                      {address.instructions ? <p className="text-[10.5px] text-muted">{address.instructions}</p> : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeAddress(address.id)}
                      className="icon-btn h-7 w-7 text-danger"
                      aria-label={`Delete ${address.label} address`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <form onSubmit={addAddress} className="space-y-2.5 rounded-xl border border-line p-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">Add an address</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Label">
                <input className="field" value={addressForm.label} onChange={(event) => setAddressForm({ ...addressForm, label: event.target.value })} />
              </Field>
              <Field label="Zone">
                <select
                  className="field"
                  value={addressForm.zone_id}
                  onChange={(event) => setAddressForm({ ...addressForm, zone_id: event.target.value })}
                  required
                >
                  <option value="">Select a zone</option>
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
                value={addressForm.line1}
                onChange={(event) => setAddressForm({ ...addressForm, line1: event.target.value })}
                placeholder="Flat / street / landmark"
              />
            </Field>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Phone">
                <input className="field" value={addressForm.phone} onChange={(event) => setAddressForm({ ...addressForm, phone: event.target.value })} />
              </Field>
              <Field label="Instructions">
                <input
                  className="field"
                  value={addressForm.instructions}
                  onChange={(event) => setAddressForm({ ...addressForm, instructions: event.target.value })}
                  placeholder="Leave at the door"
                />
              </Field>
            </div>
            <button type="submit" className="btn btn-primary w-full" disabled={busy === "address"}>
              {busy === "address" ? <Spinner size={14} /> : <Plus size={14} />} Save address
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
