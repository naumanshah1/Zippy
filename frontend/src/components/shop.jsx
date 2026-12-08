import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Heart, Minus, Plus, ShoppingBag, Star, Truck } from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { cx, inr } from "../lib/format";
import { Modal } from "./ui";
import { useShop } from "../lib/shop";

/* ------------------------------------------------------------------ wishlist */

const WishlistContext = createContext(null);

export function WishlistProvider({ children }) {
  const { user, notify } = useApp();
  const [ids, setIds] = useState([]);

  useEffect(() => {
    if (!user) {
      setIds([]);
      return;
    }
    api
      .wishlist()
      .then((data) => setIds(data.items.map((item) => item.id)))
      .catch(() => setIds([]));
  }, [user]);

  const toggle = useCallback(
    async (product) => {
      if (!user) {
        notify("Sign in to save products to your wishlist.", "info");
        return;
      }
      const saved = ids.includes(product.id);
      setIds((current) => (saved ? current.filter((id) => id !== product.id) : [...current, product.id]));
      try {
        if (saved) await api.removeWishlist(product.id);
        else await api.addWishlist(product.id);
      } catch (error) {
        setIds((current) => (saved ? [...current, product.id] : current.filter((id) => id !== product.id)));
        notify(error.message, "error");
      }
    },
    [ids, notify, user],
  );

  const value = useMemo(() => ({ ids, toggle, has: (id) => ids.includes(id) }), [ids, toggle]);
  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

export function useWishlist() {
  const ctx = useContext(WishlistContext);
  if (!ctx) throw new Error("useWishlist must be used inside WishlistProvider");
  return ctx;
}

/* ---------------------------------------------------------------- primitives */

export function ProductImage({ src, alt, className = "" }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className={cx("flex h-full w-full items-center justify-center bg-elevated text-muted", className)}>
        <ShoppingBag size={26} strokeWidth={1.4} />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cx("h-full w-full object-cover", className)}
    />
  );
}

export function Rating({ value = 0, count = 0, compact = false }) {
  if (!value) return <span className="text-[11px] text-muted">New in</span>;
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ink">
      <Star size={11} className="fill-warn text-warn" />
      {Number(value).toFixed(1)}
      {!compact && count ? <span className="text-muted">({count})</span> : null}
    </span>
  );
}

export function Price({ price, mrp, size = "md" }) {
  const showMrp = Number(mrp) > Number(price);
  return (
    <span className="flex flex-wrap items-baseline gap-1.5">
      <span className={cx("font-semibold tabular text-ink", size === "lg" ? "text-2xl" : "text-[14px]")}>
        {inr(price)}
      </span>
      {showMrp ? (
        <>
          <span className="price-strike">{inr(mrp)}</span>
          <span className="text-[10.5px] font-bold text-success">
            {Math.round(((Number(mrp) - Number(price)) / Number(mrp)) * 100)}% off
          </span>
        </>
      ) : null}
    </span>
  );
}

export function QuantityStepper({ value, onAdd, onChange, size = "md", disabled = false }) {
  if (!value) {
    return (
      <button
        type="button"
        onClick={onAdd}
        disabled={disabled}
        className={cx(
          "btn btn-primary",
          size === "sm" ? "h-7 px-2.5 text-[11px] !py-0" : "h-9 px-4 text-[12px] !py-0 w-full",
        )}
        aria-label="Add to cart"
      >
        Add
      </button>
    );
  }
  return (
    <div
      className={cx(
        "flex items-center justify-between rounded-lg bg-brand-bg text-brand-ink",
        size === "sm" ? "h-7 w-[74px]" : "h-9 w-full",
      )}
    >
      <button
        type="button"
        onClick={() => onChange(value - 1)}
        className="flex h-full flex-1 items-center justify-center rounded-l-lg transition hover:bg-black/10"
        aria-label="Decrease quantity"
      >
        <Minus size={13} />
      </button>
      <span className="tabular min-w-6 text-center text-[12.5px] font-bold">{value}</span>
      <button
        type="button"
        onClick={() => onChange(value + 1)}
        disabled={disabled}
        className="flex h-full flex-1 items-center justify-center rounded-r-lg transition hover:bg-black/10 disabled:opacity-50"
        aria-label="Increase quantity"
      >
        <Plus size={13} />
      </button>
    </div>
  );
}

/* -------------------------------------------------------------- product card */

