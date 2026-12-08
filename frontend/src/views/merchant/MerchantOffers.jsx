import { useCallback, useEffect, useState } from "react";
import { BadgePercent, Pause, Pencil, Plus, Play } from "lucide-react";
import { api } from "../../lib/api";
import { useApp } from "../../lib/app-context";
import { MerchantPageHeader } from "../../components/MerchantLayout";
import { Field, Modal, Spinner } from "../../components/ui";
import { cx, dateTime, inr } from "../../lib/format";

const EMPTY = {
  title: "",
  code: "",
  discount_type: "percent",
  value: 10,
  min_order: 0,
  product_id: "",
  starts_at: "",
  ends_at: "",
  is_active: true,
};

export default function MerchantOffers() {
  const { notify } = useApp();
  const [offers, setOffers] = useState([]);
  const [products, setProducts] = useState([]);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [offerData, productData] = await Promise.all([api.merchantOffers(), api.merchantProducts({})]);
      setOffers(offerData.offers || []);
      setProducts(productData.products || []);
    } catch (error) {
      notify(error.message, "error");
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const payload = {
        title: draft.title,
        code: draft.code || "",
        discount_type: draft.discount_type,
        value: Number(draft.value),
        min_order: Number(draft.min_order || 0),
        product_id: draft.product_id || null,
        starts_at: draft.starts_at ? new Date(draft.starts_at).toISOString() : null,
        ends_at: draft.ends_at ? new Date(draft.ends_at).toISOString() : null,
        is_active: draft.is_active,
      };
      if (draft.id) await api.merchantUpdateOffer(draft.id, payload);
      else await api.merchantCreateOffer(payload);
      notify("Offer saved.");
      setDraft(null);
      await load();
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (offer) => {
    try {
      await api.merchantUpdateOffer(offer.id, {
        title: offer.title,
        code: offer.code,
        discount_type: offer.discount_type,
        value: offer.value,
        min_order: offer.min_order,
        product_id: offer.product_id,
        starts_at: offer.starts_at,
        ends_at: offer.ends_at,
        is_active: !offer.is_active,
      });
      notify(offer.is_active ? "Offer paused." : "Offer live again.");
      await load();
    } catch (error) {
      notify(error.message, "error");
    }
  };

  return (
    <div>
      <MerchantPageHeader
        title="Offers"
        description="Discounts are validated and applied on the server — customers can’t fake a promotion."
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setDraft({ ...EMPTY })}>
            <Plus size={13} /> New offer
          </button>
        }
      />

      {offers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface py-14 text-center">
          <BadgePercent size={22} className="mx-auto text-muted" />
          <p className="mt-2 font-display text-[15px] font-bold text-ink">No offers yet</p>
          <p className="mt-0.5 text-[11.5px] text-muted">A small discount on a quiet day brings neighbours back.</p>
          <button type="button" className="btn btn-primary btn-sm mt-3" onClick={() => setDraft({ ...EMPTY })}>
            <Plus size={13} /> Create an offer
          </button>
        </div>
      ) : (
        <ul className="space-y-2">
          {offers.map((offer) => (
            <li key={offer.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 py-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-ink">
                  {offer.title}
                  {offer.expired ? <span className="chip chip-danger">Expired</span> : offer.is_active ? <span className="chip chip-success">Live</span> : <span className="chip">Paused</span>}
                  {offer.code ? <span className="chip chip-brand font-mono">{offer.code}</span> : null}
                </p>
                <p className="mt-0.5 text-[11px] text-muted">
                  {offer.discount_type === "percent" ? `${offer.value}% off` : `${inr(offer.value)} off`}
                  {offer.min_order ? ` on orders over ${inr(offer.min_order)}` : ""}
                  {offer.product_id ? ` · ${products.find((row) => row.id === offer.product_id)?.name || offer.product_id}` : " · whole store"}
                </p>
                <p className="text-[10px] text-muted">
                  {offer.ends_at ? `Ends ${dateTime(offer.ends_at)}` : "No end date"}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggle(offer)}>
                  {offer.is_active ? <Pause size={12} /> : <Play size={12} />} {offer.is_active ? "Pause" : "Resume"}
                </button>
                <button
                  type="button"
                  className="icon-btn h-7 w-7"
                  onClick={() =>
                    setDraft({
                      ...EMPTY,
                      ...offer,
                      product_id: offer.product_id || "",
                      starts_at: offer.starts_at ? offer.starts_at.slice(0, 16) : "",
                      ends_at: offer.ends_at ? offer.ends_at.slice(0, 16) : "",
                    })
                  }
                  aria-label={`Edit ${offer.title}`}
                >
                  <Pencil size={13} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal open={Boolean(draft)} onClose={() => setDraft(null)} title={draft?.id ? "Edit offer" : "Create an offer"}>
        {draft ? (
          <form onSubmit={save} className="space-y-3">
            <Field label="Offer title">
              <input className="field" required minLength={2} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder="Midweek grocery saver" />
            </Field>
            <div className="grid gap-2 sm:grid-cols-3">
              <Field label="Discount type">
                <select className="field" value={draft.discount_type} onChange={(event) => setDraft({ ...draft, discount_type: event.target.value })}>
                  <option value="percent">Percent</option>
                  <option value="fixed">Fixed ₹</option>
                </select>
              </Field>
              <Field label={draft.discount_type === "percent" ? "Percent off" : "Amount off (₹)"}>
                <input className="field" type="number" min={1} max={draft.discount_type === "percent" ? 90 : 10000} required value={draft.value} onChange={(event) => setDraft({ ...draft, value: event.target.value })} />
              </Field>
              <Field label="Minimum order (₹)">
                <input className="field" type="number" min={0} value={draft.min_order} onChange={(event) => setDraft({ ...draft, min_order: event.target.value })} />
              </Field>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Promo code (optional)" hint="Customers can type this at checkout.">
                <input className="field font-mono uppercase" maxLength={40} value={draft.code} onChange={(event) => setDraft({ ...draft, code: event.target.value.toUpperCase() })} />
              </Field>
              <Field label="Applies to">
                <select className="field" value={draft.product_id} onChange={(event) => setDraft({ ...draft, product_id: event.target.value })}>
                  <option value="">Whole store</option>
                  {products.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Starts">
                <input className="field" type="datetime-local" value={draft.starts_at} onChange={(event) => setDraft({ ...draft, starts_at: event.target.value })} />
              </Field>
              <Field label="Ends">
                <input className="field" type="datetime-local" value={draft.ends_at} onChange={(event) => setDraft({ ...draft, ends_at: event.target.value })} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-[11.5px] text-muted">
              <input type="checkbox" checked={draft.is_active} onChange={(event) => setDraft({ ...draft, is_active: event.target.checked })} />
              Live for customers
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-secondary" onClick={() => setDraft(null)}>
                Cancel
              </button>
              <button type="submit" className={cx("btn btn-primary")} disabled={busy}>
                {busy ? <Spinner size={14} /> : null} Save offer
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
