import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Bell,
  Bike,
  ChevronDown,
  Cpu,
  LayoutDashboard,
  LogOut,
  Moon,
  Package,
  Radar,
  Settings,
  Store,
  ShieldCheck,
  ShoppingBag,
  Sun,
  UserRound,
} from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { cx, initials, timeAgo } from "../lib/format";

const NAV = [
  { to: "/", label: "Storefront", icon: ShoppingBag, roles: null },
  { to: "/merchant/dashboard", label: "My shop", icon: Store, roles: ["MERCHANT"] },
  { to: "/track", label: "Tracking", icon: Radar, roles: null },
  { to: "/account", label: "My account", icon: UserRound, roles: ["CUSTOMER", "COURIER", "DISPATCHER", "OPS_MANAGER", "SUPER_ADMIN"] },
  { to: "/courier", label: "Courier app", icon: Bike, roles: ["COURIER"] },
  { to: "/ops", label: "Operations", icon: LayoutDashboard, roles: ["DISPATCHER", "OPS_MANAGER", "SUPER_ADMIN"] },
  { to: "/dispatch", label: "Dispatch", icon: Package, roles: ["DISPATCHER", "OPS_MANAGER", "SUPER_ADMIN"] },
  { to: "/analytics", label: "Analytics", icon: BarChart3, roles: ["DISPATCHER", "OPS_MANAGER", "SUPER_ADMIN"] },
  { to: "/admin", label: "Administration", icon: Settings, roles: ["SUPER_ADMIN"] },
];

const ROLE_LABELS = {
  SUPER_ADMIN: "Super administrator",
  OPS_MANAGER: "Operations manager",
  DISPATCHER: "Dispatcher",
  COURIER: "Courier",
  CUSTOMER: "Customer",
  MERCHANT: "Shop owner",
};

