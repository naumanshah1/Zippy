import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Boxes,
  BrainCircuit,
  CheckCircle2,
  Clock,
  Database,
  FlaskConical,
  Gauge,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { FeatureBars, MiniBars, ScatterPlot } from "../components/Charts";
import { Badge, EmptyState, PageHeader, Skeleton, Spinner, Stat } from "../components/ui";
import { cx, minutes, number } from "../lib/format";

const PIPELINE = [
  {
    title: "Raw order features",
    detail: "Domain fields: courier, coordinates, timestamps, weather, traffic, vehicle, batching, festival.",
    icon: Database,
  },
  {
    title: "Feature engineering",
    detail: "Haversine distance, hour of day, peak-hour & weekend flags, prep-time estimate — all stateless.",
    icon: BrainCircuit,
  },
  {
    title: "ColumnTransformer",
    detail: "Median imputation + standard scaling for numerics, most-frequent + one-hot for categoricals.",
    icon: Boxes,
  },
  {
    title: "5-fold CV & selection",
    detail: "Linear Regression, Random Forest, Gradient Boosting and XGBoost scored on MAE / RMSE / R².",
    icon: FlaskConical,
  },
];

function Leaderboard({ metadata }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] border-collapse text-left">
        <thead>
          <tr className="border-b border-line text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
            <th className="px-3 py-2.5">Model</th>
            <th className="px-3 py-2.5">CV MAE</th>
            <th className="px-3 py-2.5">CV RMSE</th>
            <th className="px-3 py-2.5">CV R²</th>
            <th className="px-3 py-2.5">Test MAE</th>
            <th className="px-3 py-2.5">Test RMSE</th>
            <th className="px-3 py-2.5">Test R²</th>
            <th className="px-3 py-2.5 text-right">Fit</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {metadata.leaderboard.map((row) => {
            const isBest = row.name === metadata.best_model;
            return (
              <tr
                key={row.name}
                className={cx("text-[11.5px]", isBest && "font-medium")}
                style={isBest ? { background: "color-mix(in srgb, var(--brand) 7%, transparent)" } : undefined}
              >
                <td className="px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className={cx("h-1.5 w-1.5 rounded-full", isBest ? "bg-brand" : "bg-line")} />
                    <span className={cx("font-semibold", isBest ? "text-ink" : "text-muted")}>{row.name}</span>
                    {isBest ? <Badge tone="brand">Best</Badge> : null}
                  </div>
                </td>
                <td className="tabular px-3 py-2.5 text-muted">{number(row.cv_mae, 2)}</td>
                <td className="tabular px-3 py-2.5 text-muted">{number(row.cv_rmse, 2)}</td>
                <td className="tabular px-3 py-2.5 text-muted">{number(row.cv_r2, 3)}</td>
                <td className={cx("tabular px-3 py-2.5 font-semibold", isBest ? "text-ink" : "text-muted")}>
                  {number(row.test_mae, 2)}
                </td>
                <td className={cx("tabular px-3 py-2.5", isBest ? "text-ink" : "text-muted")}>{number(row.test_rmse, 2)}</td>
                <td className={cx("tabular px-3 py-2.5", isBest ? "text-ink" : "text-muted")}>{number(row.test_r2, 3)}</td>
                <td className="tabular px-3 py-2.5 text-right text-muted">{number(row.fit_seconds, 1)}s</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function Analytics() {
  const { model, refreshModel, notify } = useApp();
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [training, setTraining] = useState(false);
  const [rows, setRows] = useState(5000);

  const loadAnalytics = useCallback(async () => {
    try {
      const data = await api.analytics();
      setAnalytics(data);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAnalytics();
    const interval = window.setInterval(loadAnalytics, 25000);
    return () => window.clearInterval(interval);
  }, [loadAnalytics]);

  const retrain = async () => {
    setTraining(true);
    try {
      const response = await api.retrain({ rows, seed: 42 });
      await refreshModel();
      await loadAnalytics();
      notify(
        `Model retrained · ${response.metadata.best_model} wins with MAE ${number(response.metadata.metrics.mae, 2)} min.`,
      );
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setTraining(false);
    }
  };

  const metrics = model?.metrics;
  const maxImportance = model?.feature_importance?.[0]?.importance;

  return (
    <div>
      <PageHeader
        eyebrow="ML model lab"
        title="ETA engine analytics"
        description="Leakage-free training, a live model leaderboard and production dispatch telemetry — everything behind the Zippy arrival prediction."
        actions={
          <div className="flex items-center gap-2">
            <select value={rows} onChange={(event) => setRows(Number(event.target.value))} className="field !w-auto" aria-label="Training rows">
              {[3000, 5000, 8000, 12000].map((value) => (
                <option key={value} value={value}>
                  {value.toLocaleString("en-IN")} rows
                </option>
              ))}
            </select>
            <button type="button" onClick={retrain} disabled={training} className="btn btn-primary">
              {training ? <Spinner size={14} /> : <RefreshCw size={14} />}
              {training ? "Training 4 models…" : "Retrain models"}
            </button>
          </div>
        }
      />

      {training ? (
        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-brand bg-elevated px-3.5 py-3" style={{ background: "color-mix(in srgb, var(--brand) 8%, var(--surface))" }}>
          <Spinner size={16} className="mt-0.5 text-brand" />
          <div>
            <p className="text-[12px] font-semibold text-ink">Generating synthetic corpus and fitting the arena…</p>
            <p className="mt-0.5 text-[11px] text-muted">
              {rows.toLocaleString("en-IN")} rows · 5-fold cross-validation · Linear Regression, Random Forest, Gradient Boosting, XGBoost.
              The best pipeline replaces the production artifact when training completes.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4">
        <section className="hero-panel animate-rise rounded-2xl p-5 sm:p-6">
          <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="brand">
                  <Sparkles size={11} /> Production artifact
                </Badge>
                <Badge tone="accent">{metadataRows(model)}</Badge>
                {model?.dataset_summary?.xgboost_available ? <Badge tone="success">XGBoost enabled</Badge> : null}
              </div>
              <h2 className="mt-3 font-display text-[28px] font-semibold leading-tight tracking-tight text-ink">
                {model?.best_model || "Loading model…"}
              </h2>
              <p className="mt-1.5 max-w-xl text-[12.5px] leading-relaxed text-muted">
                Selected by lowest held-out RMSE across {model?.rows?.toLocaleString("en-IN") || "5,000"} synthetic Bengaluru
                deliveries. Scored on a stratified 80/20 split and a separate 5-fold cross-validation.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <span className="chip">
                  <Database size={11} /> {model?.train_rows?.toLocaleString("en-IN") || "—"} train ·{" "}
                  {model?.test_rows?.toLocaleString("en-IN") || "—"} test
                </span>
                <span className="chip">
                  <Boxes size={11} /> {model?.feature_columns?.length || 17} raw features
                </span>
                <span className="chip">
                  <Clock size={11} /> trained{" "}
                  {model?.trained_at
                    ? new Date(model.trained_at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
                    : "—"}
                </span>
              </div>
            </div>

            <div className="grid w-full grid-cols-2 gap-2 sm:max-w-md lg:w-[380px]">
              {[
                { label: "Test MAE", value: metrics?.mae != null ? `${number(metrics.mae, 2)} min` : "—", icon: Target, tone: "brand" },
                { label: "Test RMSE", value: metrics?.rmse != null ? `${number(metrics.rmse, 2)} min` : "—", icon: Activity, tone: "accent" },
                { label: "R² score", value: metrics?.r2 != null ? number(metrics.r2, 3) : "—", icon: Gauge, tone: "success" },
                { label: "5-fold CV RMSE", value: metrics?.cv_rmse != null ? `${number(metrics.cv_rmse, 2)} min` : "—", icon: TrendingUp, tone: "warn" },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.label} className="surface-card-soft px-3 py-2.5">
                    <p className="flex items-center justify-between text-[9.5px] font-semibold uppercase tracking-[0.1em] text-muted">
                      {item.label} <Icon size={12} />
                    </p>
                    <p className="tabular mt-1 font-display text-lg font-semibold text-ink">{item.value}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <div className="grid gap-4 xl:grid-cols-12">
          <section className="surface-card animate-rise xl:col-span-7">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div>
                <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                  <BarChart3 size={12} /> Model leaderboard
                </p>
                <p className="mt-0.5 text-[10.5px] text-muted">4 regressors · 5-fold cross-validation · held-out test split</p>
              </div>
              <Badge tone="brand">lowest RMSE wins</Badge>
            </div>
            {model ? <Leaderboard metadata={model} /> : <div className="p-4"><Skeleton className="h-40" /></div>}
            <p className="border-t border-line px-4 py-2.5 text-[10px] leading-relaxed text-muted">
              CV metrics average five shuffled folds on the training partition. Test metrics come from the untouched 20% hold-out.
              Lower MAE / RMSE is better; R² closer to 1.0 is better.
            </p>
          </section>

          <section className="surface-card animate-rise p-4 xl:col-span-5">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                  <BrainCircuit size={12} /> Feature importance
                </p>
                <p className="mt-0.5 text-[10.5px] text-muted">Aggregated across one-hot columns · top driver {maxImportance ? `${(maxImportance * 100).toFixed(1)}%` : "—"}</p>
              </div>
              <Badge>{model?.best_model}</Badge>
            </div>
            {model?.feature_importance?.length ? (
              <FeatureBars items={model.feature_importance.slice(0, 10)} />
            ) : (
              <Skeleton className="h-56" />
            )}
          </section>
        </div>

        <div className="grid gap-4 xl:grid-cols-12">
          <section className="surface-card animate-rise p-4 xl:col-span-7">
            <div className="mb-1 flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                  <Target size={12} /> Actual vs predicted ETA
                </p>
                <p className="mt-0.5 text-[10.5px] text-muted">Hold-out sample · {model?.test_predictions?.length || 0} deliveries</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  ["Low", "var(--success)"],
                  ["Medium", "var(--accent)"],
                  ["High", "var(--warn)"],
                  ["Jam", "var(--danger)"],
                ].map(([label, color]) => (
                  <span key={label} className="flex items-center gap-1 text-[9.5px] text-muted">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} /> {label}
                  </span>
                ))}
              </div>
            </div>
            {model?.test_predictions?.length ? (
              <ScatterPlot points={model.test_predictions} />
            ) : (
              <Skeleton className="h-64" />
            )}
          </section>

          <section className="surface-card animate-rise p-4 xl:col-span-5">
            <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
              <Database size={12} /> Training corpus
            </p>
            <p className="mt-0.5 text-[10.5px] text-muted">Synthetic Bengaluru last-mile records</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {[
                { label: "Rows generated", value: model?.rows?.toLocaleString("en-IN") || "—" },
                { label: "Median delivery", value: model?.dataset_summary?.median_time_min ? `${number(model.dataset_summary.median_time_min, 1)} min` : "—" },
                { label: "Avg distance", value: model?.dataset_summary?.avg_distance_km ? `${number(model.dataset_summary.avg_distance_km, 2)} km` : "—" },
                { label: "Peak-hour share", value: model?.dataset_summary?.peak_share ? `${(model.dataset_summary.peak_share * 100).toFixed(0)}%` : "—" },
              ].map((item) => (
                <div key={item.label} className="surface-card-soft px-3 py-2.5">
                  <p className="text-[9.5px] uppercase tracking-[0.1em] text-muted">{item.label}</p>
                  <p className="tabular mt-1 font-display text-base font-semibold text-ink">{item.value}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between rounded-xl border border-line bg-canvas px-3 py-2.5 text-[10.5px] text-muted">
              <span>Window</span>
              <span className="tabular text-ink">
                {model?.dataset_summary?.date_from || "—"} → {model?.dataset_summary?.date_to || "—"}
              </span>
            </div>
            <div className="mt-3 rounded-xl border border-line bg-elevated p-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Reproduce locally</p>
              <code className="mt-1.5 block overflow-x-auto whitespace-nowrap rounded-lg bg-canvas px-2.5 py-2 font-mono text-[10px] text-brand">
                python -m app.ml.train_model --rows 5000
              </code>
              <p className="mt-1.5 text-[10px] leading-relaxed text-muted">
                Writes <span className="font-mono">delivery_dataset.csv</span>, <span className="font-mono">eta_model.joblib</span> and{" "}
                <span className="font-mono">model_metadata.json</span>.
              </p>
            </div>
          </section>
        </div>

        <section className="surface-card animate-rise">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <div>
              <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                <Activity size={12} /> Live operations telemetry
              </p>
              <p className="mt-0.5 text-[10.5px] text-muted">Closing the loop between predicted ETA and actual handoff</p>
            </div>
            <Badge tone="accent">auto-refreshing</Badge>
          </div>

          {loading && !analytics ? (
            <div className="grid gap-3 p-4 sm:grid-cols-4">
              {[0, 1, 2, 3].map((key) => (
                <Skeleton key={key} className="h-24" />
              ))}
            </div>
          ) : error ? (
            <EmptyState icon={ShieldAlert} title="Telemetry unavailable" description={error} />
          ) : analytics ? (
            <div className="space-y-4 p-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat
                  label="Live MAE"
                  value={analytics.totals.mae != null ? `${number(analytics.totals.mae, 2)} min` : "—"}
                  icon={Target}
                  tone="brand"
                  sub={`Bias ${analytics.totals.bias != null ? `${analytics.totals.bias > 0 ? "+" : ""}${number(analytics.totals.bias, 2)}` : "—"} min`}
                />
                <Stat
                  label="On-time rate"
                  value={analytics.totals.on_time_rate != null ? `${(analytics.totals.on_time_rate * 100).toFixed(0)}%` : "—"}
                  icon={CheckCircle2}
                  tone="success"
                  sub={`${analytics.by_status.COMPLETED} verified handoffs`}
                />
                <Stat
                  label="Active at risk"
                  value={analytics.totals.delay_risk}
                  icon={ShieldAlert}
                  tone={analytics.totals.delay_risk ? "danger" : "success"}
                  sub="Predicted above SLA"
                />
                <Stat
                  label="Avg ETA"
                  value={minutes(analytics.totals.avg_eta, 1)}
                  icon={Clock}
                  tone="accent"
                  sub={`${analytics.totals.exceptions} exceptions logged`}
                />
              </div>

              <div className="grid gap-4 lg:grid-cols-12">
                <div className="lg:col-span-5">
                  <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">Orders per day</p>
                  <MiniBars data={analytics.daily} />
                </div>
                <div className="lg:col-span-7">
                  <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">Order mix</p>
                  <div className="space-y-2.5">
                    {analytics.by_order_type.map((row) => {
                      const max = Math.max(1, ...analytics.by_order_type.map((item) => item.orders));
                      return (
                        <div key={row.order_type}>
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-ink">{row.order_type}</span>
                            <span className="tabular text-muted">
                              {row.orders} orders · {number(row.avg_eta, 1)} min avg
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
                            <div className="h-full rounded-full bg-accent" style={{ width: `${(row.orders / max) * 100}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-line text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                      <th className="px-2 py-2">Zone</th>
                      <th className="px-2 py-2">Orders</th>
                      <th className="px-2 py-2">Active</th>
                      <th className="px-2 py-2">Completed</th>
                      <th className="px-2 py-2">Avg ETA</th>
                      <th className="px-2 py-2">Avg actual</th>
                      <th className="px-2 py-2">At risk</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {analytics.by_zone.map((row) => (
                      <tr key={row.zone_id} className="text-[11.5px]">
                        <td className="px-2 py-2 font-semibold text-ink">{row.zone}</td>
                        <td className="tabular px-2 py-2 text-muted">{row.orders}</td>
                        <td className="tabular px-2 py-2 text-muted">{row.active}</td>
                        <td className="tabular px-2 py-2 text-muted">{row.completed}</td>
                        <td className="tabular px-2 py-2 text-muted">{number(row.avg_eta, 1)} min</td>
                        <td className="tabular px-2 py-2 text-muted">
                          {row.avg_actual != null ? `${number(row.avg_actual, 1)} min` : "—"}
                        </td>
                        <td className="px-2 py-2">
                          {row.delayed > 0 ? <Badge tone="danger">{row.delayed}</Badge> : <Badge tone="success">0</Badge>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </section>

        <section className="surface-card animate-rise p-4">
          <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
            <FlaskConical size={12} /> Leakage-free training pipeline
          </p>
          <div className="mt-3 grid gap-2 md:grid-cols-4">
            {PIPELINE.map((step, index) => {
              const Icon = step.icon;
              return (
                <div key={step.title} className="relative rounded-xl border border-line bg-canvas p-3">
                  <div className="flex items-center justify-between">
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-elevated text-brand">
                      <Icon size={14} />
                    </span>
                    <span className="tabular text-[10px] font-semibold text-muted">0{index + 1}</span>
                  </div>
                  <p className="mt-2 text-[11.5px] font-semibold text-ink">{step.title}</p>
                  <p className="mt-1 text-[10.5px] leading-relaxed text-muted">{step.detail}</p>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-[10px] leading-relaxed text-muted">
            All engineered fields are deterministic transforms of the raw order — distance, calendar and prep estimates never
            touch the target — so cross-validation measures genuine generalisation rather than leakage.
          </p>
        </section>
      </div>
    </div>
  );
}

function metadataRows(model) {
  if (!model?.rows) return "5,000 rows";
  return `${model.rows.toLocaleString("en-IN")} synthetic rows`;
}
