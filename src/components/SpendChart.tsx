"use client";
import { useEffect, useRef, useState } from "react";
import { flaggedDays, spikeThreshold } from "@/lib/core/risk";

/** Daily spend bars with the 14-day median and the spike threshold; flagged days in red. Drawn to one scale. */
export default function SpendChart({ series, sensitivity = 4, height = 180 }: { series: { day: string; usd: number }[]; sensitivity?: number; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => { if (!box.current) return; const ro = new ResizeObserver((e) => setW(Math.max(280, Math.round(e[0].contentRect.width)))); ro.observe(box.current); return () => ro.disconnect(); }, [series.length]);
  if (series.length < 2) return <p className="muted">Not enough spend data yet. Add a week of daily amounts to see spikes.</p>;
  const H = height, L = 52, B = 28, T = 10;
  const flagged = flaggedDays(series, sensitivity);
  const hist = series.slice(-15, -1).map((s) => s.usd);
  const { median, threshold } = hist.length >= 7 ? spikeThreshold(hist, sensitivity) : { median: NaN, threshold: NaN };
  const max = Math.max(...series.map((s) => s.usd), Number.isFinite(threshold) ? threshold : 0, 1) * 1.1;
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const bw = (W - L) / series.length;
  const ticks = [0, max / 2, max].map((v) => Math.round(v));
  return (
    <div ref={box}><svg className="chart" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label="Daily spend">
      {ticks.map((t) => <g key={t}><line x1={L} x2={W} y1={y(t)} y2={y(t)} stroke="var(--line)" /><text x={L - 6} y={y(t) + 4} textAnchor="end">${t}</text></g>)}
      {series.map((s, i) => <rect key={s.day} x={L + i * bw + 1} width={Math.max(bw - 2, 1)} y={y(s.usd)} height={Math.max(H - B - y(s.usd), 0)} rx="1.5" fill={flagged.has(s.day) ? "var(--hot)" : "var(--ink)"}><title>{`${s.day}: $${s.usd.toFixed(2)}`}</title></rect>)}
      {Number.isFinite(median) && <line x1={L} x2={W} y1={y(median)} y2={y(median)} stroke="var(--muted)" strokeDasharray="4 4" />}
      {Number.isFinite(threshold) && <line x1={L} x2={W} y1={y(threshold)} y2={y(threshold)} stroke="var(--hot)" strokeDasharray="2 4" />}
      <text x={L} y={H - 6}>{series[0].day}</text><text x={W} y={H - 6} textAnchor="end">{series[series.length - 1].day}</text>
    </svg></div>
  );
}
