// Small SVG charts for the dashboard. Colours come from the theme tokens so light and dark both work.
import type { ReactNode } from "react";

export const levelColor = (level: string) => (level === "Critical" ? "var(--crit)" : level === "Elevated" ? "var(--warn)" : "var(--ok)");

/** A ring that fills to `value` out of `max`, with a label in the middle. */
export function Ring({ value, max = 100, color, label, sub, size = 132 }: { value: number; max?: number; color: string; label: ReactNode; sub?: string; size?: number }) {
  const r = 52, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, value / max));
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--sunk)" strokeWidth="11" />
        <circle cx="60" cy="60" r={r} fill="none" stroke={color} strokeWidth="11" strokeLinecap="round" strokeDasharray={`${f * c} ${c}`} transform="rotate(-90 60 60)" />
      </svg>
      <div className="ring-in"><b>{label}</b>{sub && <small>{sub}</small>}</div>
    </div>
  );
}

/** Donut with a legend underneath. */
export function Donut({ parts, total, centre }: { parts: { label: string; value: number; color: string }[]; total: number; centre: ReactNode }) {
  const r = 46, c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="donut">
      <div className="ring" style={{ width: 124, height: 124 }}>
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r={r} fill="none" stroke="var(--sunk)" strokeWidth="14" />
          {total > 0 && parts.filter((p) => p.value > 0).map((p) => {
            const len = (p.value / total) * c;
            const el = <circle key={p.label} cx="60" cy="60" r={r} fill="none" stroke={p.color} strokeWidth="14" strokeDasharray={`${Math.max(0, len - 2)} ${c}`} strokeDashoffset={-offset} transform="rotate(-90 60 60)" />;
            offset += len;
            return el;
          })}
        </svg>
        <div className="ring-in"><b>{centre}</b></div>
      </div>
      <ul className="legend">{parts.map((p) => (<li key={p.label}><i style={{ background: p.color }} />{p.label}<b>{p.value}</b></li>))}</ul>
    </div>
  );
}

/** Horizontal bars, longest first. */
export function HBars({ rows, empty = "Nothing to show yet." }: { rows: { label: string; value: number; note?: string }[]; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="muted" style={{ fontSize: 14 }}>{empty}</p>;
  return (
    <div className="hbars">
      {rows.map((r) => (
        <div key={r.label} className="hbar"><span>{r.label}</span><div><i style={{ width: `${Math.max(6, (r.value / max) * 100)}%` }} /></div><b>{r.note ?? r.value}</b></div>
      ))}
    </div>
  );
}

/** Area line over a list of numbers; the last point is marked. */
export function Area({ points, height = 120, marker = "var(--accent)" }: { points: number[]; height?: number; marker?: string }) {
  const w = 300, h = 90, pad = 6;
  const max = Math.max(1e-9, ...points), n = Math.max(1, points.length - 1);
  const xy = points.map((p, i) => [pad + (i / n) * (w - pad * 2), h - pad - (p / max) * (h - pad * 2)] as const);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const last = xy[xy.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="area" style={{ height }} preserveAspectRatio="none" role="img" aria-label="Trend">
      <defs><linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity=".28" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0" /></linearGradient></defs>
      <line x1="0" x2={w} y1={h - pad} y2={h - pad} stroke="var(--line)" />
      {xy.length > 1 && <path d={`${line} L${last[0]} ${h} L${xy[0][0]} ${h}Z`} fill="url(#areaFill)" />}
      {xy.length > 1 && <path d={line} fill="none" stroke="var(--accent)" strokeWidth="2.25" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />}
      {last && <circle cx={last[0]} cy={last[1]} r="4" fill={marker} stroke="var(--surface)" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

/** Rotation status as a stacked bar: on schedule, due soon, overdue. */
export function StackBar({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  return (
    <div>
      <div className="stackbar" role="img" aria-label="Rotation status">{total > 0 ? parts.filter((p) => p.value > 0).map((p) => (<i key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />)) : <i style={{ width: "100%", background: "var(--sunk)" }} />}</div>
      <ul className="legend row">{parts.map((p) => (<li key={p.label}><i style={{ background: p.color }} />{p.label}<b>{p.value}</b></li>))}</ul>
    </div>
  );
}
