import { useEffect, useState } from "react";
import { CheckCircle2, ImagePlus, Save, Store } from "lucide-react";
import { api } from "../../lib/api";
import { useApp } from "../../lib/app-context";
import { MerchantPageHeader, StoreStatusBadge } from "../../components/MerchantLayout";
import { Field, Spinner } from "../../components/ui";
import { ProductImage } from "../../components/shop";

const EMPTY = {
  name: "",
  tagline: "",
  description: "",
  category: "",
  category_slug: "",
  logo_url: "",
  banner_url: "",
  phone: "",
  address_line: "",
  city: "",
  state: "",
  pincode: "",
  opens_at: "08:00",
  closes_at: "22:00",
  gst_number: "",
  business_info: "",
  min_order: 0,
  prep_minutes: 12,
  is_accepting_orders: false,
  temporarily_closed: false,
};

export default function MerchantStore() {
  const { notify, config } = useApp();
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState("");
  const [uploading, setUploading] = useState("");

  useEffect(() => {
    api
      .merchantMe()
      .then((data) => {
        const store = data.store;
        setForm({
          ...EMPTY,
          ...store,
          min_order: Number(store.min_order || 0),
          prep_minutes: Number(store.prep_minutes || 12),
          is_accepting_orders: Boolean(store.is_accepting_orders),
          temporarily_closed: Boolean(store.temporarily_closed),
        });
      })
      .catch((error) => notify(error.message, "error"));
  }, [notify]);

  const save = async (event) => {
    event.preventDefault();
    setBusy("save");
    try {
      const { status, email, rating, review_count, commission_rate, is_open, ...payload } = form;
      await api.merchantUpdateStore({
        ...payload,
        min_order: Number(payload.min_order),
        prep_minutes: Number(payload.prep_minutes),
      });
      notify("Store details saved.");
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  };

  const upload = async (event, kind) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploading(kind);
    try {
      const result = await api.merchantUpload(file, kind);
      setForm((current) => ({ ...current, [kind === "banner" ? "banner_url" : "logo_url"]: result.url }));
      notify("Image uploaded.");
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setUploading("");
    }
  };

  if (!form) {
    return (
      <div className="flex justify-center py-14">
        <Spinner size={18} />
      </div>
    );
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <MerchantPageHeader
        title="Store settings"
        description="How your shop appears to customers, and when it takes orders."
        actions={
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy === "save"}>
            {busy === "save" ? <Spinner size={13} /> : <Save size={13} />} Save changes
          </button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[11.5px]">
        <span className="flex items-center gap-2 text-muted">
          <Store size={14} /> Verification status <StoreStatusBadge status={form.status} />
        </span>
        <span className="text-[10.5px] text-muted">Store ID · {config?.environment || "live"}</span>
      </div>

      <section className="rounded-2xl border border-line bg-surface p-4">
        <h2 className="font-display text-[15px] font-bold text-ink">Storefront photos</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <span className="field-label">Logo</span>
            <div className="flex h-28 items-center justify-center overflow-hidden rounded-xl border border-dashed border-line bg-elevated">
              <ProductImage src={form.logo_url} alt="Store logo" />
            </div>
            <label className="btn btn-secondary btn-sm mt-1.5 w-full cursor-pointer">
              <ImagePlus size={12} /> {uploading === "logo" ? "Uploading…" : "Upload logo"}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => upload(event, "logo")} />
            </label>
          </div>
          <div>
            <span className="field-label">Banner</span>
            <div className="flex h-28 items-center justify-center overflow-hidden rounded-xl border border-dashed border-line bg-elevated">
              <ProductImage src={form.banner_url} alt="Store banner" />
            </div>
            <label className="btn btn-secondary btn-sm mt-1.5 w-full cursor-pointer">
              <ImagePlus size={12} /> {uploading === "banner" ? "Uploading…" : "Upload banner"}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => upload(event, "banner")} />
            </label>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-surface p-4">
        <h2 className="font-display text-[15px] font-bold text-ink">Shop details</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Shop name" className="sm:col-span-2">
            <input className="field" required minLength={2} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </Field>
          <Field label="Tagline" className="sm:col-span-2">
            <input className="field" maxLength={160} value={form.tagline} onChange={(event) => setForm({ ...form, tagline: event.target.value })} />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <textarea className="field min-h-[90px]" maxLength={2000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </Field>
          <Field label="Phone">
            <input className="field" maxLength={32} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
          </Field>
          <Field label="Address line">
            <input className="field" maxLength={240} value={form.address_line} onChange={(event) => setForm({ ...form, address_line: event.target.value })} />
          </Field>
          <Field label="City">
            <input className="field" value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} />
          </Field>
          <Field label="State">
            <input className="field" value={form.state} onChange={(event) => setForm({ ...form, state: event.target.value })} />
          </Field>
          <Field label="Pincode">
            <input className="field" maxLength={12} value={form.pincode} onChange={(event) => setForm({ ...form, pincode: event.target.value })} />
          </Field>
          <Field label="GST number">
            <input className="field" maxLength={20} value={form.gst_number} onChange={(event) => setForm({ ...form, gst_number: event.target.value })} />
          </Field>
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-surface p-4">
        <h2 className="font-display text-[15px] font-bold text-ink">Operations</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-4">
          <Field label="Opens">
            <input className="field" type="time" value={form.opens_at} onChange={(event) => setForm({ ...form, opens_at: event.target.value })} />
          </Field>
          <Field label="Closes">
            <input className="field" type="time" value={form.closes_at} onChange={(event) => setForm({ ...form, closes_at: event.target.value })} />
          </Field>
          <Field label="Minimum order (₹)">
            <input className="field" type="number" min={0} value={form.min_order} onChange={(event) => setForm({ ...form, min_order: event.target.value })} />
          </Field>
          <Field label="Packing time (min)">
            <input className="field" type="number" min={1} max={120} value={form.prep_minutes} onChange={(event) => setForm({ ...form, prep_minutes: event.target.value })} />
          </Field>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {[
            ["is_accepting_orders", "Accepting new orders", "Turn off to pause the order queue."],
            ["temporarily_closed", "Temporarily closed", "Shows as closed to customers while you restock."],
          ].map(([key, label, hint]) => (
            <button
              key={key}
              type="button"
              onClick={() => setForm({ ...form, [key]: !form[key] })}
              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-[11.5px] ${form[key] ? "border-brand bg-brand/5" : "border-line"}`}
            >
              <span>
                <span className="block font-semibold text-ink">{label}</span>
                <span className="text-[10px] text-muted">{hint}</span>
              </span>
              {form[key] ? <CheckCircle2 size={16} className="text-brand" /> : <span className="h-4 w-4 rounded-full border border-line" />}
            </button>
          ))}
        </div>
      </section>

      <div className="flex justify-end">
        <button type="submit" className="btn btn-primary" disabled={busy === "save"}>
          {busy === "save" ? <Spinner size={14} /> : <Save size={14} />} Save store settings
        </button>
      </div>
    </form>
  );
}
