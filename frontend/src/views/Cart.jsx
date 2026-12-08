import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  CreditCard,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
  Wallet,
} from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { useShop } from "../lib/shop";
import { ProductImage } from "../components/shop";
import { Field, Spinner } from "../components/ui";
import { cx, inr } from "../lib/format";

const emptyAddress = { label: "Home", line1: "", landmark: "", pincode: "", phone: "", instructions: "" };

export default function Cart() {
  const { user, notify, config } = useApp();
  const shop = useShop();
  const navigate = useNavigate();
  const [addresses, setAddresses] = useState([]);
  const [addressId, setAddressId] = useState("");
  const [form, setForm] = useState(emptyAddress);
  const [useNew, setUseNew] = useState(false);
  const [payment, setPayment] = useState("COD");
  const [note, setNote] = useState("");
  const [guest, setGuest] = useState({ name: "", phone: "", email: "" });
  const [busy, setBusy] = useState(false);
  const [placed, setPlaced] = useState(null);
  const [error, setError] = useState("");
  const [onlinePayments, setOnlinePayments] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .paymentStatus()
      .then((data) => {
        if (alive) setOnlinePayments(Boolean(data?.online_payments?.configured));
      })
      .catch(() => {
        if (alive) setOnlinePayments(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    api
      .addresses()
      .then((data) => {
        setAddresses(data.addresses);
        const preferred = data.addresses.find((row) => row.is_default) || data.addresses[0];
        if (preferred) setAddressId(String(preferred.id));
        else setUseNew(true);
        setGuest((current) => ({ ...current, name: current.name || user.name, phone: current.phone || user.phone || "" }));
      })
      .catch(() => setUseNew(true));
  }, [user]);

  const subtotal = shop.subtotal;
  const savings = shop.savings;
  const selectedAddress = useMemo(
    () => addresses.find((row) => String(row.id) === addressId),
    [addresses, addressId],
  );
  const zoneId = shop.zoneId || config?.zones?.[0]?.id || "";

  const placeOrder = async (event) => {
    event.preventDefault();
    setError("");
    if (!shop.items.length) return;
    if (!useNew && !selectedAddress && user) {
      setError("Choose a delivery address or add a new one.");
      return;
    }
    if (useNew && form.line1.trim().length < 5) {
      setError("Enter a full address line (at least 5 characters).");
      return;
    }
    if (!user) {
      const digits = guest.phone.replace(/\D/g, "");
      if (guest.name.trim().length < 2) {
        setError("Enter the name the delivery partner should ask for.");
        return;
      }
      if (digits.length < 6) {
        setError("Enter a mobile number we can reach you on.");
        return;
      }
    }
    if (payment === "ONLINE" && !onlinePayments) {
      setError("Online payment isn’t enabled on this deployment — choose cash on delivery.");
      return;
    }
    setBusy(true);
    try {
      let addressRef = selectedAddress ? { address_id: selectedAddress.id } : {};
      if (useNew) {
        if (user) {
          const created = await api.createAddress({
            label: form.label,
            line1: form.line1,
            zone_id: zoneId,
            phone: form.phone || guest.phone || "",
            instructions: form.instructions,
            is_default: addresses.length === 0,
          });
          addressRef = { address_id: created.address.id };
        } else {
          addressRef = {};
        }
      }
      const addressText = useNew
        ? [form.line1, form.landmark, form.pincode].filter(Boolean).join(", ")
        : selectedAddress
          ? [selectedAddress.line1, selectedAddress.landmark, selectedAddress.pincode].filter(Boolean).join(", ")
          : "";
      const order = await api.createOrder({
        items: shop.items.map((row) => ({ product_id: row.id, quantity: row.quantity })),
        zone_id: zoneId,
        store_id: shop.storeId,
        ...addressRef,
        customer_name: guest.name || user?.name || "Guest Customer",
        customer_phone: guest.phone || selectedAddress?.phone || user?.phone || "",
        customer_email: guest.email || user?.email || "",
        address: addressText,
        delivery_instructions: form.instructions || note,
        payment_method: payment,
      });
      setPlaced(order);
      shop.clear();
      notify("Order placed. The store has been notified.");
    } catch (err) {
      setError(err.message);
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  if (placed) {
    return (
      <div className="mx-auto max-w-2xl py-6">
        <div className="rounded-2xl border border-line bg-surface p-6 text-center sm:p-10">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-success/10 text-success">
            <CheckCircle2 size={28} />
          </span>
          <h1 className="mt-4 font-display text-[24px] font-extrabold tracking-tight text-ink">Order confirmed</h1>
          <p className="mt-1 text-[12.5px] text-muted">
            Your order <b className="text-ink">{placed.code}</b> has been sent to {placed.store.name || shop.storeName}.
            We’ll let you know the moment the store accepts it.
          </p>
          <div className="mx-auto mt-5 max-w-sm space-y-2 rounded-xl border border-line bg-elevated p-4 text-left text-[12px]">
            <div className="flex justify-between"><span className="text-muted">Items</span><span className="font-semibold text-ink">{placed.item_count}</span></div>
            <div className="flex justify-between"><span className="text-muted">Subtotal</span><span className="text-ink">{inr(placed.pricing.subtotal)}</span></div>
            {placed.pricing.discount ? (
              <div className="flex justify-between text-success"><span>Discount {placed.pricing.offer_code}</span><span>−{inr(placed.pricing.discount)}</span></div>
            ) : null}
            <div className="flex justify-between"><span className="text-muted">Delivery</span><span className="text-ink">{inr(placed.pricing.delivery_fee)}</span></div>
            <div className="flex justify-between"><span className="text-muted">Taxes</span><span className="text-ink">{inr(placed.pricing.tax)}</span></div>
            <div className="flex justify-between border-t border-line pt-2 text-[13px] font-bold"><span>Total</span><span>{inr(placed.pricing.total)}</span></div>
          </div>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Link to={`/track/${placed.code}`} className="btn btn-primary">
              Track this order <ArrowRight size={14} />
            </Link>
            <Link to="/account?tab=orders" className="btn btn-secondary">
              My orders
            </Link>
            <Link to="/" className="btn btn-ghost">
              Keep shopping
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!shop.items.length) {
    return (
      <div className="mx-auto max-w-md py-12 text-center">
        <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-elevated text-muted">
          <ShoppingBag size={32} strokeWidth={1.4} />
        </span>
        <h1 className="mt-4 font-display text-[22px] font-extrabold text-ink">Your basket is empty</h1>
        <p className="mt-1 text-[12.5px] text-muted">
          Add fresh produce, daily essentials or a treat from a shop near you.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Link to="/" className="btn btn-primary">Start shopping</Link>
          <Link to="/stores" className="btn btn-secondary">Browse stores</Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <h1 className="font-display text-[22px] font-extrabold tracking-tight text-ink sm:text-2xl">Your basket</h1>
      <p className="mt-1 text-[12px] text-muted">
        {shop.count} items from <Link to={`/store/${shop.storeId}`} className="font-semibold text-brand">{shop.storeName}</Link>
      </p>

      <div className="mt-4 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-3">
          <div className="rounded-xl border border-line bg-surface">
            <ul className="divide-y divide-line">
              {shop.items.map((row) => (
                <li key={row.id} className="flex gap-3 p-3">
                  <Link to={`/product/${row.id}`} className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-elevated">
                    <ProductImage src={row.image_url} alt={row.name} />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link to={`/product/${row.id}`} className="line-clamp-1 text-[13px] font-semibold text-ink">
                          {row.name}
                        </Link>
                        <p className="text-[11px] text-muted">{row.unit}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => shop.remove(row.id)}
                        className="text-muted transition hover:text-danger"
                        aria-label={`Remove ${row.name}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-bold text-ink">{inr(row.price * row.quantity)}</span>
                        {row.mrp > row.price ? (
                          <span className="price-strike">{inr(row.mrp * row.quantity)}</span>
                        ) : null}
                      </div>
                      <div className="flex h-8 items-center rounded-lg border border-line">
                        <button
                          type="button"
                          onClick={() => shop.setQuantity(row.id, row.quantity - 1)}
                          className="flex h-full w-8 items-center justify-center text-muted hover:text-ink"
                          aria-label="Decrease"
                        >
                          <Minus size={13} />
                        </button>
                        <span className="tabular w-7 text-center text-[12px] font-semibold text-ink">{row.quantity}</span>
                        <button
                          type="button"
                          onClick={() => shop.setQuantity(row.id, row.quantity + 1)}
                          disabled={row.quantity >= row.stock}
                          className="flex h-full w-8 items-center justify-center text-muted hover:text-ink disabled:opacity-40"
                          aria-label="Increase"
                        >
                          <Plus size={13} />
                        </button>
                      </div>
                    </div>
                    {row.quantity >= row.stock ? (
                      <p className="mt-1 text-[10px] text-warn">Only {row.stock} available — the maximum is in your basket.</p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between border-t border-line px-3 py-2.5">
              <Link to={`/store/${shop.storeId}`} className="text-[11.5px] font-semibold text-brand">
                + Add more items
              </Link>
              <button type="button" onClick={shop.clear} className="text-[11px] text-muted hover:text-danger">
                Clear basket
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-ink">
              <MapPin size={14} className="text-brand" /> Delivery address
            </p>

            {!user ? (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <Field label="Full name">
                  <input className="field" required value={guest.name} onChange={(event) => setGuest({ ...guest, name: event.target.value })} placeholder="Your name" />
                </Field>
                <Field label="Mobile number">
                  <input className="field" required value={guest.phone} onChange={(event) => setGuest({ ...guest, phone: event.target.value })} placeholder="+91…" />
                </Field>
                <Field label="Email (optional)">
                  <input type="email" className="field" value={guest.email} onChange={(event) => setGuest({ ...guest, email: event.target.value })} />
                </Field>
                <div className="flex items-end">
                  <Link to="/login?next=/cart" className="btn btn-secondary w-full">Sign in for saved addresses</Link>
                </div>
              </div>
            ) : null}

            {user && addresses.length > 0 && !useNew ? (
              <div className="mt-2.5 space-y-2">
                {addresses.map((row) => (
                  <label
                    key={row.id}
                    className={cx(
                      "flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 transition",
                      String(row.id) === addressId ? "border-brand bg-brand/5" : "border-line hover:border-muted",
                    )}
                  >
                    <input
                      type="radio"
                      name="address"
                      className="mt-0.5"
                      checked={String(row.id) === addressId}
                      onChange={() => setAddressId(String(row.id))}
                    />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-[12px] font-semibold text-ink">
                        {row.label}
                        {row.is_default ? <span className="chip chip-brand">Default</span> : null}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-muted">
                        {[row.line1, row.landmark, row.pincode].filter(Boolean).join(", ")}
                      </span>
                      {row.phone ? <span className="block text-[10.5px] text-muted">{row.phone}</span> : null}
                    </span>
                  </label>
                ))}
                <button type="button" onClick={() => setUseNew(true)} className="text-[11.5px] font-semibold text-brand">
                  + Deliver to a new address
                </button>
              </div>
            ) : (
              <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                <Field label="Label">
                  <select className="field" value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })}>
                    <option>Home</option>
                    <option>Work</option>
                    <option>Other</option>
                  </select>
                </Field>
                <Field label="Pincode">
                  <input className="field" value={form.pincode} onChange={(event) => setForm({ ...form, pincode: event.target.value })} placeholder="560038" />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Address">
                    <input className="field" value={form.line1} onChange={(event) => setForm({ ...form, line1: event.target.value })} placeholder="Flat, building, street" />
                  </Field>
                </div>
                <Field label="Landmark">
                  <input className="field" value={form.landmark} onChange={(event) => setForm({ ...form, landmark: event.target.value })} placeholder="Near…" />
                </Field>
                <Field label="Phone">
                  <input className="field" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder="+91…" />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Delivery instructions">
                    <input className="field" value={form.instructions} onChange={(event) => setForm({ ...form, instructions: event.target.value })} placeholder="Leave at the door, call on arrival…" />
                  </Field>
                </div>
                {addresses.length > 0 ? (
                  <button type="button" onClick={() => setUseNew(false)} className="text-left text-[11.5px] font-semibold text-brand">
                    Use a saved address
                  </button>
                ) : null}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-ink">
              <Wallet size={14} className="text-brand" /> Payment method
            </p>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
              {[
                { id: "COD", label: "Cash on delivery", copy: "Pay the delivery partner on arrival", icon: Truck },
                {
                  id: "ONLINE",
                  label: "Pay online",
                  copy: onlinePayments ? "Card / UPI checkout" : "Not enabled on this deployment",
                  icon: CreditCard,
                  available: onlinePayments,
                },
              ].map((option) => {
                const Icon = option.icon;
                const available = option.available !== false;
                return (
                  <label
                    key={option.id}
                    className={cx(
                      "flex items-start gap-2.5 rounded-lg border p-3 transition",
                      available ? "cursor-pointer" : "cursor-not-allowed opacity-60",
                      payment === option.id ? "border-brand bg-brand/5" : "border-line",
                      available && payment !== option.id && "hover:border-muted",
                    )}
                  >
                    <input
                      type="radio"
                      name="payment"
                      className="mt-0.5"
                      checked={payment === option.id}
                      disabled={!available}
                      onChange={() => setPayment(option.id)}
                    />
                    <span>
                      <span className="flex items-center gap-1.5 text-[12px] font-semibold text-ink">
                        <Icon size={13} /> {option.label}
                      </span>
                      <span className="mt-0.5 block text-[10.5px] text-muted">{option.copy}</span>
                    </span>
                  </label>
                );
              })}
            </div>
            <p className="mt-2.5 flex items-center gap-1.5 text-[10.5px] text-muted">
              <ShieldCheck size={12} className="text-brand" /> Payment details never touch Zippy’s servers. Status is confirmed by the payment provider.
            </p>
          </div>
        </div>

        <div>
          <form onSubmit={placeOrder} className="sticky top-32 space-y-3">
            <div className="rounded-xl border border-line bg-surface p-4">
              <p className="text-[12.5px] font-bold text-ink">Bill summary</p>
              <dl className="mt-2.5 space-y-2 text-[12px]">
                <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd className="text-ink">{inr(subtotal)}</dd></div>
                {savings > 0 ? (
                  <div className="flex justify-between text-success"><dt>You save</dt><dd>−{inr(savings)}</dd></div>
                ) : null}
                <div className="flex justify-between"><dt className="text-muted">Delivery</dt><dd className="text-ink">{subtotal >= 299 ? "Free" : "Calculated at checkout"}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">Taxes</dt><dd className="text-muted">At checkout</dd></div>
                <div className="flex justify-between border-t border-line pt-2 text-[14px] font-bold"><dt>To pay</dt><dd>{inr(subtotal)}</dd></div>
              </dl>
              <Field label="Order note (optional)">
                <input className="field mt-2" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Anything else we should know?" />
              </Field>
              {error ? (
                <p role="alert" className="mt-2 rounded-lg bg-danger/10 px-2.5 py-1.5 text-[11px] text-danger">{error}</p>
              ) : null}
              <button type="submit" className="btn btn-primary mt-3 h-11 w-full" disabled={busy}>
                {busy ? <Spinner size={15} /> : <BadgeCheck size={16} />}
                {busy ? "Placing order…" : `Place order · ${inr(subtotal)}`}
              </button>
              <p className="mt-2 text-center text-[10px] text-muted">
                By placing this order you agree to Zippy’s terms and refund policy.
              </p>
            </div>
            <div className="rounded-xl border border-line bg-elevated p-3.5">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-ink">
                <Truck size={13} className="text-brand" /> Delivered in ~35 minutes
              </p>
              <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
                Stock is reserved the moment you order. If the store can’t fulfil an item, you’ll be notified before
                the delivery is dispatched.
              </p>
            </div>
          </form>
        </div>
      </div>

      <button type="button" onClick={() => navigate("/")} className="mt-4 text-[11px] text-muted hover:text-ink">
        ← Continue shopping
      </button>
    </div>
  );
}
