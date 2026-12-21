import { useState } from "react";
import Icon from "../Icon/Icon.jsx";
import "./charts.css";

// Stat tile: label · value · optional delta vs a named period.
export function StatTile({ label, value, delta, deltaLabel, upIsGood = true, icon }) {
  let deltaEl = null;
  if (delta !== undefined && delta !== null && Number.isFinite(delta)) {
    const up = delta >= 0;
    const good = up === upIsGood;
    deltaEl = (
      <span className={`stat-delta ${delta === 0 ? "flat" : good ? "good" : "bad"}`}>
        {delta !== 0 && <Icon name={up ? "trendUp" : "trendDown"} />}
        {up ? "+" : "−"}
        {Math.abs(delta).toFixed(0)}% <span className="muted">{deltaLabel}</span>
      </span>
    );
  }
  return (
    <div className="card stat-tile">
      <div className="stat-label">
        {icon && <Icon name={icon} />}
        {label}
      </div>
      <div className="stat-value">{value}</div>
      {deltaEl}
    </div>
  );
}

function niceMax(max) {
  if (max <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(max));
  const n = max / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * pow;
}

function compact(v) {
  if (v >= 1_000_000) return `${+(v / 1_000_000).toFixed(1)}M`;
  if (v >= 10_000) return `${+(v / 1000).toFixed(1)}K`;
  return new Intl.NumberFormat("en-KE").format(v);
}

// Single-series column chart with per-bar hover/focus tooltip.
// data: [{ key, label, value, detail }]
export function ColumnChart({ data, formatValue, height = 220, ariaLabel }) {
  const [active, setActive] = useState(null);
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => max * f);
  const showEvery = data.length > 16 ? Math.ceil(data.length / 8) : 1;

  return (
    <div className="colchart" role="img" aria-label={ariaLabel}>
      <div className="colchart-y" style={{ height }}>
        {ticks.slice().reverse().map((t) => (
          <span key={t}>{compact(t)}</span>
        ))}
      </div>
      <div className="colchart-plot">
        <div className="colchart-area" style={{ height }}>
          {ticks.map((t) => (
            <div key={t} className="colchart-grid" style={{ bottom: `${(t / max) * 100}%` }} />
          ))}
          <div className="colchart-cols">
            {data.map((d, i) => (
              <button
                type="button"
                key={d.key}
                className={`colchart-col ${active === i ? "active" : ""}`}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                aria-label={`${d.label}: ${formatValue(d.value)}`}
              >
                <span className="colchart-bar" style={{ height: `${(d.value / max) * 100}%` }} />
                {active === i && (
                  <span className={`chart-tip ${i > data.length * 0.7 ? "left" : ""}`}>
                    <strong>{formatValue(d.value)}</strong>
                    <span>{d.label}</span>
                    {d.detail && <span>{d.detail}</span>}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
        <div className="colchart-x">
          {data.map((d, i) => (
            <span key={d.key}>{i % showEvery === 0 ? d.short || d.label : ""}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

// Horizontal bars, row label on the left, value at the bar tip.
// data: [{ key, label, value }]
export function BarList({ data, formatValue }) {
  const max = Math.max(0, ...data.map((d) => d.value)) || 1;
  return (
    <div className="barlist">
      {data.map((d) => (
        <div className="barlist-row" key={d.key} title={`${d.label}: ${formatValue(d.value)}`}>
          <span className="barlist-label">{d.label}</span>
          <span className="barlist-track">
            <span className="barlist-bar" style={{ width: `${(d.value / max) * 78}%` }} />
            <span className="barlist-value">{formatValue(d.value)}</span>
          </span>
        </div>
      ))}
    </div>
  );
}
