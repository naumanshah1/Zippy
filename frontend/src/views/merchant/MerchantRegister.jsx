import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, CheckCircle2, Store } from "lucide-react";
import { ShopBrand } from "../../components/StoreLayout";
import { Field, Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { useApp } from "../../lib/app-context";

const CATEGORIES = [
  { slug: "groceries", name: "Groceries" },
  { slug: "fruits-vegetables", name: "Fruits & Vegetables" },
  { slug: "dairy-bakery", name: "Dairy & Bakery" },
  { slug: "snacks-beverages", name: "Snacks & Beverages" },
  { slug: "household", name: "Household" },
  { slug: "personal-care", name: "Personal Care" },
  { slug: "electronics", name: "Electronics" },
  { slug: "pharmacy", name: "Pharmacy" },
  { slug: "pet-supplies", name: "Pet Supplies" },
  { slug: "stationery", name: "Stationery" },
  { slug: "meals", name: "Meals & Food" },
];

export default function MerchantRegister() {
  const { config, notify, refreshSession } = useApp();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    confirm: "",
    store_name: "",
    category: "Groceries",
    category_slug: "groceries",
    tagline: "",
    description: "",
    address_line: "",
    city: "Bengaluru",
    state: "Karnataka",
    pincode: "",
    zone_id: "indiranagar",
    opens_at: "08:00",
    closes_at: "22:00",
    gst_number: "",
    business_info: "",
    min_order: 99,
    prep_minutes: 12,
  });

  const set = (patch) => setForm((current) => ({ ...current, ...patch }));

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (form.password !== form.confirm) {
      setError("The two passwords don’t match.");
      return;
    }
    setBusy(true);
    try {
      const { confirm, ...payload } = form;
      await api.merchantRegister({ ...payload, phone: payload.phone || "", business_info: payload.business_info || "" });
      await refreshSession();
      notify("Shop submitted. Zippy will review it before it goes live.");
      navigate("/merchant/dashboard", { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4">
          <ShopBrand />
          <Link to="/merchant/login" className="text-[11.5px] font-semibold text-brand">
            Merchant sign in
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-4 py-8">
        <Link to="/" className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted hover:text-ink">
          <ArrowLeft size={12} /> Back to shopping
        </Link>
        <div className="mt-3 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand/10 text-brand">
            <Store size={20} />
          </span>
          <div>
            <h1 className="font-display text-[24px] font-extrabold tracking-tight text-ink">Sell on Zippy</h1>
            <p className="text-[12px] text-muted">List your neighbourhood shop and deliver to customers nearby.</p>
          </div>
        </div>

        <ol className="mt-5 flex flex-wrap gap-2 text-[10.5px] font-semibold">
          {["Shop details", "Owner account", "Review by Zippy", "Go live"].map((step, index) => (
            <li key={step} className="flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-muted">
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-brand/10 text-[9px] font-bold text-brand">
                {index + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>

        <form onSubmit={submit} className="mt-5 space-y-4">
          <section className="rounded-2xl border border-line bg-surface p-4">
            <h2 className="font-display text-[15px] font-bold text-ink">About your shop</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Shop name" className="sm:col-span-2">
                <input className="field" required minLength={2} value={form.store_name} onChange={(event) => set({ store_name: event.target.value })} placeholder="Sharma Fresh Mart" />
              </Field>
              <Field label="Category">
                <select
                  className="field"
                  value={form.category_slug}
                  onChange={(event) => {
                    const found = CATEGORIES.find((row) => row.slug === event.target.value);
                    set({ category_slug: event.target.value, category: found?.name || "Groceries" });
                  }}
                >
                  {CATEGORIES.map((row) => (
                    <option key={row.slug} value={row.slug}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Delivery area">
                <select className="field" value={form.zone_id} onChange={(event) => set({ zone_id: event.target.value })}>
                  {(config?.zones || [{ id: "indiranagar", name: "Indiranagar" }]).map((zone) => (
                    <option key={zone.id} value={zone.id}>
                      {zone.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Tagline" className="sm:col-span-2">
                <input className="field" value={form.tagline} onChange={(event) => set({ tagline: event.target.value })} placeholder="Farm-fresh produce and daily essentials" maxLength={160} />
              </Field>
              <Field label="Store description" className="sm:col-span-2">
                <textarea
                  className="field min-h-[90px]"
                  value={form.description}
                  onChange={(event) => set({ description: event.target.value })}
                  placeholder="What do you sell, and what makes your shop special?"
                  maxLength={2000}
                />
              </Field>
            </div>
          </section>

          <section className="rounded-2xl border border-line bg-surface p-4">
            <h2 className="font-display text-[15px] font-bold text-ink">Pickup address & hours</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Address line" className="sm:col-span-2">
                <input className="field" required minLength={5} value={form.address_line} onChange={(event) => set({ address_line: event.target.value })} placeholder="No. 24, 100 Feet Road" />
              </Field>
              <Field label="City">
                <input className="field" value={form.city} onChange={(event) => set({ city: event.target.value })} />
              </Field>
              <Field label="State">
                <input className="field" value={form.state} onChange={(event) => set({ state: event.target.value })} />
              </Field>
              <Field label="Pincode">
                <input className="field" value={form.pincode} onChange={(event) => set({ pincode: event.target.value })} maxLength={12} />
              </Field>
              <Field label="GST number (optional)">
                <input className="field" value={form.gst_number} onChange={(event) => set({ gst_number: event.target.value })} placeholder="29ABCDE1234F1Z5" maxLength={20} />
              </Field>
              <Field label="Opens at">
                <input className="field" type="time" value={form.opens_at} onChange={(event) => set({ opens_at: event.target.value })} />
              </Field>
              <Field label="Closes at">
                <input className="field" type="time" value={form.closes_at} onChange={(event) => set({ closes_at: event.target.value })} />
              </Field>
              <Field label="Minimum order (₹)">
                <input className="field" type="number" min={0} value={form.min_order} onChange={(event) => set({ min_order: Number(event.target.value) })} />
              </Field>
              <Field label="Average packing time (min)">
                <input className="field" type="number" min={1} max={120} value={form.prep_minutes} onChange={(event) => set({ prep_minutes: Number(event.target.value) })} />
              </Field>
            </div>
          </section>

          <section className="rounded-2xl border border-line bg-surface p-4">
            <h2 className="font-display text-[15px] font-bold text-ink">Owner account</h2>
            <p className="mt-0.5 text-[11px] text-muted">You’ll use this email and password to sign in to the merchant portal.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Your name">
                <input className="field" required minLength={2} value={form.name} onChange={(event) => set({ name: event.target.value })} placeholder="Rohit Sharma" autoComplete="name" />
              </Field>
              <Field label="Phone">
                <input className="field" value={form.phone} onChange={(event) => set({ phone: event.target.value })} placeholder="+91 98860 41221" autoComplete="tel" />
              </Field>
              <Field label="Email" className="sm:col-span-2">
                <input className="field" required type="email" value={form.email} onChange={(event) => set({ email: event.target.value })} placeholder="shop@email.com" autoComplete="email" />
              </Field>
              <Field label="Password">
                <input
                  className="field"
                  required
                  type="password"
                  minLength={10}
                  value={form.password}
                  onChange={(event) => set({ password: event.target.value })}
                  autoComplete="new-password"
                  placeholder="At least 10 characters"
                />
              </Field>
              <Field label="Confirm password">
                <input
                  className="field"
                  required
                  type="password"
                  minLength={10}
                  value={form.confirm}
                  onChange={(event) => set({ confirm: event.target.value })}
                  autoComplete="new-password"
                  placeholder="Repeat the password"
                />
              </Field>
            </div>
            <p className="mt-2 text-[10.5px] text-muted">Use at least 10 characters with a letter and a digit.</p>
          </section>

          {error ? <p className="rounded-lg border border-line bg-[#fdf3ea] px-3 py-2 text-[12px] text-danger">{error}</p> : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex items-center gap-1.5 text-[10.5px] text-muted">
              <CheckCircle2 size={13} className="text-success" /> Your shop stays hidden until Zippy approves it.
            </p>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? <Spinner size={14} /> : <ArrowRight size={14} />} {busy ? "Submitting…" : "Submit my shop"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
