import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  ChevronDown,
  Heart,
  Home,
  MapPin,
  Moon,
  Package,
  Search,
  ShoppingBag,
  Store,
  Sun,
  UserRound,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { WishlistProvider, useWishlist } from "./shop";
import { useShop } from "../lib/shop";
import { cx, initials } from "../lib/format";

export function ShopBrand({ compact = false }) {
  return (
    <Link to="/" className="flex shrink-0 items-center gap-2" aria-label="Zippy home">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-brand-ink">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
          <path d="M4 7.5h11l-3.2 3.2H4z" fill="currentColor" />
          <path d="M9 12.4h11l-3.2 3.2H9z" fill="currentColor" opacity="0.8" />
          <path d="M4 17.3h7.4L8.2 20.5H4z" fill="currentColor" opacity="0.55" />
        </svg>
      </span>
      <span className="leading-none">
        <span className="block font-display text-[19px] font-extrabold tracking-tight text-ink">Zippy</span>
        {!compact ? (
          <span className="mt-0.5 block text-[9px] font-semibold uppercase tracking-[0.14em] text-muted">
            Your neighbourhood
          </span>
        ) : null}
      </span>
    </Link>
  );
}

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("zippy-theme", dark ? "dark" : "light");
  }, [dark]);
  return (
    <button type="button" onClick={() => setDark((v) => !v)} className="icon-btn" aria-label="Toggle theme">
      {dark ? <Sun size={15} /> : <Moon size={15} />}
    </button>
  );
}