export function Brand({ compact = false, to = "/" }) {
  return (
    <Link to={to} className="flex items-center gap-2.5" aria-label="Zippy Delivery home">
      <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-brand-bg text-brand-ink">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none">
          <path d="M4 7.5h11l-3.2 3.2H4z" fill="currentColor" />
          <path d="M9 12.4h11l-3.2 3.2H9z" fill="currentColor" opacity="0.82" />
          <path d="M4 17.3h7.4L8.2 20.5H4z" fill="currentColor" opacity="0.6" />
        </svg>
      </span>
      <span className="leading-none">
        <span className="block font-display text-[17px] font-bold tracking-tight text-ink">Zippy</span>
        {!compact ? (
                      <span className="mt-1 block text-[9.5px] font-semibold uppercase tracking-[0.16em] text-muted">
            Operations console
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
    <button
      type="button"
      onClick={() => setDark((value) => !value)}
      className="icon-btn"
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      title={dark ? "Light mode" : "Dark mode"}
    >
      {dark ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}

function Notifications() {
  const { user, notify } = useApp();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const panel = useRef(null);

  useEffect(() => {
    if (!user) return;
    api
      .notifications({ limit: 8 })
      .then((data) => {
        setItems(data.notifications);
        setUnread(data.unread);
      })
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    const onClick = (event) => {
      if (panel.current && !panel.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  if (!user) return null;

  const markAll = async () => {
    try {
      await api.markAllNotificationsRead();
      setItems((current) => current.map((item) => ({ ...item, read_at: item.read_at || new Date().toISOString() })));
      setUnread(0);
    } catch (error) {
      notify(error.message, "error");
    }
  };

  return (
    <div className="relative" ref={panel}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="icon-btn relative"
        aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
      >
        <Bell size={16} />
        {unread > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[9px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="surface-card animate-pop absolute right-0 top-11 z-50 w-[320px] overflow-hidden shadow-lift">
          <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
            <p className="text-[12px] font-semibold text-ink">Notifications</p>
            <button type="button" onClick={markAll} className="text-[11px] font-semibold text-brand">
              Mark all read
            </button>
          </div>
          {items.length === 0 ? (
            <p className="px-3.5 py-6 text-center text-[12px] text-muted">You’re all caught up.</p>
          ) : (
            <ul className="max-h-80 divide-y divide-line overflow-y-auto">
              {items.map((item) => (
                <li key={item.id} className={cx("px-3.5 py-2.5", !item.read_at && "bg-elevated")}>
                  <p className="text-[12px] font-semibold text-ink">{item.subject}</p>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-muted">{item.body}</p>
                  <p className="mt-1 text-[10px] text-muted">{timeAgo(item.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

function AccountMenu() {
  const { user, logout, notify } = useApp();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const panel = useRef(null);

  useEffect(() => {
    const onClick = (event) => {
      if (panel.current && !panel.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  if (!user) {
    return (
      <Link to="/login" className="btn btn-secondary btn-sm">
        Sign in
      </Link>
    );
  }

  const signOut = async () => {
    try {
      await logout();
      notify("Signed out.");
      navigate("/");
    } catch (error) {
      notify(error.message, "error");
    }
  };

  return (
    <div className="relative" ref={panel}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-2 rounded-xl border border-line bg-surface px-2 py-1.5 text-left transition hover:border-muted"
        aria-label="Account menu"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-bg text-[10.5px] font-bold text-brand-ink">
          {initials(user.name)}
        </span>
        <span className="hidden leading-tight sm:block">
          <span className="block text-[11.5px] font-semibold text-ink">{user.name}</span>
          <span className="block text-[10px] text-muted">{ROLE_LABELS[user.role] || user.role}</span>
        </span>
        <ChevronDown size={13} className="text-muted" />
      </button>
      {open ? (
        <div className="surface-card animate-pop absolute right-0 top-12 z-50 w-56 overflow-hidden shadow-lift">
          <div className="border-b border-line px-3.5 py-2.5">
            <p className="text-[12px] font-semibold text-ink">{user.name}</p>
            <p className="text-[10.5px] text-muted">{user.email}</p>
          </div>
          <Link
            to="/account"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-3.5 py-2.5 text-[12px] text-ink hover:bg-elevated"
          >
            <UserRound size={14} /> Profile &amp; orders
          </Link>
          {user.role === "MERCHANT" ? (
            <Link
              to="/merchant/dashboard"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3.5 py-2.5 text-[12px] text-ink hover:bg-elevated"
            >
              <Store size={14} /> Merchant dashboard
            </Link>
          ) : null}
          {user.role === "SUPER_ADMIN" ? (
            <Link
              to="/admin"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3.5 py-2.5 text-[12px] text-ink hover:bg-elevated"
            >
              <ShieldCheck size={14} /> Administration
            </Link>
          ) : null}
          <button
            type="button"
            onClick={signOut}
            className="flex w-full items-center gap-2 border-t border-line px-3.5 py-2.5 text-[12px] text-danger hover:bg-elevated"
          >
            <LogOut size={14} /> Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}

function navFor(user) {
  return NAV.filter((item) => !item.roles || (user && item.roles.includes(user.role)));
}

function NavItems({ mobile = false }) {
  const { user } = useApp();
  const items = navFor(user);
  return items.map((item) => {
    const Icon = item.icon;
    return (
      <NavLink
        key={item.to}
        to={item.to}
        className={({ isActive }) =>
          cx(
            "group relative flex items-center gap-3 rounded-xl transition",
            mobile ? "flex-col gap-1 px-2 py-1.5 text-[9.5px] font-semibold" : "px-3 py-2.5 text-[13px] font-medium",
            isActive
              ? mobile
                ? "text-brand"
                : "bg-elevated text-ink"
              : mobile
                ? "text-muted"
                : "text-muted hover:bg-elevated hover:text-ink",
          )
        }
      >
        {({ isActive }) => (
          <>
            {!mobile ? (
              <span
                className={cx(
                  "absolute left-0 top-1/2 h-5 w-[2px] -translate-y-1/2 rounded-full bg-brand transition-opacity",
                  isActive ? "opacity-100" : "opacity-0",
                )}
              />
            ) : null}
            <Icon size={mobile ? 18 : 17} strokeWidth={isActive ? 2.3 : 1.9} />
            <span>{item.label}</span>
          </>
        )}
      </NavLink>
    );
  });
}

export default function Layout() {
  const { model } = useApp();
  const location = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [location.pathname]);

  return (
    <div className="min-h-screen">
      <aside className="glass-bar fixed inset-y-0 left-0 z-40 hidden w-[248px] flex-col border-r border-line px-4 py-5 lg:flex">
        <Brand />
        <nav className="mt-8 flex flex-col gap-1" aria-label="Primary">
          <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">Workspace</p>
          <NavItems />
        </nav>

        <div className="mt-auto space-y-3">
          <div className="surface-card-soft overflow-hidden p-3.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                <Cpu size={12} /> ETA engine
              </span>
              <span className="live-dot" />
            </div>
            <p className="mt-2 text-[13px] font-semibold text-ink">{model?.best_model || "Model offline"}</p>
            <div className="tabular mt-2 grid grid-cols-2 gap-2 text-[11px] text-muted">
              <span>
                MAE <b className="font-semibold text-ink">{model?.metrics?.mae ? `${model.metrics.mae.toFixed(2)}m` : "—"}</b>
              </span>
              <span>
                R² <b className="font-semibold text-ink">{model?.metrics?.r2?.toFixed(3) ?? "—"}</b>
              </span>
            </div>
            <p className="mt-2 text-[9.5px] leading-snug text-muted">
              {model?.version ? `Version ${model.version} · ` : ""}evaluated on synthetic data
            </p>
          </div>
          <NavLink
            to="/privacy"
            className="block px-1 text-[10px] leading-relaxed text-muted transition hover:text-ink"
          >
            Privacy · Terms · Security
          </NavLink>
        </div>
      </aside>

      <div className="lg:pl-[248px]">
        <header className="glass-bar sticky top-0 z-40 border-b border-line">
          <div className="mx-auto flex h-16 max-w-[1420px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="lg:hidden">
              <Brand compact />
            </div>
            <div className="hidden items-center gap-2 text-[11px] font-medium text-muted lg:flex">
              <span className="live-dot" />
              Delivery network live · Bengaluru
              {model?.trained_at ? (
                <span className="chip ml-2">
                  model {new Date(model.trained_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <Link to="/" className="btn btn-primary btn-sm hidden sm:inline-flex">
                <ShoppingBag size={14} /> New order
              </Link>
              <Notifications />
              <ThemeToggle />
              <AccountMenu />
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1420px] px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pb-12">
          <Outlet />
        </main>
      </div>

      <nav
        className="glass-bar fixed inset-x-0 bottom-0 z-40 border-t border-line px-2 pb-[max(0.35rem,env(safe-area-inset-bottom))] pt-1.5 lg:hidden"
        aria-label="Mobile navigation"
      >
        <div className="mx-auto flex max-w-md items-center justify-around overflow-x-auto">
          <NavItems mobile />
        </div>
      </nav>
    </div>
  );
}
