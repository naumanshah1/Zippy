import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlertCircle,
  ChevronRight,
  Clock3,
  Heart,
  Minus,
  Plus,
  RefreshCcw,
  ShieldCheck,
  ShoppingBag,
  Star,
  Store as StoreIcon,
  Truck,
} from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { useShop } from "../lib/shop";
import { useWishlist, ProductImage, ProductCard, Price, Rating } from "../components/shop";
import { Skeleton } from "../components/ui";
import { cx, dateTime, inr } from "../lib/format";

export default function ProductDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, notify } = useApp();
  const shop = useShop();
  const wishlist = useWishlist();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [review, setReview] = useState({ rating: 5, comment: "", order_code: "" });
  const [reviewBusy, setReviewBusy] = useState(false);
  const [myOrders, setMyOrders] = useState([]);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError("");
    window.scrollTo({ top: 0, behavior: "instant" });
    api
      .shopProduct(id)
      .then((res) => alive && setData(res))
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => {
    if (!user) return;
    api
      .myOrders({ limit: 20 })
      .then((res) =>
        setMyOrders(res.orders.filter((order) => order.items?.some((item) => item.product_id === id))),
      )
      .catch(() => {});
  }, [user, id]);

  if (error) {
    return (
      <div className="surface-card mt-8 p-10 text-center">
        <AlertCircle size={26} className="mx-auto text-muted" />
        <p className="mt-2 font-display text-lg font-bold text-ink">Product unavailable</p>
        <p className="mt-1 text-[12px] text-muted">{error}</p>
        <Link to="/search" className="btn btn-primary mt-4">
          Browse other products
        </Link>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_1.1fr]">
        <Skeleton className="aspect-square w-full rounded-2xl" />
        <div className="space-y-3">
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-10 w-40" />
        </div>
      </div>
    );
  }

  const { product, store, related, reviews } = data;
  const inCart = shop.quantityOf(product.id);
  const completedOrders = myOrders.filter((order) => order.status === "COMPLETED");
  const distribution = [5, 4, 3, 2, 1].map((star) => ({
    star,
    count: reviews.filter((row) => row.rating === star).length,
  }));

  const addToCart = () => {
    for (let index = 0; index < quantity; index += 1) shop.add(product);
  };

  const submitReview = async (event) => {
    event.preventDefault();
    if (!user) {
      navigate(`/login?next=/product/${id}`);
      return;
    }
    setReviewBusy(true);
    try {
      await api.createReview({
        order_code: review.order_code || completedOrders[0]?.code,
        rating: Number(review.rating),
        comment: review.comment,
        product_id: product.id,
      });
      notify("Thanks — your review is live.");
      setReview({ rating: 5, comment: "", order_code: "" });
      const fresh = await api.shopProduct(id);
      setData(fresh);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setReviewBusy(false);
    }
  };

  return (
    <div>
      <nav className="flex flex-wrap items-center gap-1 text-[11px] text-muted" aria-label="Breadcrumb">
        <Link to="/" className="hover:text-ink">Home</Link>
        <ChevronRight size={11} />
        <Link to={`/search?category=${product.category_slug}`} className="hover:text-ink">{product.category}</Link>
        <ChevronRight size={11} />
        <span className="text-ink">{product.name}</span>
      </nav>

      <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,0.95fr)_1.05fr]">
        <div>
          <div className="relative overflow-hidden rounded-2xl border border-line bg-surface">
            <ProductImage src={product.image_url} alt={product.name} className="aspect-square" />
            {product.discount_pct > 0 ? (
              <span className="absolute left-3 top-3 rounded-md bg-accent px-2 py-1 text-[11px] font-bold text-white">
                {product.discount_pct}% OFF
              </span>
            ) : null}
          </div>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {[product.image_url, store?.banner_url, `/images/catalog/${product.category_slug}.jpg`].filter(Boolean).slice(0, 4).map((src, index) => (
              <div key={`${src}-${index}`} className="overflow-hidden rounded-lg border border-line bg-surface">
                <ProductImage src={src} alt="" className="aspect-square" />
              </div>
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-brand">{product.brand}</p>
              <h1 className="mt-1 font-display text-[24px] font-extrabold leading-tight tracking-tight text-ink sm:text-[28px]">
                {product.name}
              </h1>
              <p className="mt-1 text-[12px] text-muted">
                {product.unit} · Sold by{" "}
                <Link to={`/store/${store?.id}`} className="font-semibold text-brand hover:underline">
                  {store?.name}
                </Link>
              </p>
            </div>
            <button
              type="button"
              onClick={() => wishlist.toggle(product)}
              className={cx("icon-btn", wishlist.has(product.id) && "!text-danger")}
              aria-label="Save to wishlist"
            >
              <Heart size={16} className={wishlist.has(product.id) ? "fill-danger" : ""} />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Rating value={product.rating} count={product.review_count} />
            <span className="h-3 w-px bg-line" />
            <span className={cx("text-[11px] font-semibold", product.in_stock ? "text-success" : "text-danger")}>
              {product.in_stock ? `In stock${product.low_stock ? ` · only ${product.stock} left` : ""}` : "Out of stock"}
            </span>
          </div>

          <div className="mt-4 rounded-xl border border-line bg-surface p-4">
            <Price price={product.price} mrp={product.mrp} size="lg" />
            <p className="mt-1 text-[10.5px] text-muted">Inclusive of all taxes</p>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <div className="flex h-10 items-center rounded-lg border border-line">
                <button
                  type="button"
                  onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                  className="flex h-full w-9 items-center justify-center text-muted hover:text-ink"
                  aria-label="Decrease quantity"
                >
                  <Minus size={14} />
                </button>
                <span className="tabular w-8 text-center text-[13px] font-semibold text-ink">{quantity}</span>
                <button
                  type="button"
                  onClick={() => setQuantity((value) => Math.min(product.stock || 1, value + 1))}
                  className="flex h-full w-9 items-center justify-center text-muted hover:text-ink"
                  aria-label="Increase quantity"
                >
                  <Plus size={14} />
                </button>
              </div>
              <button
                type="button"
                onClick={addToCart}
                disabled={!product.in_stock}
                className="btn btn-primary h-10 flex-1"
              >
                <ShoppingBag size={15} /> Add to cart {inCart ? `(${inCart} in basket)` : ""}
              </button>
              <button
                type="button"
                disabled={!product.in_stock}
                onClick={() => {
                  addToCart();
                  navigate("/cart");
                }}
                className="btn btn-secondary h-10"
              >
                Buy now
              </button>
            </div>

            <div className="mt-4 grid gap-2 border-t border-line pt-3 sm:grid-cols-3">
              <span className="flex items-center gap-1.5 text-[11px] text-muted">
                <Truck size={13} className="text-brand" /> Delivery in ~{product.delivery_minutes} min
              </span>
              <span className="flex items-center gap-1.5 text-[11px] text-muted">
                <ShieldCheck size={13} className="text-brand" /> Secure checkout
              </span>
              <span className="flex items-center gap-1.5 text-[11px] text-muted">
                <RefreshCcw size={13} className="text-brand" /> Easy replacements
              </span>
            </div>
          </div>

          {store ? (
            <Link
              to={`/store/${store.id}`}
              className="mt-3 flex items-center gap-3 rounded-xl border border-line bg-surface p-3 transition hover:border-brand/40"
            >
              <span className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-elevated">
                <ProductImage src={store.logo_url} alt={store.name} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
                  <StoreIcon size={12} className="text-brand" /> {store.name}
                </p>
                <p className="truncate text-[11px] text-muted">{store.address}</p>
                <p className="mt-0.5 flex items-center gap-2 text-[10.5px] text-muted">
                  <span className={store.is_open ? "text-success" : "text-danger"}>
                    {store.is_open ? "Open now" : "Closed"}
                  </span>
                  · {store.delivery_minutes} min · Min {inr(store.min_order)}
                </p>
              </div>
              <ChevronRight size={15} className="text-muted" />
            </Link>
          ) : null}

          <div className="mt-5">
            <h2 className="text-[13px] font-bold text-ink">About this product</h2>
            <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{product.description}</p>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border border-line bg-surface p-3.5 text-[11.5px]">
              {[
                ["Brand", product.brand],
                ["Net quantity", product.unit],
                ["Category", product.category],
                ["SKU", product.sku || "—"],
                ["Sold by", store?.name || "Zippy"],
                ["Store hours", store ? `${store.opens_at} – ${store.closes_at}` : "—"],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-2 border-b border-line/60 pb-1.5 last:border-0">
                  <dt className="text-muted">{label}</dt>
                  <dd className="text-right font-medium text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>

      <section className="mt-9">
        <div className="flex items-end justify-between gap-3">
          <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Ratings &amp; reviews</h2>
          <span className="text-[11px] text-muted">{reviews.length} recent reviews</span>
        </div>
        <div className="mt-3 grid gap-4 lg:grid-cols-[260px_1fr]">
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-end gap-2">
              <span className="font-display text-[34px] font-extrabold leading-none text-ink">
                {Number(product.rating || 0).toFixed(1)}
              </span>
              <div className="pb-1">
                <div className="flex items-center gap-0.5 text-warn">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star key={star} size={12} className={star <= Math.round(product.rating) ? "fill-warn" : "text-line"} />
                  ))}
                </div>
                <p className="mt-0.5 text-[10.5px] text-muted">{product.review_count} ratings</p>
              </div>
            </div>
            <div className="mt-3 space-y-1.5">
              {distribution.map((row) => (
                <div key={row.star} className="flex items-center gap-2 text-[10.5px] text-muted">
                  <span className="w-3">{row.star}</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-elevated">
                    <div
                      className="h-full rounded-full bg-warn"
                      style={{ width: `${reviews.length ? (row.count / reviews.length) * 100 : 0}%` }}
                    />
                  </div>
                  <span className="w-4 text-right">{row.count}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            {reviews.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line bg-surface px-4 py-8 text-center text-[12px] text-muted">
                No reviews yet. Be the first to review after your order is delivered.
              </p>
            ) : (
              <ul className="space-y-2">
                {reviews.map((row) => (
                  <li key={row.id} className="rounded-xl border border-line bg-surface p-3.5">
                    <div className="flex items-center justify-between">
                      <p className="text-[12px] font-semibold text-ink">{row.author}</p>
                      <span className="flex items-center gap-0.5 text-warn">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Star key={star} size={11} className={star <= row.rating ? "fill-warn" : "text-line"} />
                        ))}
                      </span>
                    </div>
                    <p className="mt-1 text-[12px] leading-relaxed text-muted">{row.comment}</p>
                    <p className="mt-1 text-[10px] text-muted">{dateTime(row.created_at)}</p>
                    {row.merchant_reply ? (
                      <div className="mt-2 rounded-lg bg-elevated p-2.5">
                        <p className="text-[10.5px] font-semibold text-brand">Reply from the store</p>
                        <p className="mt-0.5 text-[11.5px] text-muted">{row.merchant_reply}</p>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}

            <form onSubmit={submitReview} className="rounded-xl border border-line bg-surface p-4">
              <p className="text-[12.5px] font-semibold text-ink">Write a review</p>
              <p className="mt-0.5 text-[10.5px] text-muted">
                Only verified buyers can review, after delivery is complete.
              </p>
              {user && completedOrders.length > 0 ? (
                <>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <select
                      className="field !w-auto"
                      value={review.order_code || completedOrders[0]?.code}
                      onChange={(event) => setReview({ ...review, order_code: event.target.value })}
                    >
                      {completedOrders.map((order) => (
                        <option key={order.code} value={order.code}>
                          Order {order.code}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setReview({ ...review, rating: star })}
                          aria-label={`${star} star`}
                          className="p-0.5"
                        >
                          <Star
                            size={17}
                            className={star <= review.rating ? "fill-warn text-warn" : "text-line"}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    className="field mt-2"
                    rows={3}
                    maxLength={600}
                    required
                    minLength={4}
                    placeholder="How was the quality, packaging and freshness?"
                    value={review.comment}
                    onChange={(event) => setReview({ ...review, comment: event.target.value })}
                  />
                  <button type="submit" className="btn btn-primary btn-sm mt-2" disabled={reviewBusy}>
                    {reviewBusy ? "Posting…" : "Post review"}
                  </button>
                </>
              ) : (
                <p className="mt-2 rounded-lg bg-elevated px-3 py-2 text-[11px] text-muted">
                  {user
                    ? "Reviews unlock once one of your orders containing this product is delivered."
                    : "Sign in to review products you’ve bought."}
                </p>
              )}
            </form>
          </div>
        </div>
      </section>

      {related.length ? (
        <section className="mt-9">
          <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">More from {store?.name}</h2>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            {related.slice(0, 5).map((row) => (
              <ProductCard key={row.id} product={row} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
