import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ImagePlus, Package, Pencil, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { api } from "../../lib/api";
import { useApp } from "../../lib/app-context";
import { MerchantPageHeader } from "../../components/MerchantLayout";
import { Field, Modal, Skeleton, Spinner } from "../../components/ui";
import { ProductImage } from "../../components/shop";
import { cx, inr } from "../../lib/format";

const EMPTY = {
  id: null,
  name: "",
  brand: "",
  category: "Groceries",
  category_slug: "groceries",
  price: 0,
  mrp: 0,
  unit: "1 unit",
  sku: "",
  prep_time: 5,
  weight_g: 0,
  emoji: "📦",
  description: "",
  image_url: "",
  is_active: true,
  stock: 0,
  low_stock_threshold: 5,
};

export default function MerchantProducts() {
  const { notify } = useApp();
  const [products, setProducts] = useState(null);
  const [summary, setSummary] = useState(null);
  const [categories, setCategories] = useState([]);
  const [query, setQuery] = useState("");
  const [stockFilter, setStockFilter] = useState("");
  const [draft, setDraft] = useState(null);
  const [stockEdit, setStockEdit] = useState(null);
  const [busy, setBusy] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const [productData, inventoryData] = await Promise.all([
        api.merchantProducts({ q: query, stock: stockFilter }),
        api.merchantInventory(),
      ]);
      setProducts(productData.products || []);
      setSummary(inventoryData.summary);
    } catch (error) {
      notify(error.message, "error");
      setProducts([]);
    }
  }, [query, stockFilter, notify]);

  useEffect(() => {
    api.shopCategories().then((data) => setCategories(data.categories || [])).catch(() => {});
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setProducts(null);
      load();
    }, 220);
    return () => window.clearTimeout(timer);
  }, [load]);

  const categoriesList = useMemo(
    () => (categories.length ? categories : [{ id: "groceries", name: "Groceries" }, { id: "dairy-bakery", name: "Dairy & Bakery" }, { id: "snacks-beverages", name: "Snacks & Beverages" }]),
    [categories],
  );

  const save = async (event) => {
    event.preventDefault();
    setBusy("save");
    try {
      const payload = { ...draft, price: Number(draft.price), mrp: Number(draft.mrp || draft.price), stock: Number(draft.stock), low_stock_threshold: Number(draft.low_stock_threshold) };
      if (draft.id) await api.merchantUpdateProduct(draft.id, payload);
      else await api.merchantCreateProduct(payload);
      notify(draft.id ? "Product updated." : "Product added to your shop.");
      setDraft(null);
      await load();
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  };

  const upload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const result = await api.merchantUpload(file, "product");
      setDraft((current) => ({ ...current, image_url: result.url }));
      notify("Photo uploaded.");
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const updateStock = async (event) => {
    event.preventDefault();
    if (!stockEdit) return;
    setBusy(`stock-${stockEdit.product.id}`);
    try {
      await api.merchantStock(stockEdit.product.id, { quantity: Number(stockEdit.quantity) });
      notify("Stock updated and logged.");
      setStockEdit(null);
      await load();
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  };

  const archive = async (product) => {
    if (!window.confirm(`Remove “${product.name}” from your shop? It stays in past orders.`)) return;
    try {
      await api.merchantArchiveProduct(product.id);
      notify("Product archived.");
      await load();
    } catch (error) {
      notify(error.message, "error");
    }
  };

  return (
    <div>
      <MerchantPageHeader
        title="Products"
        description="Your live catalogue. Stock changes are logged, and checkout can never oversell."
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setDraft({ ...EMPTY })}>
            <Plus size={13} /> Add product
          </button>
        }
      />

      {summary ? (
        <div className="mb-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {[
            ["SKUs", summary.skus],
            ["Low stock", summary.low_stock],
            ["Out of stock", summary.out_of_stock],
            ["Inventory value", inr(summary.inventory_value)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-line bg-surface px-3 py-2.5">
              <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-muted">{label}</p>
              <p className="tabular mt-0.5 font-display text-[17px] font-extrabold text-ink">{value}</p>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex h-9 min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-line bg-surface px-3">
          <Search size={14} className="text-muted" />
          <input
            className="w-full bg-transparent text-[12px] text-ink outline-none placeholder:text-muted"
            placeholder="Search your products"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <select className="field !w-auto !py-1.5 text-[11.5px]" value={stockFilter} onChange={(event) => setStockFilter(event.target.value)}>
          <option value="">All stock</option>
          <option value="low">Low stock</option>
          <option value="out">Out of stock</option>
          <option value="in">In stock</option>
        </select>
        <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
          <RefreshCw size={13} />
        </button>
      </div>

      {products === null ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-16 w-full" />
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface py-14 text-center">
          <Package size={22} className="mx-auto text-muted" />
          <p className="mt-2 font-display text-[15px] font-bold text-ink">No products yet</p>
          <p className="mt-0.5 text-[11.5px] text-muted">Add your first item to start receiving orders.</p>
          <button type="button" className="btn btn-primary btn-sm mt-3" onClick={() => setDraft({ ...EMPTY })}>
            <Plus size={13} /> Add product
          </button>
        </div>
      ) : (
        <ul className="space-y-2">
          {products.map((product) => (
            <li key={product.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-2.5">
              <span className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-elevated">
                <ProductImage src={product.image_url} alt={product.name} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5 text-[12.5px] font-semibold text-ink">
                  {product.name}
                  {!product.is_active ? <span className="chip">Archived</span> : null}
                  {product.stock <= 0 ? (
                    <span className="chip chip-danger">Sold out</span>
                  ) : product.stock <= product.low_stock_threshold ? (
                    <span className="chip chip-warn">Low · {product.stock}</span>
                  ) : null}
                </p>
                <p className="text-[10.5px] text-muted">
                  {product.brand || "Unbranded"} · {product.category} · {product.unit}
                </p>
                <p className="tabular mt-0.5 text-[12px] font-semibold text-ink">
                  {inr(product.price)} <span className="text-[10px] font-normal text-muted">· {product.stock} in stock</span>
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setStockEdit({ product, quantity: product.stock })}>
                  Stock
                </button>
                <button
                  type="button"
                  className="icon-btn h-7 w-7"
                  onClick={() =>
                    setDraft({
                      ...EMPTY,
                      ...product,
                      price: Number(product.price),
                      mrp: Number(product.mrp || product.price),
                      low_stock_threshold: product.low_stock_threshold ?? 5,
                    })
                  }
                  aria-label={`Edit ${product.name}`}
                >
                  <Pencil size={13} />
                </button>
                <button type="button" className="icon-btn h-7 w-7 text-danger" onClick={() => archive(product)} aria-label={`Archive ${product.name}`}>
                  <Trash2 size={13} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={Boolean(draft)}
        onClose={() => setDraft(null)}
        title={draft?.id ? "Edit product" : "Add a product"}
        subtitle="Customers see this exactly as you enter it."
        width="max-w-2xl"
      >
        {draft ? (
          <form onSubmit={save} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
              <div>
                <span className="field-label">Photo</span>
                <div className="relative flex h-[120px] items-center justify-center overflow-hidden rounded-xl border border-dashed border-line bg-elevated">
                  {draft.image_url ? (
                    <ProductImage src={draft.image_url} alt="Product" />
                  ) : (
                    <ImagePlus size={20} className="text-muted" />
                  )}
                  {uploading ? (
                    <span className="absolute inset-0 flex items-center justify-center bg-surface/70">
                      <Spinner size={16} />
                    </span>
                  ) : null}
                </div>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={upload} />
                <button type="button" className="btn btn-secondary btn-sm mt-1.5 w-full" onClick={() => fileRef.current?.click()}>
                  {draft.image_url ? "Replace" : "Upload"}
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="Product name" className="sm:col-span-2">
                  <input className="field" required minLength={2} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
                </Field>
                <Field label="Brand">
                  <input className="field" value={draft.brand} onChange={(event) => setDraft({ ...draft, brand: event.target.value })} />
                </Field>
                <Field label="Unit">
                  <input className="field" value={draft.unit} onChange={(event) => setDraft({ ...draft, unit: event.target.value })} placeholder="500 g / 1 L / 6 pcs" />
                </Field>
                <Field label="Category">
                  <select
                    className="field"
                    value={draft.category_slug}
                    onChange={(event) => {
                      const found = categoriesList.find((row) => row.id === event.target.value);
                      setDraft({ ...draft, category_slug: event.target.value, category: found?.name || event.target.value });
                    }}
                  >
                    {categoriesList.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="SKU">
                  <input className="field" value={draft.sku} onChange={(event) => setDraft({ ...draft, sku: event.target.value })} placeholder="Optional" />
                </Field>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-4">
              <Field label="Selling price (₹)">
                <input className="field" type="number" min={1} step="0.5" required value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} />
              </Field>
              <Field label="MRP (₹)">
                <input className="field" type="number" min={0} step="0.5" value={draft.mrp} onChange={(event) => setDraft({ ...draft, mrp: event.target.value })} />
              </Field>
              <Field label="Stock">
                <input className="field" type="number" min={0} value={draft.stock} onChange={(event) => setDraft({ ...draft, stock: event.target.value })} />
              </Field>
              <Field label="Low-stock alert">
                <input className="field" type="number" min={0} value={draft.low_stock_threshold} onChange={(event) => setDraft({ ...draft, low_stock_threshold: event.target.value })} />
              </Field>
            </div>

            <Field label="Description">
              <textarea className="field min-h-[70px]" maxLength={400} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
            </Field>

            <label className="flex items-center gap-2 text-[11.5px] text-muted">
              <input type="checkbox" checked={draft.is_active} onChange={(event) => setDraft({ ...draft, is_active: event.target.checked })} />
              Visible in the storefront
            </label>

            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-secondary" onClick={() => setDraft(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy === "save"}>
                {busy === "save" ? <Spinner size={14} /> : null} {draft.id ? "Save product" : "Add product"}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(stockEdit)}
        onClose={() => setStockEdit(null)}
        title="Update stock"
        subtitle={stockEdit ? `${stockEdit.product.name} · current ${stockEdit.product.stock}` : ""}
      >
        {stockEdit ? (
          <form onSubmit={updateStock} className="space-y-3">
            <Field label="New stock quantity" hint="Every change is recorded in the inventory log.">
              <input
                className="field"
                type="number"
                min={0}
                required
                value={stockEdit.quantity}
                onChange={(event) => setStockEdit({ ...stockEdit, quantity: event.target.value })}
              />
            </Field>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-secondary" onClick={() => setStockEdit(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy.startsWith("stock-")}>
                {busy.startsWith("stock-") ? <Spinner size={14} /> : null} Save stock
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
