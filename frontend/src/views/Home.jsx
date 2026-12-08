import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  BadgeCheck,
  Clock3,
  Headphones,
  Leaf,
  MapPin,
  PackageCheck,
  ShieldCheck,
  Sparkles,
  Store,
  Truck,
} from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { useShop } from "../lib/shop";
import { CategoryTile, ProductCard, QuickView, Rail, StoreCard } from "../components/shop";
import { Skeleton } from "../components/ui";

const TRUST = [
  { icon: Clock3, title: "30-minute delivery", copy: "Local shops, short routes, no waiting around." },
  { icon: BadgeCheck, title: "Verified neighbourhood stores", copy: "Every merchant is reviewed before going live." },
  { icon: Leaf, title: "Fresh, every day", copy: "Produce and dairy sourced from shops near you." },
  { icon: ShieldCheck, title: "Secure checkout", copy: "Cards, UPI and cash on delivery with buyer protection." },
];

const STEPS = [
  { icon: MapPin, title: "Set your location", copy: "Tell us where you are so we can show shops that deliver to you." },
  { icon: Store, title: "Pick a local store", copy: "Browse the shops in your neighbourhood and fill your basket." },
  { icon: PackageCheck, title: "We pack it fresh", copy: "The store confirms your order and packs it within minutes." },
  { icon: Truck, title: "Delivered to your door", copy: "A delivery partner brings it over — track every step live." },
];

