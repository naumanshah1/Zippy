import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Bike,
  Clock,
  CloudSun,
  Gauge,
  MapPin,
  Minus,
  Package,
  Plus,
  QrCode,
  Route,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Truck,
  Zap,
} from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { Badge, Field, RiskBadge, Skeleton, Spinner, Toggle } from "../components/ui";
import { EtaGauge } from "../components/Charts";
import { cx, inr, minutes, number, weightLabel } from "../lib/format";

const TRAFFIC_OPTIONS = ["Low", "Medium", "High", "Jam"];
const WEATHER_OPTIONS = ["Sunny", "Cloudy", "Fog", "Stormy"];
const VEHICLE_OPTIONS = ["Motorcycle", "Scooter", "Bicycle"];

function OptionRow({ options, value, onChange }) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => onChange(option)}
          className={cx(
            "rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition",
            value === option
              ? "border-brand bg-brand-bg text-brand-ink"
              : "border-line bg-canvas text-muted hover:border-muted hover:text-ink",
          )}
        >
          {option}
        </button>
      ))}
    </div>
  );
}

function ProductVisual({ product }) {
  const palette = {
    "Meals & Food": "from-amber-400/25 to-orange-500/10",
    "Daily Groceries": "from-emerald-400/25 to-lime-500/10",
    "Express Parcels": "from-sky-400/25 to-cyan-500/10",
  };
  return (
    <div
      className={cx(
        "relative flex h-[104px] items-center justify-center overflow-hidden rounded-xl border border-line bg-gradient-to-br",
        palette[product.category] || "from-slate-400/20 to-slate-500/10",
      )}
    >
      <span className="text-[42px] leading-none drop-shadow-sm transition-transform duration-300 group-hover:scale-110">
        {product.emoji}
      </span>
      <span className="chip absolute left-2 top-2 border-line bg-canvas text-[9.5px]">
        {product.category}
      </span>
    </div>
  );
}

