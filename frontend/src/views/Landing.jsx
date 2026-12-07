import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  BarChart3,
  Bike,
  CheckCircle2,
  Cpu,
  Gauge,
  MapPin,
  QrCode,
  Radar,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Truck,
  Zap,
} from "lucide-react";
import { Brand } from "../components/Layout";
import { Badge } from "../components/ui";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { cx, minutes, number } from "../lib/format";

const CAPABILITIES = [
  {
    icon: Gauge,
    title: "ML ETA intelligence",
    body: "Four algorithms compete under five-fold cross-validation. The best pipeline scores every order on distance, traffic, weather, vehicle, batching and courier condition.",
  },
  {
    icon: QrCode,
    title: "Cryptographic proof of delivery",
    body: "An HMAC-SHA256 pass bound to the order, single-use and expiry-aware, replaces the numeric doorstep OTP. Tampered or replayed passes are rejected server-side.",
  },
  {
    icon: Radar,
    title: "Live operations tracking",
    body: "Courier positions stream from authenticated telemetry with WebSocket updates and a polling fallback, so the board keeps working on flaky mobile networks.",
  },
  {
    icon: Bike,
    title: "Courier application",
    body: "A mobile-first workspace with assignment accept/reject, pickup confirmation, QR scanning, exception reporting and personal delivery performance.",
  },
  {
    icon: BarChart3,
    title: "Operational analytics",
    body: "Zone performance, delay distribution, traffic and weather impact, courier leaderboards and model monitoring computed from persisted delivery records.",
  },
  {
    icon: ShieldCheck,
    title: "Enterprise access control",
    body: "Argon2id passwords, short-lived access tokens with rotating refresh sessions, five operational roles enforced on the server and a full audit trail.",
  },
];

const STAGES = [
  {
    icon: CheckCircle2,
    label: "01 · Pre-delivery",
    title: "Validate, price, assign",
    body: "The API re-prices every cart from the catalog, checks stock, picks the least-loaded courier and locks in an ETA with a confidence band and delay-risk score.",
  },
  {
    icon: Truck,
    label: "02 · In-transit",
    title: "Move with live evidence",
    body: "Pickup and departure timestamps, courier telemetry, exception logs and recalculated risk travel with the order. Delay warnings reach the customer in-app.",
  },
  {
    icon: QrCode,
    label: "03 · Post-delivery",
    title: "Verify, close, compare",
    body: "The courier scans the customer pass. The token is verified atomically, the order closes exactly once and actual time is compared with the prediction.",
  },
];

