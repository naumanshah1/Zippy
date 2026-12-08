import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Filter, SlidersHorizontal, X } from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { useShop } from "../lib/shop";
import { ProductCard, QuickView } from "../components/shop";
import { Skeleton } from "../components/ui";
import { cx, inr } from "../lib/format";

const SORTS = [
  { value: "popular", label: "Popularity" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
  { value: "discount", label: "Biggest discount" },
  { value: "newest", label: "Newest first" },
];

const PRICE_BANDS = [
  { label: "Under ₹50", min: 0, max: 50 },
  { label: "₹50 – ₹150", min: 50, max: 150 },
  { label: "₹150 – ₹400", min: 150, max: 400 },
  { label: "₹400+", min: 400, max: "" },
];

const LIMIT = 12;

export default function Search() {
  const { notify } = useApp();
  const shop = useShop();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [categories, setCategories] = useState([]);
  const [stores, setStores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [quick, setQuick] = useState(null);
  const [showFilters, setShowFilters] = useState(false);

  const q = params.get("q") || "";
  const category = params.get("category") || "";
  const brand = params.get("brand") || "";
  const storeId = params.get("store_id") || "";
  const sort = params.get("sort") || "popular";
  const page = Math.max(1, Number(params.get("page") || 1));
  const minPrice = params.get("min_price") || "";
  const maxPrice = params.get("max_price") || "";

  const update = useCallback(
    (patch, resetPage = true) => {
      const next = new URLSearchParams(params);
      Object.entries(patch).forEach(([key, value]) => {
        if (value === "" || value === null || value === undefined) next.delete(key);
        else next.set(key, value);
      });
      if (resetPage && !("page" in patch)) next.delete("page");
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  useEffect(() => {
    api.shopCategories().then((res) => setCategories(res.categories || [])).catch(() => {});
    api.shopStores({ limit: 60 }).then((res) => setStores(res.stores || [])).catch(() => {});
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .shopProducts({
        q,
        category,
        brand,
        store_id: storeId,
        sort,
        min_price: minPrice,
        max_price: maxPrice,
        limit: LIMIT,
        offset: (page - 1) * LIMIT,
      })
      .then((res) => alive && setData(res))
      .catch((err) => {
        if (!alive) return;
        notify(err.message, "error");
        setData({ products: [], total: 0, brands: [] });
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [q, category, brand, storeId, sort, minPrice, maxPrice, page, notify]);

  useEffect(() => {
    if (q) shop.rememberSearch(q);
  }, [q, shop]);

  const pages = data ? Math.max(1, Math.ceil(data.total / LIMIT)) : 1;
  const activeCategory = categories.find((row) => row.id === category);
  const activeStore = stores.find((row) => row.id === storeId);
  const brands = data?.brands || [];
  const priceLabel = useMemo(() => {
    const band = PRICE_BANDS.find((row) => String(row.min) === minPrice && String(row.max) === maxPrice);
    return band?.label || (minPrice || maxPrice ? `${inr(minPrice || 0)} – ${maxPrice ? inr(maxPrice) : "any"}` : "");
  }, [minPrice, maxPrice]);

  const FilterPanel = (
    <div className="space-y-5">
      <div>
        <p className="mb-2 text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted">Category</p>
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => update({ category: "" })}
            className={cx(
              "block w-full rounded-lg px-2.5 py-1.5 text-left text-[12px]",
              !category ? "bg-brand/10 font-semibold text-brand" : "text-muted hover:bg-elevated hover:text-ink",
            )}
          >
            All categories
          </button>
          {categories.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => update({ category: row.id })}
              className={cx(
                "block w-full rounded-lg px-2.5 py-1.5 text-left text-[12px]",
                category === row.id
                  ? "bg-brand/10 font-semibold text-brand"
                  : "text-muted hover:bg-elevated hover:text-ink",
              )}
            >
              {row.name}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-2 text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted">Price</p>
        <div className="space-y-1">
          {PRICE_BANDS.map((band) => {
            const active = String(band.min) === minPrice && String(band.max) === maxPrice;
            return (
              <button
                key={band.label}
                type="button"
                onClick={() =>
                  active
                    ? update({ min_price: "", max_price: "" })
                    : update({ min_price: band.min, max_price: band.max })
                }
                className={cx(
                  "block w-full rounded-lg px-2.5 py-1.5 text-left text-[12px]",
                  active ? "bg-brand/10 font-semibold text-brand" : "text-muted hover:bg-elevated hover:text-ink",
                )}
              >
                {band.label}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <p className="mb-2 text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted">Brand</p>
        <div className="max-h-48 space-y-1 overflow-y-auto">
          {brands.map((row) => (
            <button
              key={row}
              type="button"
              onClick={() => update({ brand: brand === row ? "" : row })}
              className={cx(
                "block w-full rounded-lg px-2.5 py-1.5 text-left text-[12px]",
                brand === row ? "bg-brand/10 font-semibold text-brand" : "text-muted hover:bg-elevated hover:text-ink",
              )}
            >
              {row}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-2 text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted">Store</p>
        <select className="field" value={storeId} onChange={(event) => update({ store_id: event.target.value })}>
          <option value="">All stores</option>
          {stores.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-brand">
            {activeStore ? activeStore.name : activeCategory ? activeCategory.name : "All products"}
          </p>
          <h1 className="mt-1 font-display text-[22px] font-extrabold tracking-tight text-ink sm:text-2xl">
            {q ? `Results for “${q}”` : activeStore ? `Shop ${activeStore.name}` : "Everything in your neighbourhood"}
          </h1>
          <p className="mt-1 text-[12px] text-muted">
            {loading ? "Loading products…" : `${data?.total ?? 0} products from verified local stores`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setShowFilters(true)} className="btn btn-secondary lg:hidden">
            <Filter size={14} /> Filters
          </button>
          <label className="flex items-center gap-2 text-[11px] text-muted">
            <SlidersHorizontal size={13} />
            <select className="field !w-auto !py-1.5" value={sort} onChange={(event) => update({ sort: event.target.value })}>
              {SORTS.map((row) => (
                <option key={row.value} value={row.value}>
                  {row.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {(category || brand || storeId || minPrice || maxPrice || q) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {q ? <Chip label={`“${q}”`} onClear={() => update({ q: "" })} /> : null}
          {category ? <Chip label={activeCategory?.name || category} onClear={() => update({ category: "" })} /> : null}
          {brand ? <Chip label={brand} onClear={() => update({ brand: "" })} /> : null}
          {storeId ? <Chip label={activeStore?.name || storeId} onClear={() => update({ store_id: "" })} /> : null}
          {priceLabel ? <Chip label={priceLabel} onClear={() => update({ min_price: "", max_price: "" })} /> : null}
          <button
            type="button"
            onClick={() => setParams(new URLSearchParams(), { replace: true })}
            className="text-[11px] font-semibold text-brand hover:underline"
          >
            Clear all
          </button>
        </div>
      )}

      <div className="mt-4 grid gap-5 lg:grid-cols-[210px_1fr]">
        <aside className="hidden lg:block">
          <div className="sticky top-32 rounded-xl border border-line bg-surface p-4">{FilterPanel}</div>
        </aside>

        <div>
          {loading ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: 8 }).map((_, index) => (
                <Skeleton key={index} className="h-64" />
              ))}
            </div>
          ) : data?.products?.length ? (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {data.products.map((product) => (
                  <ProductCard key={product.id} product={product} onQuickView={setQuick} />
                ))}
              </div>
              {pages > 1 ? (
                <div className="mt-6 flex items-center justify-center gap-1.5">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={page === 1}
                    onClick={() => update({ page: page - 1 }, false)}
                  >
                    Previous
                  </button>
                  {Array.from({ length: Math.min(5, pages) }).map((_, index) => {
                    const start = Math.max(1, Math.min(page - 2, pages - 4));
                    const value = start + index;
                    if (value > pages) return null;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => update({ page: value }, false)}
                        className={cx(
                          "h-8 w-8 rounded-lg text-[12px] font-semibold",
                          value === page ? "bg-brand text-brand-ink" : "border border-line text-muted hover:text-ink",
                        )}
                      >
                        {value}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={page === pages}
                    onClick={() => update({ page: page + 1 }, false)}
                  >
                    Next
                  </button>
                </div>
              ) : null}
            </>
          ) : (
            <div className="rounded-xl border border-dashed border-line bg-surface px-6 py-14 text-center">
              <p className="font-display text-[15px] font-bold text-ink">No matching products</p>
              <p className="mx-auto mt-1 max-w-sm text-[12px] text-muted">
                Try a different search term, widen the price range, or browse another category.
              </p>
              <Link to="/stores" className="btn btn-primary btn-sm mt-4">
                Browse stores
              </Link>
            </div>
          )}
        </div>
      </div>

      {showFilters ? (
        <div className="fixed inset-0 z-[70] lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setShowFilters(false)} aria-hidden="true" />
          <div className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-2xl bg-surface p-5">
            <div className="mb-4 flex items-center justify-between">
              <p className="font-display text-[15px] font-bold text-ink">Filters</p>
              <button type="button" onClick={() => setShowFilters(false)} className="icon-btn" aria-label="Close filters">
                <X size={15} />
              </button>
            </div>
            {FilterPanel}
            <button type="button" onClick={() => setShowFilters(false)} className="btn btn-primary mt-5 w-full">
              Show {data?.total ?? 0} products
            </button>
          </div>
        </div>
      ) : null}

      <QuickView product={quick} onClose={() => setQuick(null)} />
    </div>
  );
}

function Chip({ label, onClear }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink">
      {label}
      <button type="button" onClick={onClear} aria-label={`Remove ${label}`} className="text-muted hover:text-danger">
        <X size={11} />
      </button>
    </span>
  );
}