export default function Storefront() {
  const { config, model, loading, loadError, notify } = useApp();
  const navigate = useNavigate();
  const cartRef = useRef(null);

  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState({});
  const [placing, setPlacing] = useState(false);
  const [prediction, setPrediction] = useState(null);
  const [predicting, setPredicting] = useState(false);
  const [predictError, setPredictError] = useState(null);
  const [form, setForm] = useState({
    customer_name: "",
    customer_phone: "",
    customer_email: "",
    address: "",
    notes: "",
    zone_id: "",
    traffic_density: "Low",
    weather: "Sunny",
    vehicle_type: "Motorcycle",
    festival: false,
    multiple_deliveries: 0,
    payment_method: "COD",
  });

  useEffect(() => {
    if (config && !form.zone_id) {
      setForm((current) => ({ ...current, zone_id: config.zones[0].id }));
    }
  }, [config, form.zone_id]);

  const products = config?.products ?? [];
  const zones = config?.zones ?? [];
  const zone = zones.find((item) => item.id === form.zone_id) || zones[0];

  const cartLines = useMemo(
    () =>
      Object.entries(cart)
        .map(([productId, quantity]) => {
          const product = products.find((item) => item.id === productId);
          return product && quantity > 0 ? { product, quantity } : null;
        })
        .filter(Boolean),
    [cart, products],
  );

  const totals = useMemo(() => {
    const subtotal = cartLines.reduce((sum, line) => sum + line.product.price * line.quantity, 0);
    const weight = cartLines.reduce((sum, line) => sum + line.product.weight_g * line.quantity, 0);
    const quantity = cartLines.reduce((sum, line) => sum + line.quantity, 0);
    const prep = cartLines.length
      ? Math.min(45, Math.max(...cartLines.map((line) => line.product.prep_time)) + Math.max(0, quantity - 1) * 1.5)
      : 0;
    const orderType = cartLines[0]?.product.category || "Meals & Food";
    const deliveryFee = subtotal >= 499 ? 0 : zone?.delivery_fee ?? 29;
    const tax = Math.round(subtotal * 5) / 100;
    const total = Math.round((subtotal + deliveryFee + tax) * 100) / 100;
    return { subtotal, weight, quantity, prep, orderType, deliveryFee, tax, total };
  }, [cartLines, zone]);

  const addProduct = (productId, delta) => {
    setCart((current) => {
      const next = { ...current };
      const value = (next[productId] || 0) + delta;
      if (value <= 0) delete next[productId];
      else next[productId] = Math.min(10, value);
      return next;
    });
  };

  const cartSignature = cartLines.map((line) => `${line.product.id}:${line.quantity}`).join(",");

  useEffect(() => {
    if (!config || !form.zone_id) return undefined;
    let active = true;
    setPredicting(true);
    setPredictError(null);
    const timer = window.setTimeout(async () => {
      try {
        const result = await api.predict({
          zone_id: form.zone_id,
          traffic_density: form.traffic_density,
          weather: form.weather,
          vehicle_type: form.vehicle_type,
          festival: form.festival,
          multiple_deliveries: form.multiple_deliveries,
          order_type: totals.orderType,
          prep_time_min: totals.prep || 16,
        });
        if (active) setPrediction(result.prediction);
      } catch (error) {
        if (active) setPredictError(error.message);
      } finally {
        if (active) setPredicting(false);
      }
    }, 320);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    config,
    form.zone_id,
    form.traffic_density,
    form.weather,
    form.vehicle_type,
    form.festival,
    form.multiple_deliveries,
    totals.orderType,
    totals.prep,
    cartSignature,
  ]);

  const filtered = products.filter((product) => {
    const matchesCategory = category === "All" || product.category === category;
    const needle = search.trim().toLowerCase();
    const matchesSearch =
      !needle ||
      product.name.toLowerCase().includes(needle) ||
      product.description.toLowerCase().includes(needle);
    return matchesCategory && matchesSearch;
  });

  const canPlace =
    cartLines.length > 0 && form.customer_name.trim().length > 1 && form.address.trim().length > 3 && !placing;

  const placeOrder = async () => {
    if (!canPlace) {
      notify("Add items, a customer name and a drop address before placing the order.", "error");
      return;
    }
    setPlacing(true);
    try {
      const order = await api.createOrder({
        items: cartLines.map((line) => ({ product_id: line.product.id, quantity: line.quantity })),
        zone_id: form.zone_id,
        customer_name: form.customer_name,
        customer_phone: form.customer_phone || "+91 90000 00000",
        customer_email: form.customer_email,
        address: form.address,
        notes: form.notes,
        delivery_instructions: form.notes,
        traffic_density: form.traffic_density,
        weather: form.weather,
        vehicle_type: form.vehicle_type,
        festival: form.festival,
        multiple_deliveries: Number(form.multiple_deliveries),
        payment_method: form.payment_method,
      });
      notify(
        `${order.code} confirmed · ${inr(order.pricing.total)} · courier ${order.courier.name} assigned · QR delivery pass ready.`,
      );
      navigate(`/track/${order.code}`);
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setPlacing(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-64 w-full" />
        <div className="grid gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} className="h-52" />
          ))}
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="surface-card mx-auto mt-10 max-w-lg p-8 text-center">
        <p className="font-display text-lg font-semibold text-ink">Could not reach the Zippy API</p>
        <p className="mt-2 text-sm text-muted">{loadError}</p>
        <p className="mt-3 text-xs text-muted">
          Start the backend with <code className="rounded bg-elevated px-1.5 py-0.5">python run.py</code> and refresh.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-7">
      {/* Hero */}
      <section className="hero-panel animate-rise rounded-3xl px-5 py-7 sm:px-8 sm:py-9">
        <div className="relative z-10 grid gap-8 lg:grid-cols-[1.25fr_0.75fr] lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="brand" icon={<Zap size={11} />}>
                Bengaluru last-mile pilot
              </Badge>
              <Badge tone="accent" icon={<Sparkles size={11} />}>
                {model?.best_model || "ML"} ETA engine
              </Badge>
            </div>
            <h1 className="mt-4 max-w-xl font-display text-[32px] font-semibold leading-[1.1] tracking-tight text-ink sm:text-[42px]">
              Hot meals, fresh groceries &amp; parcels — delivered with{" "}
              <span className="relative whitespace-nowrap text-brand">
                verifiable proof.
                <span
                  className="absolute -bottom-1 left-0 h-[3px] w-full rounded-full"
                  style={{ background: "color-mix(in srgb, var(--brand) 32%, transparent)" }}
                />
              </span>
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted sm:text-[15px]">
              Zippy unifies pre-delivery validation, live in-transit tracking and QR-verified handoff. Every order
              is scored by a trained scikit-learn / XGBoost pipeline using distance, traffic, weather and courier
              telemetry — no numeric OTP at the doorstep.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => document.getElementById("catalog")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                className="btn btn-primary"
              >
                <ShoppingBag size={15} /> Browse the catalog
              </button>
              <Link to="/track" className="btn btn-secondary">
                <Truck size={15} /> Track a live order
              </Link>
            </div>
            <div className="mt-6 grid max-w-lg grid-cols-3 gap-3">
              {[
                { label: "Model MAE", value: model?.metrics?.mae ? `${model.metrics.mae.toFixed(1)} min` : "—" },
                { label: "R² score", value: model?.metrics?.r2 ? model.metrics.r2.toFixed(3) : "—" },
                { label: "Delivery zones", value: `${zones.length} hubs` },
              ].map((stat) => (
                <div key={stat.label} className="rounded-xl border border-line bg-surface px-3 py-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{stat.label}</p>
                  <p className="tabular mt-1 font-display text-lg font-semibold text-ink">{stat.value}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="relative">
            <div className="surface-card relative z-10 overflow-hidden p-4">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                  <QrCode size={13} /> Proof of delivery
                </span>
                <Badge tone="success">OTP-free</Badge>
              </div>
              <div className="mt-3 flex items-center gap-4">
                <div className="qr-frame shrink-0">
                  <svg width="76" height="76" viewBox="0 0 76 76" aria-hidden="true">
                    <rect width="76" height="76" fill="#fff" />
                    {[0, 1, 2, 3, 4, 5, 6].map((row) =>
                      [0, 1, 2, 3, 4, 5, 6].map((col) => {
                        const filled = (row * 7 + col * 3) % 5 < 2 || (row < 3 && col < 3) || (row < 3 && col > 3);
                        return filled ? (
                          <rect key={`${row}-${col}`} x={4 + col * 10} y={4 + row * 10} width="8" height="8" rx="1" fill="#0f172a" />
                        ) : null;
                      }),
                    )}
                  </svg>
                </div>
                <div className="min-w-0">
                  <p className="font-mono text-[10.5px] leading-relaxed text-muted">
                    ZIPPY-POD|ZPY7A3F9C1B2|
                    <br />
                    <span className="text-brand">9f2c…e41d</span>
                  </p>
                  <p className="mt-2 text-[11px] leading-snug text-muted">
                    Courier scans the customer QR at handoff. Tokens are SHA-256 signed and single-order bound.
                  </p>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-3 rounded-lg border border-line bg-elevated px-3 py-2">
                <ShieldCheck size={16} className="text-success" />
                <div>
                  <p className="text-[11px] font-semibold text-ink">Tamper-evident handoff</p>
                  <p className="text-[10px] text-muted">Invalid tokens rejected · exact completion timestamp</p>
                </div>
              </div>
            </div>
            <div className="absolute -bottom-3 -right-3 -z-0 h-full w-full rounded-2xl border border-line bg-elevated" />
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Catalog */}
        <section id="catalog" className="scroll-mt-24 lg:col-span-8">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-xl font-semibold tracking-tight text-ink">Local catalog</h2>
              <p className="text-xs text-muted">{filtered.length} items · fresh from Bengaluru micro-hubs</p>
            </div>
            <label className="relative w-full sm:w-64">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search dosa, milk, parcel…"
                className="field pl-8"
                aria-label="Search catalog"
              />
            </label>
          </div>

          <div className="mb-4 flex flex-wrap gap-1.5">
            {["All", ...(config?.categories ?? [])].map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setCategory(item)}
                className={cx(
                  "rounded-full border px-3 py-1.5 text-[11.5px] font-semibold transition",
                  category === item
                    ? "border-brand bg-brand-bg text-brand-ink"
                    : "border-line bg-surface text-muted hover:border-muted hover:text-ink",
                )}
              >
                {item}
                {item !== "All" ? (
                  <span className="ml-1.5 opacity-60">{products.filter((product) => product.category === item).length}</span>
                ) : null}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((product, index) => {
              const quantity = cart[product.id] || 0;
              return (
                <article
                  key={product.id}
                  className="surface-card group animate-rise flex flex-col p-3 transition hover:border-muted"
                  style={{ animationDelay: `${Math.min(index * 35, 240)}ms` }}
                >
                  <ProductVisual product={product} />
                  <div className="mt-3 flex flex-1 flex-col">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-[13.5px] font-semibold leading-snug text-ink">{product.name}</h3>
                      <span className="tabular shrink-0 font-display text-[13.5px] font-semibold text-brand">
                        {inr(product.price)}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-muted">{product.description}</p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[10px] text-muted">
                      <span className="flex items-center gap-1">
                        <Clock size={11} /> {product.prep_time} min prep
                      </span>
                      <span className="flex items-center gap-1">
                        <Package size={11} /> {weightLabel(product.weight_g)}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
                      <span className="text-[10.5px] text-muted">In stock · hub ready</span>
                      {quantity === 0 ? (
                        <button
                          type="button"
                          onClick={() => addProduct(product.id, 1)}
                          className="btn btn-secondary btn-sm"
                        >
                          <Plus size={13} /> Add
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => addProduct(product.id, -1)}
                            className="icon-btn h-7 w-7"
                            aria-label={`Remove one ${product.name}`}
                          >
                            <Minus size={12} />
                          </button>
                          <span className="tabular w-4 text-center text-[12px] font-semibold text-ink">{quantity}</span>
                          <button
                            type="button"
                            onClick={() => addProduct(product.id, 1)}
                            className="btn btn-primary h-7 w-7 !p-0"
                            aria-label={`Add one ${product.name}`}
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {filtered.length === 0 ? (
            <div className="surface-card mt-3 p-10 text-center">
              <p className="text-sm font-semibold text-ink">No catalog items match “{search}”</p>
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setCategory("All");
                }}
                className="btn btn-secondary btn-sm mt-3"
              >
                Reset filters
              </button>
            </div>
          ) : null}
        </section>

        {/* Checkout */}
        <aside ref={cartRef} className="scroll-mt-24 lg:col-span-4">
          <div className="surface-card lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div className="flex items-center gap-2">
                <ShoppingBag size={16} className="text-brand" />
                <h2 className="font-display text-sm font-semibold text-ink">Your cart</h2>
                <Badge>{totals.quantity} item{totals.quantity === 1 ? "" : "s"}</Badge>
              </div>
              {cartLines.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setCart({})}
                  className="btn btn-ghost btn-sm !px-2 text-danger"
                  aria-label="Clear cart"
                >
                  <Trash2 size={13} />
                </button>
              ) : null}
            </div>

            <div className="max-h-[240px] overflow-y-auto px-4 py-3">
              {cartLines.length === 0 ? (
                <div className="py-6 text-center">
                  <span className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-elevated text-muted">
                    <ShoppingBag size={18} />
                  </span>
                  <p className="text-[12.5px] font-semibold text-ink">Cart is empty</p>
                  <p className="mt-1 text-[11px] text-muted">Add a meal, grocery or parcel to simulate an order.</p>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {cartLines.map((line) => (
                    <li key={line.product.id} className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-elevated text-base">
                        {line.product.emoji}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-semibold text-ink">{line.product.name}</p>
                        <p className="text-[10.5px] text-muted">
                          {inr(line.product.price)} × {line.quantity}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => addProduct(line.product.id, -1)}
                          className="icon-btn h-6 w-6"
                          aria-label="Decrease quantity"
                        >
                          <Minus size={10} />
                        </button>
                        <span className="tabular w-4 text-center text-[11px] text-ink">{line.quantity}</span>
                        <button
                          type="button"
                          onClick={() => addProduct(line.product.id, 1)}
                          className="btn btn-secondary h-6 w-6 !p-0"
                          aria-label="Increase quantity"
                        >
                          <Plus size={10} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="border-t border-line px-4 py-3">
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <span className="text-muted">Subtotal</span>
                <span className="tabular text-right font-semibold text-ink">{inr(totals.subtotal)}</span>
                <span className="text-muted">Delivery fee</span>
                <span className="tabular text-right font-semibold text-ink">
                  {totals.deliveryFee ? inr(totals.deliveryFee) : "Free"}
                </span>
                <span className="text-muted">GST (5%)</span>
                <span className="tabular text-right font-semibold text-ink">{inr(totals.tax)}</span>
                <span className="text-muted">Total weight</span>
                <span className="tabular text-right font-semibold text-ink">{weightLabel(totals.weight || 0)}</span>
                <span className="text-muted">Est. prep</span>
                <span className="tabular text-right font-semibold text-ink">
                  {totals.prep ? `${number(totals.prep, 1)} min` : "—"}
                </span>
              </div>
            </div>

            <div className="space-y-3 border-t border-line px-4 py-3.5">
              <div className="grid grid-cols-2 gap-2">
                <Field label="Customer">
                  <input
                    value={form.customer_name}
                    onChange={(event) => setForm({ ...form, customer_name: event.target.value })}
                    placeholder="Ananya Iyer"
                    className="field"
                  />
                </Field>
                <Field label="Phone">
                  <input
                    value={form.customer_phone}
                    onChange={(event) => setForm({ ...form, customer_phone: event.target.value })}
                    placeholder="+91 98860 41221"
                    className="field"
                  />
                </Field>
              </div>
              <Field label="Drop address">
                <input
                  value={form.address}
                  onChange={(event) => setForm({ ...form, address: event.target.value })}
                  placeholder="Flat 4B, 12th Main…"
                  className="field"
                />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Email (receipt)">
                  <input
                    type="email"
                    value={form.customer_email}
                    onChange={(event) => setForm({ ...form, customer_email: event.target.value })}
                    placeholder="you@example.com"
                    className="field"
                  />
                </Field>
                <Field label="Delivery instructions">
                  <input
                    value={form.notes}
                    onChange={(event) => setForm({ ...form, notes: event.target.value })}
                    placeholder="Leave at the door"
                    className="field"
                  />
                </Field>
              </div>
              <Field
                label="Payment method"
                hint={
                  config?.payments?.online_enabled
                    ? "Online payments are verified by a signed provider webhook."
                    : "Online payment is disabled on this deployment — cash on delivery is available."
                }
              >
                <div className="flex gap-1">
                  {[
                    { id: "COD", label: "Cash on delivery" },
                    { id: "ONLINE", label: "Pay online", disabled: !config?.payments?.online_enabled },
                  ].map((method) => (
                    <button
                      key={method.id}
                      type="button"
                      disabled={method.disabled}
                      onClick={() => setForm({ ...form, payment_method: method.id })}
                      className={cx(
                        "rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition disabled:opacity-45",
                        form.payment_method === method.id
                          ? "border-brand bg-brand-bg text-brand-ink"
                          : "border-line bg-canvas text-muted hover:border-muted hover:text-ink",
                      )}
                    >
                      {method.label}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Delivery zone" hint={zone ? `${zone.hub} → ${zone.name} · ${zone.city_type}` : ""}>
                <select
                  value={form.zone_id}
                  onChange={(event) => setForm({ ...form, zone_id: event.target.value })}
                  className="field"
                >
                  {zones.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · {item.city_type} · SLA {item.sla_minutes}m
                    </option>
                  ))}
                </select>
              </Field>

              <div className="grid grid-cols-2 gap-2">
                <Field label="Road traffic">
                  <OptionRow
                    options={TRAFFIC_OPTIONS}
                    value={form.traffic_density}
                    onChange={(value) => setForm({ ...form, traffic_density: value })}
                  />
                </Field>
                <Field label="Weather">
                  <OptionRow
                    options={WEATHER_OPTIONS}
                    value={form.weather}
                    onChange={(value) => setForm({ ...form, weather: value })}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Field label="Vehicle">
                  <OptionRow
                    options={VEHICLE_OPTIONS}
                    value={form.vehicle_type}
                    onChange={(value) => setForm({ ...form, vehicle_type: value })}
                  />
                </Field>
                <Field label="Batched stops">
                  <OptionRow
                    options={[0, 1, 2, 3]}
                    value={form.multiple_deliveries}
                    onChange={(value) => setForm({ ...form, multiple_deliveries: value })}
                  />
                </Field>
              </div>

              <Toggle
                checked={form.festival}
                onChange={(value) => setForm({ ...form, festival: value })}
                label="Festival period"
                description="Adds demand surge & crowd delays"
              />
            </div>

            <div className="border-t border-line bg-elevated px-4 py-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                  <Gauge size={12} /> Live ML estimate
                </span>
                {predicting ? <Spinner size={12} className="text-brand" /> : prediction ? <RiskBadge level={prediction.risk_level} /> : null}
              </div>

              {predictError ? (
                <p className="text-[11px] text-danger">{predictError}</p>
              ) : prediction ? (
                <div>
                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <p className="tabular font-display text-[26px] font-semibold leading-none text-ink">
                        {minutes(prediction.eta_minutes, 1)}
                      </p>
                      <p className="mt-1 text-[10.5px] text-muted">
                        Confidence {number(prediction.confidence_low, 1)}–{number(prediction.confidence_high, 1)} min
                      </p>
                    </div>
                    <div className="text-right text-[10.5px] text-muted">
                      <p className="flex items-center justify-end gap-1">
                        <Route size={11} /> {number(prediction.distance_km, 2)} km
                      </p>
                      <p className="flex items-center justify-end gap-1">
                        <Clock size={11} /> SLA {prediction.sla_minutes} min
                      </p>
                    </div>
                  </div>
                  <div className="mt-2.5">
                    <EtaGauge
                      low={prediction.confidence_low}
                      high={prediction.confidence_high}
                      eta={prediction.eta_minutes}
                      sla={prediction.sla_minutes}
                    />
                  </div>
                  <p className="mt-2 line-clamp-2 text-[10.5px] leading-snug text-muted">{prediction.summary}</p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Skeleton className="h-7 w-28" />
                  <Skeleton className="h-2 w-full" />
                </div>
              )}

              <button type="button" onClick={placeOrder} disabled={!canPlace} className="btn btn-primary mt-3 w-full">
                {placing ? (
                  <>
                    <Spinner size={15} /> Placing &amp; scoring…
                  </>
                ) : (
                  <>
                    <Zap size={15} /> Place order · {inr(totals.total)}
                    <ArrowRight size={14} />
                  </>
                )}
              </button>
              <p className="mt-2 flex items-center justify-center gap-1 text-[9.5px] text-muted">
                <ShieldCheck size={10} /> Generates a signed QR pass instantly — no OTP.
              </p>
            </div>
          </div>
        </aside>
      </div>

      <section className="grid gap-3 sm:grid-cols-3">
        {[
          {
            icon: Bike,
            title: "01 · Pre-delivery",
            text: "Order validated, ML ETA scored, courier matched, QR pass signed.",
          },
          {
            icon: Truck,
            title: "02 · In-transit",
            text: "Live stage timeline with delay-risk alerts and exception logging.",
          },
          {
            icon: QrCode,
            title: "03 · Post-delivery",
            text: "Courier scans the customer QR; token verified and handoff closed.",
          },
        ].map((step) => {
          const Icon = step.icon;
          return (
            <div key={step.title} className="surface-card flex items-start gap-3 p-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-elevated text-brand">
                <Icon size={17} />
              </span>
              <div>
                <p className="font-display text-[13px] font-semibold text-ink">{step.title}</p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{step.text}</p>
              </div>
            </div>
          );
        })}
      </section>

      <div className="flex items-center justify-center gap-4 pb-2 text-[10.5px] text-muted">
        <span className="flex items-center gap-1.5">
          <MapPin size={12} /> {zones.length} Bengaluru zones
        </span>
        <span className="flex items-center gap-1.5">
          <CloudSun size={12} /> Weather-aware routing
        </span>
        <span className="flex items-center gap-1.5">
          <Gauge size={12} /> {model?.rows ? `${model.rows.toLocaleString("en-IN")}-row training set` : "5-fold CV"}
        </span>
      </div>
    </div>
  );
}