export default function Landing() {
  const { user, config, model } = useApp();
  const [prediction, setPrediction] = useState(null);
  const [predictionZone, setPredictionZone] = useState("indiranagar");
  const [form, setForm] = useState({ name: "", email: "", company: "", phone: "", message: "" });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(null);
  const [formError, setFormError] = useState(null);

  useEffect(() => {
    let active = true;
    setPrediction(null);
    api
      .predict({
        zone_id: predictionZone,
        traffic_density: "Jam",
        weather: "Stormy",
        vehicle_type: "Motorcycle",
        multiple_deliveries: 2,
      })
      .then((data) => active && setPrediction(data.prediction))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [predictionZone]);

  const submit = async (event) => {
    event.preventDefault();
    setSending(true);
    setFormError(null);
    try {
      const response = await api.contact(form);
      setSent(response.message);
      setForm({ name: "", email: "", company: "", phone: "", message: "" });
    } catch (error) {
      setFormError(error.message);
    } finally {
      setSending(false);
    }
  };

  const metrics = model?.metrics || {};

  return (
    <div className="bg-canvas">
      <header className="sticky top-0 z-40 border-b border-line bg-canvas/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
          <Brand />
          <nav className="hidden items-center gap-6 text-[12.5px] font-medium text-muted md:flex" aria-label="Marketing">
            <a href="#platform" className="transition hover:text-ink">
              Platform
            </a>
            <a href="#how" className="transition hover:text-ink">
              How it works
            </a>
            <a href="#eta" className="transition hover:text-ink">
              ETA intelligence
            </a>
            <a href="#security" className="transition hover:text-ink">
              Security
            </a>
            <a href="#contact" className="transition hover:text-ink">
              Contact
            </a>
          </nav>
          <div className="flex items-center gap-2">
            {user ? (
              <Link to="/store" className="btn btn-primary btn-sm">
                Open workspace <ArrowRight size={13} />
              </Link>
            ) : (
              <>
                <Link to="/login" className="btn btn-ghost btn-sm">
                  Sign in
                </Link>
                <Link to="/store" className="btn btn-primary btn-sm">
                  Start an order
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-[1200px] px-4 pb-16 pt-12 sm:px-6 sm:pt-16">
          <div className="grid gap-10 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
            <div className="animate-rise">
              <Badge tone="brand" icon={<Sparkles size={11} />}>
                Last-mile delivery platform
              </Badge>
              <h1 className="mt-4 max-w-2xl font-display text-[34px] font-semibold leading-[1.08] tracking-tight text-ink sm:text-[52px]">
                Intelligent last-mile delivery.{" "}
                <span className="text-brand">Predictable. Secure. Connected.</span>
              </h1>
              <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-muted">
                Zippy gives delivery businesses one operating system for the whole journey: a trained ETA engine,
                live courier visibility, IoT-ready telemetry and cryptographic proof that every handoff happened.
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-2.5">
                <Link to="/store" className="btn btn-primary">
                  Place a demo order <ArrowRight size={14} />
                </Link>
                <Link to="/track" className="btn btn-secondary">
                  <Radar size={14} /> Track a delivery
                </Link>
              </div>
              <dl className="mt-8 grid max-w-lg grid-cols-3 gap-3">
                {[
                  { label: "Model MAE", value: metrics.mae ? `${metrics.mae.toFixed(2)} min` : "—", note: "held-out, synthetic data" },
                  { label: "R² score", value: metrics.r2 ? metrics.r2.toFixed(3) : "—", note: "5-fold CV pipeline" },
                  { label: "Delivery zones", value: `${config?.zones?.length ?? 8}`, note: "Bengaluru pilot" },
                ].map((item) => (
                  <div key={item.label} className="rounded-xl border border-line bg-surface px-3 py-3">
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{item.label}</dt>
                    <dd className="tabular mt-1 font-display text-xl font-semibold text-ink">{item.value}</dd>
                    <p className="mt-0.5 text-[9.5px] leading-tight text-muted">{item.note}</p>
                  </div>
                ))}
              </dl>
            </div>

            <div className="animate-rise" style={{ animationDelay: "80ms" }}>
              <div className="surface-card overflow-hidden">
                <div className="flex items-center justify-between border-b border-line px-4 py-3">
                  <span className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                    <Activity size={13} /> Live ETA engine
                  </span>
                  <span className="chip chip-success">
                    <span className="live-dot" /> online
                  </span>
                </div>
                <div className="px-4 py-4">
                  <label className="field-label" htmlFor="landing-zone">
                    Delivery zone
                  </label>
                  <select
                    id="landing-zone"
                    className="field"
                    value={predictionZone}
                    onChange={(event) => setPredictionZone(event.target.value)}
                  >
                    {(config?.zones || []).map((zone) => (
                      <option key={zone.id} value={zone.id}>
                        {zone.name} · SLA {zone.sla_minutes} min
                      </option>
                    ))}
                  </select>

                  <div className="mt-4 flex items-end justify-between gap-3 rounded-xl border border-line bg-elevated px-3.5 py-3">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Predicted ETA</p>
                      <p className="tabular font-display text-[30px] font-semibold leading-none text-ink">
                        {prediction ? minutes(prediction.eta_minutes, 1) : "…"}
                      </p>
                      <p className="mt-1 text-[10.5px] text-muted">
                        {prediction
                          ? `typical ${number(prediction.uncertainty.low, 1)}–${number(prediction.uncertainty.high, 1)} min`
                          : "scoring the route"}
                      </p>
                    </div>
                    <div className="text-right text-[10.5px] text-muted">
                      <p className="flex items-center justify-end gap-1">
                        <MapPin size={11} /> {prediction ? `${number(prediction.distance_km, 2)} km` : "—"}
                      </p>
                      <p className="mt-1 flex items-center justify-end gap-1">
                        <ShieldCheck size={11} /> SLA {prediction?.sla_minutes ?? "—"} min
                      </p>
                      <p className="mt-1 font-semibold text-warn">
                        {prediction ? `${Math.round(prediction.risk_probability * 100)}% delay risk` : "—"}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 space-y-1.5">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                      Why this estimate
                    </p>
                    {(prediction?.factors || []).slice(0, 4).map((factor) => (
                      <div key={factor.label} className="flex items-center justify-between gap-2 text-[11.5px]">
                        <span className="truncate text-muted">{factor.label}</span>
                        <span
                          className={cx(
                            "tabular shrink-0 font-semibold",
                            factor.direction === "delay" ? "text-danger" : "text-success",
                          )}
                        >
                          {factor.impact > 0 ? "+" : ""}
                          {factor.impact} min
                        </span>
                      </div>
                    ))}
                    {!prediction ? <p className="text-[11px] text-muted">Loading explanation…</p> : null}
                  </div>
                  <p className="mt-3 text-[9.5px] leading-snug text-muted">
                    Jam traffic · stormy weather · 2 batched stops. Contributions come from live model
                    counterfactuals, not fixed copy.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="platform" className="border-y border-line bg-surface">
          <div className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6">
            <div className="max-w-2xl">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand">Platform</p>
              <h2 className="mt-2 font-display text-[26px] font-semibold tracking-tight text-ink sm:text-[32px]">
                Everything a last-mile operation needs, in one system.
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Customer storefront, courier app, dispatcher console and administrator controls share one API, one
                database and one permission model.
              </p>
            </div>
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {CAPABILITIES.map((item) => {
                const Icon = item.icon;
                return (
                  <article key={item.title} className="surface-card p-4 transition hover:border-muted">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-elevated text-brand">
                      <Icon size={17} />
                    </span>
                    <h3 className="mt-3 font-display text-[15px] font-semibold text-ink">{item.title}</h3>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">{item.body}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section id="how" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6">
          <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand">How it works</p>
              <h2 className="mt-2 font-display text-[26px] font-semibold tracking-tight text-ink sm:text-[32px]">
                Three stages. One auditable record.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                Every state change is validated by an explicit state machine and written with the actor, role and
                timestamp. Orders cannot skip a stage or be advanced twice.
              </p>
              <Link to="/store" className="btn btn-secondary mt-5">
                Try the customer flow <ArrowRight size={14} />
              </Link>
            </div>
            <ol className="space-y-3">
              {STAGES.map((stage) => {
                const Icon = stage.icon;
                return (
                  <li key={stage.label} className="surface-card flex gap-3.5 p-4">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-elevated text-brand">
                      <Icon size={18} />
                    </span>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{stage.label}</p>
                      <h3 className="mt-1 font-display text-[15px] font-semibold text-ink">{stage.title}</h3>
                      <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{stage.body}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>

        <section id="eta" className="border-y border-line bg-surface">
          <div className="mx-auto grid max-w-[1200px] gap-8 px-4 py-14 sm:px-6 lg:grid-cols-2 lg:items-center">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand">ETA intelligence</p>
              <h2 className="mt-2 font-display text-[26px] font-semibold tracking-tight text-ink sm:text-[32px]">
                An estimate you can explain line by line.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                Preprocessing lives inside the scikit-learn pipeline, so cross-validation never sees the target.
                Each prediction is decomposed against a benign baseline: every minute is attributed to a real
                counterfactual re-run of the live model.
              </p>
              <ul className="mt-5 space-y-2.5 text-[13px] text-muted">
                {[
                  "Linear Regression, Random Forest, Gradient Boosting and XGBoost compared on a held-out set.",
                  "Haversine distance, peak-hour and weekend flags, prep time, traffic, weather, festival and batching.",
                  "Prediction latency, distribution drift and operational MAE tracked separately from training metrics.",
                  "Synthetic evaluation is labelled as such everywhere — never presented as real-world accuracy.",
                ].map((line) => (
                  <li key={line} className="flex gap-2">
                    <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-success" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="surface-card p-4">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                  Explanation ledger
                </span>
                <Badge tone="accent">{prediction?.model || "model"}</Badge>
              </div>
              <p className="tabular mt-3 font-display text-[32px] font-semibold leading-none text-ink">
                {prediction ? minutes(prediction.eta_minutes, 1) : "…"}
              </p>
              <p className="mt-1 text-[11px] text-muted">
                {prediction
                  ? `baseline ${minutes(prediction.baseline.predicted_minutes, 1)} · ${number(prediction.baseline.travel_minutes, 1)} min travel · ${number(prediction.baseline.prep_minutes, 1)} min prep`
                  : "Calculating decomposition"}
              </p>
              <div className="mt-4 space-y-2">
                {(prediction?.factors || []).map((factor) => {
                  const magnitude = Math.min(100, Math.abs(factor.impact) * 8);
                  return (
                    <div key={factor.label}>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="truncate text-muted">{factor.label}</span>
                        <span className="tabular font-semibold text-ink">
                          {factor.impact > 0 ? "+" : ""}
                          {factor.impact} min
                        </span>
                      </div>
                      <div className="progress-track mt-1">
                        <div
                          className="progress-fill"
                          style={{
                            width: `${magnitude}%`,
                            background: factor.direction === "delay" ? "var(--danger)" : "var(--success)",
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 border-t border-line pt-2 text-[9.5px] leading-snug text-muted">
                Interaction residual {prediction ? `${prediction.interaction_residual} min` : "—"}. Uncertainty is a
                residual band from synthetic validation, not a calibrated guarantee.
              </p>
            </div>
          </div>
        </section>

        <section id="security" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand">Security</p>
              <h2 className="mt-2 font-display text-[26px] font-semibold tracking-tight text-ink sm:text-[32px]">
                Proof, not promises, at the doorstep.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                Delivery passes are signed with a server-only key, bound to one order, stored only as a digest, and
                redeemed with a conditional database write so two scans cannot both succeed.
              </p>
              <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
                {[
                  ["Role-based access", "Five roles enforced by the API, not by hidden buttons."],
                  ["Argon2id passwords", "Short-lived access tokens and rotating refresh sessions."],
                  ["Rate limiting", "Login, QR verification and telemetry endpoints are throttled."],
                  ["Audit trail", "Privileged actions carry actor, role, IP and request id."],
                ].map(([title, body]) => (
                  <div key={title} className="surface-card-soft p-3">
                    <p className="text-[12px] font-semibold text-ink">{title}</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-muted">{body}</p>
                  </div>
                ))}
              </div>
            </div>
            <div className="hero-panel rounded-2xl p-5">
              <div className="relative z-10">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                    <ShieldCheck size={13} /> Delivery pass contract
                  </span>
                  <Badge tone="success">single use</Badge>
                </div>
                <pre className="mt-3 overflow-x-auto rounded-xl border border-line bg-surface px-3.5 py-3 font-mono text-[10.5px] leading-relaxed text-muted">
{`ZIPPY-POD|v2|<order_id>|<nonce>|<signature>

signature = HMAC-SHA256(key, "v2|order|nonce")
stored    = SHA-256(signature)   // raw token never persisted
verify    = constant-time compare -> atomic claim -> close order`}
                </pre>
                <ul className="mt-4 space-y-2 text-[12px] text-muted">
                  {[
                    "Expired, revoked, replayed and cross-order passes are rejected.",
                    "Failed scans are counted and the pass locks after repeated abuse.",
                    "Courier identity is recorded with the verification timestamp.",
                  ].map((line) => (
                    <li key={line} className="flex gap-2">
                      <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-success" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section className="border-y border-line bg-surface">
          <div className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6">
            <div className="grid gap-6 lg:grid-cols-[1fr_1fr] lg:items-center">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand">For delivery businesses</p>
                <h2 className="mt-2 font-display text-[26px] font-semibold tracking-tight text-ink sm:text-[32px]">
                  Fewer support calls. Cleaner handoffs. Sharper dispatch.
                </h2>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  { icon: Gauge, title: "Promise what you can keep", body: "Zone-aware ETAs with risk flags instead of a flat estimate." },
                  { icon: ShieldCheck, title: "Dispute-proof delivery", body: "Every completion carries a verified, single-use proof token." },
                  { icon: Smartphone, title: "Couriers keep moving", body: "Large-target mobile flow that works on congested networks." },
                  { icon: Cpu, title: "Grow into IoT", body: "Device keys and validated telemetry ingestion ready for GPS units and ESP32 nodes." },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.title} className="surface-card p-3.5">
                      <Icon size={16} className="text-brand" />
                      <p className="mt-2 text-[12.5px] font-semibold text-ink">{item.title}</p>
                      <p className="mt-0.5 text-[11px] leading-snug text-muted">{item.body}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <section id="contact" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6">
          <div className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand">Contact</p>
              <h2 className="mt-2 font-display text-[26px] font-semibold tracking-tight text-ink sm:text-[32px]">
                Talk to the team behind Zippy.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                Tell us about your fleet, zones and handoff process. Enquiries are logged in the platform and answered
                from the operations mailbox when email delivery is configured.
              </p>
              <p className="mt-4 text-[11px] leading-relaxed text-muted">
                This is a pilot deployment. Capacity, certifications and response-time commitments are agreed per
                engagement and are not claimed on this page.
              </p>
            </div>
            <form onSubmit={submit} className="surface-card space-y-3 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="field-label">Name</span>
                  <input
                    required
                    className="field"
                    value={form.name}
                    onChange={(event) => setForm({ ...form, name: event.target.value })}
                    placeholder="Your name"
                  />
                </label>
                <label className="block">
                  <span className="field-label">Work email</span>
                  <input
                    required
                    type="email"
                    className="field"
                    value={form.email}
                    onChange={(event) => setForm({ ...form, email: event.target.value })}
                    placeholder="you@company.com"
                  />
                </label>
                <label className="block">
                  <span className="field-label">Company</span>
                  <input
                    className="field"
                    value={form.company}
                    onChange={(event) => setForm({ ...form, company: event.target.value })}
                    placeholder="Logistics Co."
                  />
                </label>
                <label className="block">
                  <span className="field-label">Phone</span>
                  <input
                    className="field"
                    value={form.phone}
                    onChange={(event) => setForm({ ...form, phone: event.target.value })}
                    placeholder="+91"
                  />
                </label>
              </div>
              <label className="block">
                <span className="field-label">What are you trying to solve?</span>
                <textarea
                  required
                  rows={4}
                  className="field"
                  value={form.message}
                  onChange={(event) => setForm({ ...form, message: event.target.value })}
                  placeholder="Fleet size, zones, current handoff process…"
                />
              </label>
              {formError ? <p className="text-[11.5px] text-danger">{formError}</p> : null}
              {sent ? <p className="text-[11.5px] text-success">{sent}</p> : null}
              <button type="submit" disabled={sending} className="btn btn-primary w-full">
                {sending ? "Sending…" : "Send enquiry"} <ArrowRight size={14} />
              </button>
            </form>
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-4 px-4 py-8 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div>
            <Brand compact />
            <p className="mt-2 max-w-sm text-[11px] leading-relaxed text-muted">
              Zippy Delivery — intelligent last-mile delivery platform. Bengaluru pilot deployment.
            </p>
          </div>
          <nav className="flex flex-wrap gap-x-5 gap-y-2 text-[11.5px] text-muted" aria-label="Footer">
            <Link to="/store" className="hover:text-ink">
              Store
            </Link>
            <Link to="/track" className="hover:text-ink">
              Track
            </Link>
            <Link to="/login" className="hover:text-ink">
              Sign in
            </Link>
            <Link to="/privacy" className="hover:text-ink">
              Privacy
            </Link>
            <Link to="/terms" className="hover:text-ink">
              Terms
            </Link>
            <a href="/api/docs" className="hover:text-ink">
              API docs
            </a>
          </nav>
        </div>
        <div className="border-t border-line px-4 py-4 text-center text-[10px] text-muted">
          © {new Date().getFullYear()} Zippy Delivery. Model metrics shown are held-out results on synthetic data.
        </div>
      </footer>
    </div>
  );
}
