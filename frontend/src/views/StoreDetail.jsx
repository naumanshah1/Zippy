import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ChevronRight, Clock3, MapPin, Phone, ShieldCheck, Star, Truck } from "lucide-react";
import { api } from "../lib/api";
import { ProductCard, ProductImage, QuickView, Rating } from "../components/shop";
import { Skeleton } from "../components/ui";
import { cx, dateTime, inr } from "../lib/format";

export default function StoreDetail() {
  const { id } = useParams();
  const [store, setStore] = useState(null);
  const [products, setProducts] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [error, setError] = useState("");
  const [quick, setQuick] = useState(null);
  const [category, setCategory] = useState("");

  useEffect(() => {
    let alive = true;
    window.scrollTo({ top: 0, behavior: "instant" });
    api
      .shopStore(id)
      .then((storeData) => {
        if (!alive) return;
        setStore(storeData.store);
        setProducts(storeData.products || []);
        setReviews(storeData.reviews || []);
      })
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [id]);

  if (error) {
    return (
      <div className="surface-card mt-8 p-10 text-center">
        <p className="font-display text-lg font-bold text-ink">Store unavailable</p>
        <p className="mt-1 text-[12px] text-muted">{error}</p>
        <Link to="/stores" className="btn btn-primary mt-4">
          Browse other stores
        </Link>
      </div>
    );
  }

  if (!store) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-44 w-full rounded-2xl" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <Skeleton key={index} className="h-56" />
          ))}
        </div>
      </div>
    );
  }

  const categories = [...new Set(products.map((row) => row.category))];
  const visible = category ? products.filter((row) => row.category === category) : products;

  return (
    <div>
      <nav className="flex items-center gap-1 text-[11px] text-muted" aria-label="Breadcrumb">
        <Link to="/" className="hover:text-ink">Home</Link>
        <ChevronRight size={11} />
        <Link to="/stores" className="hover:text-ink">Stores</Link>
        <ChevronRight size={11} />
        <span className="text-ink">{store.name}</span>
      </nav>

      <section className="mt-3 overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="relative h-40 sm:h-52">
          <ProductImage src={store.banner_url} alt={store.name} className="h-full w-full" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-2 p-4">
            <div className="flex items-center gap-3">
              <span className="h-14 w-14 overflow-hidden rounded-xl border-2 border-white/80 bg-surface">
                <ProductImage src={store.logo_url} alt={store.name} />
              </span>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/70">{store.category}</p>
                <h1 className="font-display text-[22px] font-extrabold leading-tight text-white sm:text-[26px]">
                  {store.name}
                </h1>
                <p className="text-[11.5px] text-white/80">{store.tagline}</p>
              </div>
            </div>
            <span
              className={cx(
                "rounded-full px-2.5 py-1 text-[10.5px] font-bold",
                store.is_open ? "bg-white/95 text-success" : "bg-ink/85 text-white",
              )}
            >
              {store.is_open ? "Open now" : "Closed"}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 text-[11px] text-muted">
          <span className="flex items-center gap-1.5"><Star size={12} className="fill-warn text-warn" /> {store.rating} ({store.review_count} reviews)</span>
          <span className="flex items-center gap-1.5"><Truck size={12} /> ~{store.delivery_minutes} min delivery</span>
          <span className="flex items-center gap-1.5"><Clock3 size={12} /> {store.opens_at} – {store.closes_at}</span>
          <span className="flex items-center gap-1.5"><MapPin size={12} /> {store.address}</span>
          {store.phone ? (
            <a href={`tel:${store.phone}`} className="flex items-center gap-1.5 hover:text-ink">
              <Phone size={12} /> {store.phone}
            </a>
          ) : null}
          <span className="chip chip-brand ml-auto">Min order {inr(store.min_order)}</span>
        </div>
      </section>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_280px]">
        <div>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            <button type="button" onClick={() => setCategory("")} className={cx("nav-pill", !category && "nav-pill-active")}>
              All items ({products.length})
            </button>
            {categories.map((row) => (
              <button
                key={row}
                type="button"
                onClick={() => setCategory(row)}
                className={cx("nav-pill", category === row && "nav-pill-active")}
              >
                {row}
              </button>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {visible.map((product) => (
              <ProductCard key={product.id} product={product} onQuickView={setQuick} />
            ))}
          </div>
          {visible.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-line bg-surface py-10 text-center text-[12px] text-muted">
              No products in this category right now.
            </p>
          ) : null}
        </div>

        <aside className="space-y-3">
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="text-[12.5px] font-bold text-ink">About {store.name}</p>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">{store.description}</p>
            <dl className="mt-3 space-y-1.5 text-[11px]">
              {[
                ["Category", store.category],
                ["Delivery time", `~${store.delivery_minutes} minutes`],
                ["Minimum order", inr(store.min_order)],
                ["Preparation", `${store.prep_minutes} minutes`],
                ["Location", store.city],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-2 border-b border-line/60 pb-1.5 last:border-0">
                  <dt className="text-muted">{label}</dt>
                  <dd className="font-medium text-ink">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-3 flex items-start gap-1.5 rounded-lg bg-elevated p-2.5">
              <ShieldCheck size={13} className="mt-0.5 shrink-0 text-brand" />
              <p className="text-[10.5px] leading-relaxed text-muted">
                Store details verified by Zippy. Payments are protected until delivery is confirmed.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="text-[12.5px] font-bold text-ink">Customer reviews</p>
            {reviews.length === 0 ? (
              <p className="mt-2 text-[11px] leading-relaxed text-muted">
                No store reviews yet — reviews appear after a delivered order.
              </p>
            ) : (
              <ul className="mt-2 space-y-2.5">
                {reviews.slice(0, 5).map((row) => (
                  <li key={row.id} className="border-b border-line/60 pb-2 last:border-0">
                    <div className="flex items-center justify-between">
                      <p className="text-[11.5px] font-semibold text-ink">{row.author}</p>
                      <Rating value={row.rating} compact />
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted">{row.comment}</p>
                    <p className="mt-0.5 text-[9.5px] text-muted">{dateTime(row.created_at)}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      <QuickView product={quick} onClose={() => setQuick(null)} />
    </div>
  );
}