export default function Home() {
  const { notify } = useApp();
  const shop = useShop();
  const [feed, setFeed] = useState(null);
  const [error, setError] = useState("");
  const [quick, setQuick] = useState(null);

  useEffect(() => {
    let alive = true;
    setFeed(null);
    api
      .shopHome(shop.zoneId)
      .then((data) => alive && setFeed(data))
      .catch((err) => {
        if (!alive) return;
        setError(err.message);
        notify(err.message, "error");
      });
    return () => {
      alive = false;
    };
  }, [shop.zoneId, notify]);

  if (error && !feed) {
    return (
      <div className="surface-card mt-6 p-8 text-center">
        <p className="font-display text-lg font-bold text-ink">We couldn’t load your neighbourhood</p>
        <p className="mt-1 text-[12px] text-muted">{error}</p>
        <button type="button" onClick={() => window.location.reload()} className="btn btn-primary mt-4">
          Try again
        </button>
      </div>
    );
  }

  if (!feed) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-[260px] w-full rounded-2xl" />
        <div className="grid grid-cols-4 gap-3 sm:grid-cols-6 lg:grid-cols-10">
          {Array.from({ length: 10 }).map((_, index) => (
            <Skeleton key={index} className="h-24" />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-60" />
          ))}
        </div>
      </div>
    );
  }

  const { sections, stores, categories, brands, banners } = feed;

  return (
    <div className="space-y-9">
      <section className="grid gap-3 lg:grid-cols-[1.55fr_1fr]">
        <div className="relative overflow-hidden rounded-2xl border border-line bg-brand">
          <img
            src="/images/banners/hero-delivery.jpg"
            alt="A Zippy delivery partner handing over a grocery bag"
            className="absolute inset-0 h-full w-full object-cover opacity-80"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0d2b1c]/92 via-[#0d2b1c]/60 to-transparent" />
          <div className="relative px-5 py-8 sm:px-8 sm:py-12 lg:max-w-[62%]">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-white backdrop-blur">
              <Sparkles size={11} /> Your neighbourhood, delivered faster
            </span>
            <h1 className="mt-3 font-display text-[26px] font-extrabold leading-[1.1] tracking-tight text-white sm:text-[34px]">
              Fresh groceries from the shops around the corner.
            </h1>
            <p className="mt-2 max-w-md text-[12.5px] leading-relaxed text-white/80">
              Support local stores and get everyday essentials at your door in about half an hour. No queues, no
              traffic, no compromise on freshness.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <Link to="/search" className="btn btn-primary">
                Start shopping <ArrowRight size={14} />
              </Link>
              <Link
                to="/stores"
                className="btn border border-white/30 bg-white/10 text-white backdrop-blur hover:bg-white/20"
              >
                Browse nearby stores
              </Link>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[10.5px] font-medium text-white/75">
              <span className="inline-flex items-center gap-1"><Clock3 size={12} /> 30 min average</span>
              <span className="inline-flex items-center gap-1"><Store size={12} /> Verified local shops</span>
              <span className="inline-flex items-center gap-1"><ShieldCheck size={12} /> Secure payments</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
          <Link
            to="/search?category=fruits-vegetables"
            className="group relative overflow-hidden rounded-2xl border border-line bg-surface"
          >
            <img src="/images/catalog/fruits-vegetables.jpg" alt="Fresh produce" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/65 to-transparent" />
            <div className="absolute bottom-0 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-white/70">Farm fresh</p>
              <p className="font-display text-[15px] font-bold text-white">Fruit &amp; veg, daily</p>
              <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-white">
                Shop now <ArrowRight size={12} />
              </span>
            </div>
          </Link>
          <Link
            to="/search?category=snacks-beverages"
            className="group relative overflow-hidden rounded-2xl border border-line bg-surface"
          >
            <img src="/images/catalog/snacks-beverages.jpg" alt="Snacks and drinks" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/65 to-transparent" />
            <div className="absolute bottom-0 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-white/70">Movie night</p>
              <p className="font-display text-[15px] font-bold text-white">Snacks &amp; cold drinks</p>
              <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-white">
                Shop now <ArrowRight size={12} />
              </span>
            </div>
          </Link>
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-[17px] font-bold tracking-tight text-ink sm:text-lg">Shop by category</h2>
            <p className="mt-0.5 text-[11.5px] text-muted">Everything you need, from a dozen categories.</p>
          </div>
          <Link to="/search" className="text-[11.5px] font-semibold text-brand">
            View all
          </Link>
        </div>
        <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-6 lg:grid-cols-10">
          {categories.slice(0, 10).map((category) => (
            <CategoryTile key={category.id} category={category} />
          ))}
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-[17px] font-bold tracking-tight text-ink sm:text-lg">Stores near you</h2>
            <p className="mt-0.5 text-[11.5px] text-muted">Verified shops delivering to your area today.</p>
          </div>
          <Link to="/stores" className="text-[11.5px] font-semibold text-brand">
            All stores
          </Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {stores.slice(0, 4).map((store) => (
            <StoreCard key={store.id} store={store} />
          ))}
        </div>
      </section>

      <Rail
        title="Today’s deals"
        subtitle="Best discounts from stores around you."
        action={
          <Link to="/search?sort=discount" className="text-[11.5px] font-semibold text-brand">
            All deals
          </Link>
        }
      >
        {sections.deals.map((product) => (
          <ProductCard key={product.id} product={product} onQuickView={setQuick} />
        ))}
        {sections.deals.length === 0
          ? sections.trending.map((product) => (
              <ProductCard key={product.id} product={product} onQuickView={setQuick} />
            ))
          : null}
      </Rail>

      <section className="grid gap-3 sm:grid-cols-2">
        {banners.slice(0, 2).map((banner, index) => (
          <div
            key={banner.title}
            className={`relative overflow-hidden rounded-2xl border border-line p-5 ${
              index === 0 ? "bg-[#eff6ee]" : "bg-[#fdf3ea]"
            }`}
          >
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-brand">
              {index === 0 ? "Weekend special" : "New on Zippy"}
            </p>
            <p className="mt-1 font-display text-[19px] font-extrabold leading-tight text-ink">{banner.title}</p>
            <p className="mt-1 max-w-[80%] text-[11.5px] text-muted">{banner.subtitle}</p>
            <Link to={banner.cta_url || "/search"} className="btn btn-secondary btn-sm mt-3">
              {banner.cta || "Explore"} <ArrowRight size={12} />
            </Link>
            <img
              src={index === 0 ? "/images/catalog/dairy-bakery.jpg" : "/images/catalog/electronics.jpg"}
              alt=""
              className="pointer-events-none absolute -bottom-6 -right-6 h-28 w-28 rounded-2xl object-cover opacity-90 sm:h-32 sm:w-32"
            />
          </div>
        ))}
      </section>

      <Rail
        title="Bestsellers this week"
        subtitle="What your neighbours are buying most."
        action={
          <Link to="/search?sort=popular" className="text-[11.5px] font-semibold text-brand">
            See more
          </Link>
        }
      >
        {sections.bestsellers.map((product) => (
          <ProductCard key={product.id} product={product} onQuickView={setQuick} />
        ))}
      </Rail>

      <Rail
        title="Trending right now"
        subtitle="Highly rated picks from local shops."
        action={
          <Link to="/search" className="text-[11.5px] font-semibold text-brand">
            See more
          </Link>
        }
      >
        {sections.trending.map((product) => (
          <ProductCard key={product.id} product={product} onQuickView={setQuick} />
        ))}
      </Rail>

      <Rail
        title="Recently added"
        subtitle="New products from stores in your neighbourhood."
        action={
          <Link to="/search?sort=newest" className="text-[11.5px] font-semibold text-brand">
            See more
          </Link>
        }
      >
        {sections.new_arrivals.map((product) => (
          <ProductCard key={product.id} product={product} onQuickView={setQuick} />
        ))}
      </Rail>

      <section>
        <h2 className="font-display text-[17px] font-bold tracking-tight text-ink sm:text-lg">Popular local brands</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {brands.map((brand) => (
            <Link
              key={brand}
              to={`/search?brand=${encodeURIComponent(brand)}`}
              className="rounded-xl border border-line bg-surface px-4 py-2 text-[12px] font-semibold text-ink transition hover:border-brand/40 hover:text-brand"
            >
              {brand}
            </Link>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-[17px] font-bold tracking-tight text-ink sm:text-lg">How Zippy works</h2>
            <p className="mt-0.5 text-[11.5px] text-muted">From your basket to your doorstep in four steps.</p>
          </div>
        </div>
        <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, index) => {
            const Icon = step.icon;
            return (
              <li key={step.title} className="rounded-xl border border-line bg-elevated p-4">
                <div className="flex items-center justify-between">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface text-brand">
                    <Icon size={17} />
                  </span>
                  <span className="font-display text-[20px] font-extrabold text-line">0{index + 1}</span>
                </div>
                <p className="mt-2.5 text-[12.5px] font-semibold text-ink">{step.title}</p>
                <p className="mt-1 text-[11px] leading-relaxed text-muted">{step.copy}</p>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {TRUST.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.title} className="flex items-start gap-2.5 rounded-xl border border-line bg-surface p-3.5">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand">
                <Icon size={15} />
              </span>
              <div>
                <p className="text-[12px] font-semibold text-ink">{item.title}</p>
                <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted">{item.copy}</p>
              </div>
            </div>
          );
        })}
      </section>

      <section className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-line bg-surface p-5 sm:flex-row sm:items-center sm:p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Headphones size={18} />
          </span>
          <div>
            <p className="font-display text-[15px] font-bold text-ink">Need a hand with an order?</p>
            <p className="mt-0.5 text-[11.5px] text-muted">
              Our support team is around from 8am to 11pm, every day.
            </p>
          </div>
        </div>
        <Link to="/account?tab=support" className="btn btn-secondary">
          Visit help centre
        </Link>
      </section>

      <QuickView product={quick} onClose={() => setQuick(null)} />
    </div>
  );
}