export function ProductCard({ product, onQuickView }) {
  const shop = useShop();
  const wishlist = useWishlist();
  const inCart = shop.quantityOf(product.id);
  const soldOut = !product.in_stock;

  return (
    <article className="product-card group flex h-full flex-col">
      <div className="product-media">
        <Link to={`/product/${product.id}`} aria-label={product.name}>
          <ProductImage src={product.image_url} alt={product.name} />
        </Link>
        {product.discount_pct > 0 ? (
          <span className="absolute left-2 top-2 rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-bold text-white">
            {product.discount_pct}% OFF
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => wishlist.toggle(product)}
          className={cx(
            "absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-surface/95 shadow-sm transition",
            wishlist.has(product.id) ? "text-danger" : "text-muted hover:text-ink",
          )}
          aria-label={wishlist.has(product.id) ? "Remove from wishlist" : "Save to wishlist"}
        >
          <Heart size={13} className={wishlist.has(product.id) ? "fill-danger" : ""} />
        </button>
        {soldOut ? (
          <span className="absolute inset-x-2 bottom-2 rounded-md bg-ink/85 py-1 text-center text-[10.5px] font-semibold text-white">
            Out of stock
          </span>
        ) : product.low_stock ? (
          <span className="absolute inset-x-2 bottom-2 rounded-md bg-warn/95 py-1 text-center text-[10.5px] font-semibold text-white">
            Only {product.stock} left
          </span>
        ) : null}
        {onQuickView ? (
          <button
            type="button"
            onClick={() => onQuickView(product)}
            className="absolute inset-x-2 bottom-2 hidden rounded-md bg-surface/95 py-1.5 text-[11px] font-semibold text-ink shadow-sm transition hover:bg-surface group-hover:block"
          >
            Quick view
          </button>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">{product.brand}</p>
        <Link to={`/product/${product.id}`} className="line-clamp-2 text-[13px] font-semibold leading-snug text-ink">
          {product.name}
        </Link>
        <p className="text-[11px] text-muted">{product.unit}</p>
        <div className="flex items-center justify-between gap-1">
          <Rating value={product.rating} count={product.review_count} compact />
          <span className="inline-flex items-center gap-1 text-[10.5px] text-muted">
            <Truck size={11} /> {product.delivery_minutes} min
          </span>
        </div>
        <p className="truncate text-[10.5px] text-muted">{product.store_name}</p>
        <div className="mt-auto flex items-end justify-between gap-2 pt-2">
          <Price price={product.price} mrp={product.mrp} />
          <div className="w-[64px] shrink-0">
            <QuantityStepper
              value={inCart}
              size="sm"
              disabled={soldOut || inCart >= product.stock}
              onAdd={() => shop.add(product)}
              onChange={(next) => shop.setQuantity(product.id, next)}
            />
          </div>
        </div>
      </div>
    </article>
  );
}

export function QuickView({ product, onClose }) {
  const shop = useShop();
  if (!product) return null;
  return (
    <Modal open onClose={onClose} title="Quick view">
      <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
        <div className="overflow-hidden rounded-xl bg-elevated">
          <ProductImage src={product.image_url} alt={product.name} className="aspect-square" />
        </div>
        <div>
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">{product.brand}</p>
          <h3 className="font-display text-lg font-bold text-ink">{product.name}</h3>
          <p className="mt-1 text-[12px] text-muted">
            {product.unit} · {product.store_name}
          </p>
          <div className="mt-2">
            <Price price={product.price} mrp={product.mrp} size="lg" />
          </div>
          <p className="mt-3 line-clamp-3 text-[12px] leading-relaxed text-muted">{product.description}</p>
          <div className="mt-4 flex items-center gap-2">
            <div className="w-32">
              <QuantityStepper
                value={shop.quantityOf(product.id)}
                disabled={!product.in_stock}
                onAdd={() => shop.add(product)}
                onChange={(next) => shop.setQuantity(product.id, next)}
              />
            </div>
            <Link to={`/product/${product.id}`} className="btn btn-secondary">
              Full details
            </Link>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ----------------------------------------------------------------- store card */

export function StoreCard({ store }) {
  return (
    <Link to={`/store/${store.id}`} className="product-card group block">
      <div className="relative h-28 overflow-hidden bg-elevated">
        <ProductImage src={store.banner_url} alt={store.name} className="h-28 w-full transition duration-500 group-hover:scale-105" />
        <span
          className={cx(
            "absolute left-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-bold",
            store.is_open ? "bg-white/95 text-success" : "bg-ink/85 text-white",
          )}
        >
          {store.is_open ? "Open now" : "Closed"}
        </span>
      </div>
      <div className="p-3">
        <div className="flex items-start justify-between gap-2">
          <p className="text-[13px] font-semibold text-ink">{store.name}</p>
          <Rating value={store.rating} compact />
        </div>
        <p className="mt-0.5 line-clamp-1 text-[11px] text-muted">{store.tagline || store.category}</p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted">
          <span className="chip">{store.delivery_minutes} min</span>
          <span className="chip">{inr(store.min_order)}+</span>
          <span className="chip">{store.product_count} items</span>
        </div>
      </div>
    </Link>
  );
}

/* --------------------------------------------------------------------- rails */

export function Rail({ title, subtitle, action, children, className = "" }) {
  return (
    <section className={className}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-[17px] font-bold tracking-tight text-ink sm:text-lg">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-[11.5px] text-muted">{subtitle}</p> : null}
        </div>
        {action}
      </div>
      <div className="rail">{children}</div>
    </section>
  );
}

export function CategoryTile({ category }) {
  return (
    <Link
      to={`/search?category=${encodeURIComponent(category.id)}`}
      className="group flex flex-col items-center gap-2 rounded-2xl border border-line bg-surface p-3 text-center transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-lift"
    >
      <span className="h-16 w-16 overflow-hidden rounded-full bg-elevated sm:h-20 sm:w-20">
        <ProductImage
          src={category.image_url}
          alt={category.name}
          className="transition duration-500 group-hover:scale-110"
        />
      </span>
      <span className="text-[11.5px] font-semibold leading-tight text-ink">{category.name}</span>
    </Link>
  );
}