function LocationPicker() {
  const { config } = useApp();
  const shop = useShop();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const zones = config?.zones || [];
  const active = zones.find((zone) => zone.id === shop.zoneId) || zones[0];

  useEffect(() => {
    const onClick = (event) => {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-left transition hover:bg-elevated"
        aria-label="Choose delivery location"
      >
        <MapPin size={14} className="text-brand" />
        <span className="leading-tight">
          <span className="block text-[10px] font-medium text-muted">Deliver to</span>
          <span className="block max-w-[120px] truncate text-[11.5px] font-semibold text-ink">
            {active?.name || "Select area"}
          </span>
        </span>
        <ChevronDown size={12} className="text-muted" />
      </button>
      {open ? (
        <div className="surface-card animate-pop absolute left-0 top-11 z-50 w-64 overflow-hidden shadow-lift">
          <p className="border-b border-line px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            Delivery area
          </p>
          <ul className="max-h-72 overflow-y-auto">
            {zones.map((zone) => (
              <li key={zone.id}>
                <button
                  type="button"
                  onClick={() => {
                    shop.setZoneId(zone.id);
                    shop.toast(`Delivering to ${zone.name}`);
                    setOpen(false);
                  }}
                  className={cx(
                    "flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-[12px] transition hover:bg-elevated",
                    zone.id === active?.id ? "font-semibold text-brand" : "text-ink",
                  )}
                >
                  <span>{zone.name}</span>
                  <span className="text-[10px] text-muted">{zone.eta_minutes ? `${zone.eta_minutes} min` : zone.city || ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function AccountMenu() {
  const { user, logout, notify } = useApp();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const onClick = (event) => {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  if (!user) {
    return (
      <Link to="/login" className="btn btn-secondary btn-sm hidden sm:inline-flex">
        Sign in
      </Link>
    );
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 transition hover:bg-elevated"
        aria-label="Account menu"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand/10 text-[10.5px] font-bold text-brand">
          {initials(user.name)}
        </span>
        <span className="hidden text-left leading-tight sm:block">
          <span className="block text-[10px] text-muted">Account</span>
          <span className="block max-w-[90px] truncate text-[11.5px] font-semibold text-ink">{user.name}</span>
        </span>
      </button>
      {open ? (
        <div className="surface-card animate-pop absolute right-0 top-11 z-50 w-56 overflow-hidden shadow-lift">
          <div className="border-b border-line px-3 py-2">
            <p className="truncate text-[12px] font-semibold text-ink">{user.name}</p>
            <p className="truncate text-[10.5px] text-muted">{user.email}</p>
          </div>
          {[
            { to: "/account", label: "My account" },
            { to: "/account?tab=orders", label: "My orders" },
            { to: "/wishlist", label: "Wishlist" },
            ...(user.role === "MERCHANT" ? [{ to: "/merchant/dashboard", label: "Merchant dashboard" }] : []),
            ...(user.role === "SUPER_ADMIN" ? [{ to: "/admin", label: "Administration" }] : []),
            ...(["DISPATCHER", "OPS_MANAGER", "SUPER_ADMIN"].includes(user.role)
              ? [{ to: "/ops", label: "Operations console" }]
              : []),
            ...(user.role === "COURIER" ? [{ to: "/courier", label: "Courier workspace" }] : []),
          ].map((item) => (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setOpen(false)}
              className="block px-3 py-2 text-[12px] text-ink hover:bg-elevated"
            >
              {item.label}
            </Link>
          ))}
          <button
            type="button"
            onClick={async () => {
              setOpen(false);
              await logout();
              notify("Signed out.");
              navigate("/");
            }}
            className="w-full border-t border-line px-3 py-2 text-left text-[12px] text-danger hover:bg-elevated"
          >
            Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}

function SearchBar() {
  const { recent, rememberSearch } = useShop();
  const navigate = useNavigate();
  const [term, setTerm] = useState("");
  const [focused, setFocused] = useState(false);

  const go = (value) => {
    const clean = value.trim();
    if (!clean) return;
    rememberSearch(clean);
    setFocused(false);
    navigate(`/search?q=${encodeURIComponent(clean)}`);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        go(term);
      }}
      className="relative w-full"
      role="search"
    >
      <div className="flex h-10 items-center gap-2 rounded-xl border border-line bg-elevated px-3 transition focus-within:border-brand focus-within:bg-surface">
        <Search size={16} className="shrink-0 text-muted" />
        <input
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => window.setTimeout(() => setFocused(false), 150)}
          placeholder="Search for milk, mangoes, snacks or a shop…"
          className="w-full bg-transparent text-[12.5px] text-ink outline-none placeholder:text-muted"
          aria-label="Search products and stores"
        />
        {term ? (
          <button type="button" onClick={() => setTerm("")} className="text-muted hover:text-ink" aria-label="Clear search">
            <X size={14} />
          </button>
        ) : null}
      </div>
      {focused && recent.length > 0 ? (
        <div className="surface-card animate-pop absolute inset-x-0 top-11 z-50 overflow-hidden shadow-lift">
          <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Recent searches</p>
          {recent.map((row) => (
            <button
              key={row}
              type="button"
              onMouseDown={() => go(row)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] text-ink hover:bg-elevated"
            >
              <Search size={12} className="text-muted" /> {row}
            </button>
          ))}
        </div>
      ) : null}
    </form>
  );
}

function CartButton() {
  const shop = useShop();
  return (
    <Link to="/cart" className="relative flex items-center gap-1.5 rounded-lg px-1.5 py-1 transition hover:bg-elevated">
      <span className="relative">
        <ShoppingBag size={19} className="text-ink" />
        {shop.count ? (
          <span className="absolute -right-2 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[9px] font-bold text-brand-ink">
            {shop.count > 9 ? "9+" : shop.count}
          </span>
        ) : null}
      </span>
      <span className="hidden text-left leading-tight sm:block">
        <span className="block text-[10px] text-muted">Basket</span>
        <span className="block text-[11.5px] font-semibold text-ink">{shop.count ? `${shop.count} items` : "Empty"}</span>
      </span>
    </Link>
  );
}

function WishlistLink() {
  const { ids } = useWishlist();
  return (
    <Link to="/wishlist" className="relative hidden items-center gap-1.5 rounded-lg px-1.5 py-1 transition hover:bg-elevated sm:flex">
      <Heart size={18} className="text-ink" />
      <span className="text-[11.5px] font-semibold text-ink">Saved</span>
      {ids.length ? (
        <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[9px] font-bold text-white">
          {ids.length}
        </span>
      ) : null}
    </Link>
  );
}

function CategoriesStrip() {
  const [categories, setCategories] = useState([]);
  useEffect(() => {
    api.shopCategories().then((data) => setCategories(data.categories || [])).catch(() => {});
  }, []);
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const active = params.get("category");
  return (
    <nav className="mx-auto flex max-w-[1280px] items-center gap-1 overflow-x-auto px-4 py-1.5 sm:px-6" aria-label="Categories">
      <NavLink to="/search" className={({ isActive }) => cx("nav-pill", isActive && !active && "nav-pill-active")}>
        All products
      </NavLink>
      {categories.slice(0, 9).map((category) => (
        <NavLink
          key={category.id}
          to={`/search?category=${encodeURIComponent(category.id)}`}
          className={cx("nav-pill", active === category.id && "nav-pill-active")}
        >
          {category.name}
        </NavLink>
      ))}
      <NavLink to="/stores" className={({ isActive }) => cx("nav-pill", isActive && "nav-pill-active")}>
        All stores
      </NavLink>
    </nav>
  );
}

function MobileNav() {
  const shop = useShop();
  const items = [
    { to: "/", label: "Shop", icon: Home },
    { to: "/stores", label: "Stores", icon: Store },
    { to: "/cart", label: "Cart", icon: ShoppingBag, badge: shop.count },
    { to: "/account?tab=orders", label: "Orders", icon: Package },
    { to: "/account", label: "Account", icon: UserRound },
  ];
  return (
    <nav className="glass-bar fixed inset-x-0 bottom-0 z-40 border-t border-line px-2 pb-[max(0.35rem,env(safe-area-inset-bottom))] pt-1.5 lg:hidden" aria-label="Mobile">
      <div className="mx-auto flex max-w-md items-center justify-around">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) =>
                cx(
                  "relative flex flex-col items-center gap-0.5 rounded-lg px-3 py-1 text-[9.5px] font-semibold",
                  isActive ? "text-brand" : "text-muted",
                )
              }
            >
              <Icon size={19} />
              {item.label}
              {item.badge ? (
                <span className="absolute right-1.5 top-0 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-brand px-1 text-[8.5px] font-bold text-brand-ink">
                  {item.badge}
                </span>
              ) : null}
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}

function Footer() {
  return (
    <footer className="mt-14 border-t border-line bg-surface">
      <div className="mx-auto grid max-w-[1280px] gap-8 px-4 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        <div>
          <ShopBrand />
          <p className="mt-3 max-w-xs text-[11.5px] leading-relaxed text-muted">
            Zippy connects your neighbourhood shops with your doorstep. Order groceries, essentials and local
            favourites, delivered in minutes.
          </p>
          <p className="mt-3 text-[10.5px] text-muted">Bengaluru, Karnataka · hello@zippy.dev</p>
        </div>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink">Shop</p>
          <ul className="mt-2.5 space-y-1.5 text-[11.5px] text-muted">
            <li><Link to="/search?category=groceries" className="hover:text-ink">Groceries</Link></li>
            <li><Link to="/search?category=fruits-vegetables" className="hover:text-ink">Fruits &amp; vegetables</Link></li>
            <li><Link to="/search?category=snacks-beverages" className="hover:text-ink">Snacks &amp; drinks</Link></li>
            <li><Link to="/stores" className="hover:text-ink">Local stores</Link></li>
          </ul>
        </div>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink">Account</p>
          <ul className="mt-2.5 space-y-1.5 text-[11.5px] text-muted">
            <li><Link to="/account" className="hover:text-ink">My account</Link></li>
            <li><Link to="/account?tab=orders" className="hover:text-ink">Orders</Link></li>
            <li><Link to="/track" className="hover:text-ink">Track an order</Link></li>
            <li><Link to="/account?tab=support" className="hover:text-ink">Help &amp; support</Link></li>
          </ul>
        </div>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink">Partner with us</p>
          <ul className="mt-2.5 space-y-1.5 text-[11.5px] text-muted">
            <li><Link to="/merchant/register" className="hover:text-ink">Sell on Zippy</Link></li>
            <li><Link to="/merchant/login" className="hover:text-ink">Merchant sign in</Link></li>
            <li><Link to="/privacy" className="hover:text-ink">Privacy &amp; terms</Link></li>
            <li><Link to="/ops" className="hover:text-ink">Operations console</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-2 px-4 py-4 text-[10px] text-muted sm:px-6">
          <span>© {new Date().getFullYear()} Zippy. A hyperlocal delivery demo platform.</span>
          <span>Demo environment · payments in test mode · images for demonstration</span>
        </div>
      </div>
    </footer>
  );
}

function Flash() {
  const { flash } = useShop();
  if (!flash) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[70] flex justify-center px-4 lg:bottom-8">
      <div className="animate-pop flex items-center gap-2 rounded-xl bg-ink px-4 py-2.5 text-[12px] font-semibold text-canvas shadow-lift">
        <ShoppingBag size={14} /> {flash.message}
      </div>
    </div>
  );
}

function Chrome() {
  const location = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [location.pathname, location.search]);

  return (
    <div className="min-h-screen bg-canvas">
      <div className="bg-brand px-3 py-1.5 text-center text-[10.5px] font-semibold tracking-wide text-brand-ink">
        Free delivery on orders over ₹299 · Fresh picks from shops near you · Delivered in 30 minutes
      </div>
      <header className="glass-bar sticky top-0 z-40 border-b border-line">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center gap-3 px-4 sm:px-6">
          <div className="lg:hidden">
            <ShopBrand compact />
          </div>
          <div className="hidden lg:block">
            <ShopBrand />
          </div>
          <div className="hidden h-8 w-px bg-line lg:block" />
          <div className="hidden lg:block">
            <LocationPicker />
          </div>
          <div className="mx-auto w-full max-w-xl">
            <SearchBar />
          </div>
          <div className="flex items-center gap-1">
            <div className="hidden lg:block">
              <ThemeToggle />
            </div>
            <WishlistLink />
            <CartButton />
            <AccountMenu />
          </div>
        </div>
        <div className="border-t border-line/70 lg:hidden">
          <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-2 px-4 py-1">
            <LocationPicker />
            <Link to="/stores" className="text-[11px] font-semibold text-brand">
              Nearby stores
            </Link>
          </div>
        </div>
        <div className="hidden border-t border-line/70 lg:block">
          <CategoriesStrip />
        </div>
      </header>

      <main className="mx-auto min-h-[60vh] max-w-[1280px] px-4 pb-28 pt-5 sm:px-6 lg:pb-10">
        <Outlet />
      </main>

      <Footer />
      <MobileNav />
      <Flash />
    </div>
  );
}

export default function StoreLayout() {
  return (
    <WishlistProvider>
      <Chrome />
    </WishlistProvider>
  );
}
