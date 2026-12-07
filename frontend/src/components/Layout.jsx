import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  BarChart3,
  Bike,
  Cpu,
  Moon,
  Radar,
  ShoppingBag,
  Sun,
  Zap,
} from "lucide-react";
import { useApp } from "../lib/app-context";
import { cx } from "../lib/format";

const NAV = [
  { to: "/", label: "Order Now", icon: ShoppingBag, end: true },
  { to: "/track", label: "Track Order", icon: Radar },
  { to: "/dispatch", label: "Dispatch", icon: Bike },
  { to: "/analytics", label: "ML Analytics", icon: BarChart3 },
];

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

function Brand({ compact = false }) {
  return (
    <NavLink to="/" className="flex items-center gap-2.5">
      <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-brand-bg text-brand-ink">
        <Zap size={19} strokeWidth={2.5} />
      </span>
      <span className="leading-none">
        <span className="block font-display text-[17px] font-bold tracking-tight text-ink">Zippy</span>
        {!compact ? (
          <span className="mt-1 block text-[9.5px] font-semibold uppercase tracking-[0.16em] text-muted">
            Last-mile command
          </span>
        ) : null}
      </span>
    </NavLink>
  );
}

function NavItems({ mobile = false }) {
  return NAV.map((item) => {
    const Icon = item.icon;
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end}
        className={({ isActive }) =>
          cx(
            "group relative flex items-center gap-3 rounded-xl transition",
            mobile
              ? "flex-col gap-1 px-2 py-1.5 text-[10px] font-semibold"
              : "px-3 py-2.5 text-[13px] font-medium",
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
            <Icon size={mobile ? 19 : 17} strokeWidth={isActive ? 2.3 : 1.9} />
            <span>{item.label}</span>
          </>
        )}
      </NavLink>
    );
  });
}

export default function Layout() {
  const { model, config, loading } = useApp();
  const location = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [location.pathname]);

  const bestModel = model?.best_model;
  const mae = model?.metrics?.mae;

  return (
    <div className="min-h-screen">
      <aside className="glass-bar fixed inset-y-0 left-0 z-40 hidden w-[248px] flex-col border-r border-line px-4 py-5 lg:flex">
        <Brand />
        <nav className="mt-8 flex flex-col gap-1">
          <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">Workspace</p>
          <NavItems />
        </nav>

        <div className="mt-auto space-y-3">
          <div className="surface-card-soft overflow-hidden p-3.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                <Cpu size={12} /> ML engine
              </span>
              <span className="live-dot" />
            </div>
            {loading ? (
              <div className="skeleton mt-3 h-3 w-24" />
            ) : (
              <>
                <p className="mt-2 text-[13px] font-semibold text-ink">{bestModel || "Model offline"}</p>
                <div className="tabular mt-2 grid grid-cols-2 gap-2 text-[11px] text-muted">
                  <span>
                    MAE <b className="font-semibold text-ink">{mae ? `${mae.toFixed(2)}m` : "—"}</b>
                  </span>
                  <span>
                    R² <b className="font-semibold text-ink">{model?.metrics?.r2?.toFixed(3) ?? "—"}</b>
                  </span>
                </div>
              </>
            )}
            <NavLink
              to="/analytics"
              className="mt-3 flex items-center justify-between rounded-lg border border-line px-2.5 py-1.5 text-[11px] font-semibold text-muted transition hover:border-muted hover:text-ink"
            >
              View leaderboard
              <BarChart3 size={12} />
            </NavLink>
          </div>
          <p className="px-1 text-[10px] leading-relaxed text-muted">
            CSE (AI &amp; ML) capstone · Bengaluru last-mile pilot {config ? `· ${config.zones.length} zones` : ""}
          </p>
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
              Operations live · Bengaluru
              {model?.trained_at ? (
                <span className="chip ml-2">trained {new Date(model.trained_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</span>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <NavLink
                to="/dispatch"
                className="chip hidden sm:inline-flex hover:border-muted hover:text-ink"
              >
                <Bike size={12} /> Dispatch board
              </NavLink>
              <ThemeToggle />
              <NavLink to="/" className="btn btn-primary btn-sm hidden sm:inline-flex">
                <ShoppingBag size={14} /> New order
              </NavLink>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1420px] px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pb-12">
          <Outlet />
        </main>
      </div>

      <nav className="glass-bar fixed inset-x-0 bottom-0 z-40 border-t border-line px-2 pb-[max(0.35rem,env(safe-area-inset-bottom))] pt-1.5 lg:hidden">
        <div className="mx-auto flex max-w-md items-center justify-around">
          <NavItems mobile />
        </div>
      </nav>
    </div>
  );
}
