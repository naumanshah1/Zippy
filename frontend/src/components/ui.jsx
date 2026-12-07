import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";
import { cx, riskMeta, statusMeta } from "../lib/format";

export function Spinner({ size = 16, className = "" }) {
  return <Loader2 size={size} className={cx("animate-spin", className)} />;
}

export function Badge({ tone = "default", children, className = "", icon = null }) {
  const tones = {
    default: "chip",
    brand: "chip chip-brand",
    accent: "chip chip-accent",
    success: "chip chip-success",
    warn: "chip chip-warn",
    danger: "chip chip-danger",
  };
  return (
    <span className={cx(tones[tone] || tones.default, className)}>
      {icon}
      {children}
    </span>
  );
}

export function StatusBadge({ status }) {
  const meta = statusMeta(status);
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

export function RiskBadge({ level }) {
  const meta = riskMeta(level);
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

export function Field({ label, hint, children, className = "" }) {
  return (
    <label className={cx("block", className)}>
      {label ? <span className="field-label">{label}</span> : null}
      {children}
      {hint ? <span className="mt-1 block text-[11px] leading-snug text-muted">{hint}</span> : null}
    </label>
  );
}

export function Toggle({ checked, onChange, label, description }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cx(
        "flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition",
        checked ? "border-brand bg-elevated" : "border-line bg-canvas hover:border-muted",
      )}
    >
      <span>
        <span className="block text-[13px] font-semibold text-ink">{label}</span>
        {description ? <span className="mt-0.5 block text-[11px] text-muted">{description}</span> : null}
      </span>
      <span
        className={cx(
          "relative h-5 w-9 shrink-0 rounded-full border transition",
          checked ? "border-brand bg-brand-bg" : "border-line bg-surface",
        )}
      >
        <span
          className={cx(
            "absolute top-0.5 h-3.5 w-3.5 rounded-full transition-all",
            checked ? "left-[1.1rem] bg-brand-ink" : "left-0.5 bg-muted",
          )}
        />
      </span>
    </button>
  );
}

export function Modal({ open, onClose, title, subtitle, children, footer, width = "max-w-xl" }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKey);
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = original;
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose?.()}>
      <div className={cx("modal-panel", width)} role="dialog" aria-modal="true" aria-label={title}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-ink">{title}</h2>
            {subtitle ? <p className="mt-0.5 text-xs text-muted">{subtitle}</p> : null}
          </div>
          <button type="button" onClick={onClose} className="icon-btn shrink-0" aria-label="Close dialog">
            <X size={16} />
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer ? <div className="border-t border-line px-5 py-3.5">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

export function PageHeader({ eyebrow, title, description, actions }) {
  return (
    <div className="animate-rise mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow ? (
          <p className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-brand">
            <span className="h-px w-6 bg-brand" />
            {eyebrow}
          </p>
        ) : null}
        <h1 className="font-display text-[26px] font-semibold leading-tight tracking-tight text-ink sm:text-[32px]">
          {title}
        </h1>
        {description ? <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-surface px-6 py-14 text-center">
      {Icon ? (
        <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-elevated text-muted">
          <Icon size={22} />
        </span>
      ) : null}
      <p className="font-display text-base font-semibold text-ink">{title}</p>
      {description ? <p className="mt-1 max-w-sm text-sm text-muted">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className = "" }) {
  return <div className={cx("skeleton", className)} />;
}

export function Stat({ label, value, sub, icon: Icon, tone = "default" }) {
  const toneClass = {
    default: "text-ink",
    brand: "text-brand",
    accent: "text-accent",
    danger: "text-danger",
    success: "text-success",
    warn: "text-warn",
  }[tone];
  return (
    <div className="surface-card p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{label}</p>
        {Icon ? <Icon size={15} className="text-muted" /> : null}
      </div>
      <p className={cx("tabular mt-2 font-display text-2xl font-semibold tracking-tight", toneClass)}>{value}</p>
      {sub ? <p className="mt-1 text-[11px] leading-snug text-muted">{sub}</p> : null}
    </div>
  );
}

export function Divider({ className = "" }) {
  return <div className={cx("hairline", className)} />;
}
