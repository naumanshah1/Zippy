import { useCallback, useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  BadgePercent,
  BarChart3,
  ClipboardList,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Package,
  Settings2,
  Star,
  Store,
  Truck,
  Wallet,
} from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { ShopBrand } from "./StoreLayout";
import { Skeleton, Spinner } from "./ui";
import { cx, initials } from "../lib/format";

const NAV = [
  { to: "/merchant/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/merchant/orders", label: "Orders", icon: ClipboardList },
  { to: "/merchant/products", label: "Products", icon: Package },
  { to: "/merchant/offers", label: "Offers", icon: BadgePercent },
  { to: "/merchant/earnings", label: "Earnings", icon: Wallet },
  { to: "/merchant/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/merchant/reviews", label: "Reviews", icon: Star },
  { to: "/merchant/store", label: "Store settings", icon: Settings2 },
];

export const STORE_STATUS = {
  PENDING: { label: "Not submitted", tone: "chip-warn", copy: "Finish your store details and submit them for review." },
  UNDER_REVIEW: { label: "Under review", tone: "chip-warn", copy: "Zippy is reviewing your store. You can prepare products meanwhile." },
  APPROVED: { label: "Approved", tone: "chip-success", copy: "Your store is live and accepting orders." },
  REJECTED: { label: "Rejected", tone: "chip-danger", copy: "Your application needs changes before it can go live." },
  SUSPENDED: { label: "Suspended", tone: "chip-danger", copy: "Your store is paused. Contact Zippy support." },
};

export function StoreStatusBadge({ status }) {
  const meta = STORE_STATUS[status] || STORE_STATUS.UNDER_REVIEW;
  return <span className={meta.tone}>{meta.label}</span>;
}

export function AuthSplash({ label = "Loading your shop…" }) {
  return (
    <div className="flex min-h-screen items-center justify-center gap-2 bg-canvas text-[13px] text-muted">
      <Spinner size={16} /> {label}
    </div>
  );
}

export default function MerchantLayout() {
  const { user, logout, notify } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [store, setStore] = useState(null);
  const [error, setError] = useState("");
  const [menu, setMenu] = useState(false);

  const loadStore = useCallback(async () => {
    try {
      const data = await api.merchantMe();
      setStore(data.store);
      setError("");
      return data.store;
    } catch (err) {
      setError(err.message);
      return null;
    }
  }, []);

  useEffect(() => {
    loadStore();
  }, [loadStore]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    setMenu(false);
  }, [location.pathname]);

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
        <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 text-center shadow-lift">
          <p className="font-display text-lg font-bold text-ink">Merchant portal unavailable</p>
          <p className="mt-1 text-[12px] text-muted">{error}</p>
          <div className="mt-4 flex justify-center gap-2">
            <Link to="/" className="btn btn-secondary btn-sm">
              Back to shop
            </Link>
            <Link to="/merchant/register" className="btn btn-primary btn-sm">
              Register a store
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!store) return <AuthSplash />;

  const status = STORE_STATUS[store.status] || STORE_STATUS.UNDER_REVIEW;

  return (
    <div className="min-h-screen bg-canvas">
      <header className="glass-bar sticky top-0 z-40 border-b border-line">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-3 px-4 sm:px-6">
          <ShopBrand compact />
          <span className="hidden h-7 w-px bg-line sm:block" />
          <span className="hidden text-[10px] font-bold uppercase tracking-[0.14em] text-muted sm:block">Merchant</span>
          <div className="ml-auto flex items-center gap-2">
            <Link to="/" className="btn btn-secondary btn-sm hidden sm:inline-flex">
              <Store size={13} /> View shop
            </Link>
            <Link
              to="/merchant/dashboard"
              className="flex items-center gap-2 rounded-lg px-1.5 py-1 transition hover:bg-elevated"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand/10 text-[10.5px] font-bold text-brand">
                {initials(user?.name || store.name)}
              </span>
              <span className="hidden text-left leading-tight sm:block">
                <span className="block max-w-[160px] truncate text-[11.5px] font-semibold text-ink">{store.name}</span>
                <span className="block text-[9.5px] text-muted">{status.label}</span>
              </span>
            </Link>
            <button
              type="button"
              className="icon-btn"
              onClick={async () => {
                await logout();
                notify("Signed out.");
                navigate("/merchant/login");
              }}
              aria-label="Sign out of merchant portal"
            >
              <LogOut size={15} />
            </button>
            <button type="button" className="icon-btn lg:hidden" onClick={() => setMenu((v) => !v)} aria-label="Toggle merchant menu">
              <Truck size={16} />
            </button>
          </div>
        </div>
        {menu ? (
          <nav className="border-t border-line bg-surface px-4 py-2 lg:hidden">
            <ul className="grid grid-cols-2 gap-1">
              {NAV.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      className={({ isActive }) =>
                        cx(
                          "flex items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] font-semibold",
                          isActive ? "bg-brand/10 text-brand" : "text-muted",
                        )
                      }
                    >
                      <Icon size={14} /> {item.label}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </nav>
        ) : null}
      </header>

      <div className="mx-auto flex max-w-[1400px] gap-6 px-4 py-5 sm:px-6">
        <aside className="sticky top-20 hidden h-fit w-[210px] shrink-0 rounded-2xl border border-line bg-surface p-2 lg:block">
          <nav aria-label="Merchant sections">
            <ul className="space-y-0.5">
              {NAV.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      className={({ isActive }) =>
                        cx(
                          "flex items-center gap-2.5 rounded-lg px-3 py-2 text-[12px] font-semibold transition",
                          isActive ? "bg-brand/10 text-brand" : "text-muted hover:bg-elevated hover:text-ink",
                        )
                      }
                    >
                      <Icon size={15} /> {item.label}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="mt-2 border-t border-line px-2 pt-2">
            <p className="rounded-lg bg-elevated p-2.5 text-[10.5px] leading-relaxed text-muted">
              <LifeBuoy size={12} className="mb-1 inline text-brand" /> Need a hand?{" "}
              <a href="mailto:merchants@zippy.dev" className="font-semibold text-brand underline">
                merchants@zippy.dev
              </a>
            </p>
          </div>
        </aside>

        <main className="min-w-0 flex-1">
          {store.status !== "APPROVED" ? (
            <div className={cx("mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-[11.5px]", store.status === "REJECTED" || store.status === "SUSPENDED" ? "border-line bg-[#fdf3ea]" : "border-line bg-[#eff6ee]")}>
              <span className="text-ink">
                <b className="font-semibold">{status.label}.</b> {status.copy}
              </span>
              <Link to="/merchant/store" className="font-semibold text-brand">
                Review store details →
              </Link>
            </div>
          ) : null}
          <Outlet context={{ store, refreshStore: loadStore }} />
        </main>
      </div>
    </div>
  );
}

export function MerchantPageHeader({ title, description, actions }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-[22px] font-extrabold tracking-tight text-ink sm:text-[26px]">{title}</h1>
        {description ? <p className="mt-0.5 max-w-2xl text-[12px] leading-relaxed text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function MerchantSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-20 w-full" />
      <div className="grid gap-3 sm:grid-cols-3">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
      <Skeleton className="h-60 w-full" />
    </div>
  );
}
