import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { MapPin, Store as StoreIcon } from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { useShop } from "../lib/shop";
import { StoreCard } from "../components/shop";
import { Skeleton } from "../components/ui";
import { cx } from "../lib/format";

export default function Stores() {
  const { notify, config } = useApp();
  const shop = useShop();
  const [stores, setStores] = useState(null);
  const [categories, setCategories] = useState([]);
  const [category, setCategory] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    api.shopCategories().then((res) => setCategories(res.categories || [])).catch(() => {});
  }, []);

  useEffect(() => {
    let alive = true;
    setStores(null);
    const timer = window.setTimeout(() => {
      api
        .shopStores({ zone_id: shop.zoneId, category, q, limit: 60 })
        .then((res) => alive && setStores(res.stores || []))
        .catch((err) => {
          if (!alive) return;
          notify(err.message, "error");
          setStores([]);
        });
    }, 200);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [shop.zoneId, category, q, notify]);

  const zone = config?.zones?.find((row) => row.id === shop.zoneId);

  return (
    <div>
      <div className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <p className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.16em] text-brand">
          <MapPin size={12} /> {zone?.name || "Your neighbourhood"}
        </p>
        <h1 className="mt-1.5 font-display text-[24px] font-extrabold tracking-tight text-ink sm:text-[28px]">
          Local shops near you
        </h1>
        <p className="mt-1 max-w-xl text-[12px] leading-relaxed text-muted">
          Every store on Zippy is verified before it goes live. Order from the shops that make your neighbourhood
          worth living in.
        </p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            className="field sm:max-w-sm"
            placeholder="Search shops by name or category"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            aria-label="Search stores"
          />
          <button type="button" onClick={() => { setQ(""); setCategory(""); }} className="btn btn-secondary">
            Reset
          </button>
        </div>
        <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setCategory("")}
            className={cx("nav-pill", !category && "nav-pill-active")}
          >
            All shops
          </button>
          {categories.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => setCategory(row.id)}
              className={cx("nav-pill", category === row.id && "nav-pill-active")}
            >
              {row.name}
            </button>
          ))}
        </div>
      </div>

      {stores === null ? (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <Skeleton key={index} className="h-56" />
          ))}
        </div>
      ) : stores.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-line bg-surface px-6 py-14 text-center">
          <StoreIcon size={24} className="mx-auto text-muted" />
          <p className="mt-2 font-display text-[15px] font-bold text-ink">No shops match that filter</p>
          <p className="mt-1 text-[12px] text-muted">Try another category or clear your search.</p>
        </div>
      ) : (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {stores.map((store) => (
            <StoreCard key={store.id} store={store} />
          ))}
        </div>
      )}

      <div className="mt-8 flex flex-col items-start justify-between gap-3 rounded-2xl border border-line bg-elevated p-5 sm:flex-row sm:items-center">
        <div>
          <p className="font-display text-[15px] font-bold text-ink">Own a shop in the neighbourhood?</p>
          <p className="mt-0.5 text-[11.5px] text-muted">
            Join Zippy, reach more customers and manage orders from one dashboard.
          </p>
        </div>
        <Link to="/merchant/register" className="btn btn-primary">
          Sell on Zippy
        </Link>
      </div>
    </div>
  );
}
