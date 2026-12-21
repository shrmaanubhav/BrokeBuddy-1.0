import React, { useState } from "react";
import { compactINR, formatINR, niceScale, shortMonth } from "./insights";

// Validated on the dark panel (#0f172a): both clear 3:1 and are apart for colour-blind readers.
export const SERIES = [
  { key: "spent", label: "Spent", color: "#e76624" },
  { key: "received", label: "Received", color: "#338ced" },
];

const W = 640;
const H = 220;
const PAD = { top: 12, right: 8, bottom: 26, left: 48 };

/** Spent and received per month: paired columns, one axis, hover for figures. */
export default function TrendChart({ trend, selected }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(0, ...trend.flatMap((p) => [p.spent, p.received]));
  const { top, ticks } = niceScale(max);
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / trend.length;
  const barW = Math.min(22, (slot - 18) / 2);
  const y = (v) => PAD.top + plotH - (v / top) * plotH;
  const yearChanges = trend.some((p) => p.month.slice(0, 4) !== trend[0].month.slice(0, 4));

  // A column with a rounded top and a square foot on the baseline.
  const bar = (x, value) => {
    const h = Math.max(0, y(0) - y(value));
    if (h === 0) return null;
    const r = Math.min(4, h, barW / 2);
    const top = y(value);
    return `M${x},${y(0)} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${y(0)} Z`;
  };

  const active = hover === null ? null : trend[hover];

  return (
    <div className="trend-chart">
      <div className="trend-legend" aria-hidden="true">
        {SERIES.map((s) => (
          <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>
        ))}
      </div>
      <div className="trend-plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Spent and received per month, last 6 months" onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className={t === 0 ? "trend-baseline" : "trend-grid"} />
              <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" className="trend-tick">{compactINR(t)}</text>
            </g>
          ))}
          {trend.map((p, i) => {
            const cx = PAD.left + slot * i + slot / 2;
            return (
              <g key={p.month}>
                {hover === i && <rect x={cx - slot / 2 + 2} y={PAD.top} width={slot - 4} height={plotH} className="trend-hover" />}
                {SERIES.map((s, j) => {
                  const d = bar(cx - barW - 1 + j * (barW + 2), p[s.key]);
                  return d && <path key={s.key} d={d} fill={s.color} />;
                })}
                <text x={cx} y={H - 8} textAnchor="middle" className={`trend-tick${p.month === selected ? " trend-tick--selected" : ""}`}>
                  {shortMonth(p.month, yearChanges)}
                </text>
                {/* Hit target: the whole month column, bigger than the bars. */}
                <rect
                  x={cx - slot / 2}
                  y={PAD.top}
                  width={slot}
                  height={plotH + PAD.bottom}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  tabIndex={0}
                  aria-label={`${shortMonth(p.month, true)}: spent ${formatINR(p.spent)}, received ${formatINR(p.received)}`}
                />
              </g>
            );
          })}
        </svg>
        {active && (
          <div
            className="trend-tooltip"
            style={{ left: `${((PAD.left + slot * hover + slot / 2) / W) * 100}%` }}
            role="status"
          >
            <strong>{shortMonth(active.month, true)}</strong>
            {SERIES.map((s) => (
              <span key={s.key}><i style={{ background: s.color }} />{s.label} <b>{formatINR(active[s.key])}</b></span>
            ))}
          </div>
        )}
      </div>
      <details className="trend-table">
        <summary>Show as table</summary>
        <table>
          <thead><tr><th>Month</th><th>Spent</th><th>Received</th></tr></thead>
          <tbody>
            {trend.map((p) => (
              <tr key={p.month}><td>{shortMonth(p.month, true)}</td><td>{formatINR(p.spent)}</td><td>{formatINR(p.received)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
