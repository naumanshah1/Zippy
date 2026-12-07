import { cx, number } from "../lib/format";

export function FeatureBars({ items, tone = "brand" }) {
  const top = Math.max(0.0001, ...items.map((item) => item.importance ?? item.value ?? 0));
  return (
    <div className="space-y-2.5">
      {items.map((item, index) => {
        const value = item.importance ?? item.value ?? 0;
        const width = Math.max(2.5, (value / top) * 100);
        return (
          <div
            key={item.feature || item.label}
            className="group cursor-default"
            title={`${item.label}: ${(value * 100).toFixed(2)}% of aggregated model importance`}
          >
            <div className="mb-1 flex items-center justify-between gap-3 text-[12px]">
              <span className="flex items-center gap-2 text-ink">
                <span className="tabular w-4 text-[10px] text-muted">{String(index + 1).padStart(2, "0")}</span>
                {item.label}
              </span>
              <span className="tabular font-semibold text-muted">{(value * 100).toFixed(1)}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-line">
              <div
                className={cx(
                  "h-full rounded-full transition-all duration-700",
                  tone === "accent" ? "bg-accent" : "bg-brand",
                )}
                style={{ width: `${width}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ScatterPlot({ points, height = 320 }) {
  const max = Math.max(20, ...points.map((point) => Math.max(point.actual, point.predicted))) * 1.08;
  const width = 620;
  const pad = { left: 42, right: 14, top: 16, bottom: 36 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const sx = (value) => pad.left + (value / max) * innerW;
  const sy = (value) => pad.top + innerH - (value / max) * innerH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((fraction) => Math.round(max * fraction));

  const trafficColor = {
    Low: "var(--success)",
    Medium: "var(--accent)",
    High: "var(--warn)",
    Jam: "var(--danger)",
  };

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="Actual versus predicted delivery time">
      {ticks.map((tick) => (
        <g key={`tick-${tick}`}>
          <line
            x1={pad.left}
            x2={width - pad.right}
            y1={sy(tick)}
            y2={sy(tick)}
            stroke="var(--line)"
            strokeWidth="1"
            strokeDasharray={tick === 0 ? "0" : "3 5"}
          />
          <text x={pad.left - 8} y={sy(tick) + 3} textAnchor="end" fontSize="9" fill="var(--muted)">
            {tick}
          </text>
          <text x={sx(tick)} y={height - pad.bottom + 16} textAnchor="middle" fontSize="9" fill="var(--muted)">
            {tick}
          </text>
        </g>
      ))}
      <line
        x1={sx(0)}
        y1={sy(0)}
        x2={sx(max)}
        y2={sy(max)}
        stroke="var(--brand)"
        strokeWidth="1.4"
        strokeDasharray="5 5"
        opacity="0.75"
      />
      <text x={sx(max) - 4} y={sy(max) + 13} textAnchor="end" fontSize="9" fill="var(--brand)">
        perfect prediction
      </text>
      {points.map((point, index) => (
        <circle
          key={`${point.actual}-${point.predicted}-${index}`}
          cx={sx(point.predicted)}
          cy={sy(point.actual)}
          r="3.4"
          fill={trafficColor[point.traffic_density] || "var(--accent)"}
          fillOpacity="0.62"
          stroke={trafficColor[point.traffic_density] || "var(--accent)"}
          strokeOpacity="0.85"
          strokeWidth="0.6"
        >
          <title>
            {`Predicted ${point.predicted.toFixed(1)} min · Actual ${point.actual.toFixed(1)} min · ${point.traffic_density} traffic · ${point.distance_km} km`}
          </title>
        </circle>
      ))}
      <text x={pad.left + innerW / 2} y={height - 6} textAnchor="middle" fontSize="9.5" fill="var(--muted)">
        Predicted ETA (min)
      </text>
      <text
        transform={`translate(11 ${pad.top + innerH / 2}) rotate(-90)`}
        textAnchor="middle"
        fontSize="9.5"
        fill="var(--muted)"
      >
        Actual time (min)
      </text>
    </svg>
  );
}

export function MiniBars({ data, labelKey = "date", valueKey = "orders" }) {
  const max = Math.max(1, ...data.map((row) => row[valueKey]));
  return (
    <div className="flex h-32 items-end gap-2">
      {data.map((row) => {
        const height = Math.max(6, (row[valueKey] / max) * 100);
        const day = new Date(row[labelKey]).toLocaleDateString("en-IN", { weekday: "short" });
        return (
          <div key={row[labelKey]} className="group flex flex-1 flex-col items-center gap-1.5">
            <span className="tabular text-[10px] font-semibold text-muted opacity-0 transition group-hover:opacity-100">
              {row[valueKey]}
            </span>
            <div className="flex w-full flex-1 items-end">
              <div
                className="w-full rounded-t-md transition-all duration-500 group-hover:opacity-90"
                style={{
                  height: `${height}%`,
                  background: "linear-gradient(to top, color-mix(in srgb, var(--brand) 35%, transparent), var(--brand))",
                }}
                title={`${row[labelKey]}: ${row[valueKey]} orders`}
              />
            </div>
            <span className="text-[9.5px] text-muted">{day}</span>
          </div>
        );
      })}
    </div>
  );
}

export function EtaGauge({ low, high, eta, sla }) {
  const max = Math.max(high + 8, sla + 10, eta + 12);
  const lowPct = Math.min(100, (low / max) * 100);
  const highPct = Math.min(100, (high / max) * 100);
  const etaPct = Math.min(100, (eta / max) * 100);
  const slaPct = Math.min(100, (sla / max) * 100);

  return (
    <div className="pt-1">
      <div className="relative h-9">
        <div className="absolute inset-x-0 top-3 h-2 rounded-full bg-line" />
        <div
          className="absolute top-3 h-2 rounded-full transition-all duration-700"
          style={{
            left: `${lowPct}%`,
            width: `${Math.max(2, highPct - lowPct)}%`,
            background: "color-mix(in srgb, var(--brand) 45%, transparent)",
          }}
        />
        <div
          className="absolute top-1 h-[18px] w-[3px] -translate-x-1/2 rounded-full bg-brand shadow-[0_0_10px_var(--brand)]"
          style={{ left: `${etaPct}%` }}
        />
        <div
          className="absolute top-0 h-[26px] w-[1px] -translate-x-1/2 rounded-full bg-danger"
          style={{ left: `${slaPct}%` }}
        />
      </div>
      <div className="flex items-center justify-between text-[10px] text-muted">
        <span className="tabular">{number(low, 1)}m</span>
        <span className="tabular flex items-center gap-1">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-brand" /> predicted {number(eta, 1)}m
        </span>
        <span className="tabular flex items-center gap-1">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-danger" /> SLA {sla}m
        </span>
        <span className="tabular">{number(high, 1)}m</span>
      </div>
    </div>
  );
}
