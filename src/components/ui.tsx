"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { DEMO } from "@/lib/demo";

export class ApiError extends Error { constructor(public status: number, message: string, public code?: string) { super(message); } }

export async function api<T = unknown>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  if (DEMO) return (await import("@/lib/demo-data")).demoApi<T>(path, init?.body as Record<string, unknown> | undefined, (m) => new ApiError(400, m));
  const r = await fetch(path, { method: init?.method ?? (init?.body ? "POST" : "GET"), headers: init?.body ? { "Content-Type": "application/json" } : undefined, body: init?.body ? JSON.stringify(init.body) : undefined, cache: "no-store" });
  const j = (await r.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!r.ok) throw new ApiError(r.status, j.error ?? "Something went wrong.", j.code);
  return j as T;
}

export function useApi<T>(path: string | null, live = false) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const load = useCallback(async () => {
    if (!path) return;
    try { setData(await api<T>(path)); setError(null); } catch (e) { setError(e instanceof ApiError ? e : new ApiError(0, "Could not load.")); }
  }, [path]);
  useEffect(() => { load(); }, [load]);
  // Keeps an open page current: again when you come back to the tab, and every minute while you look at it.
  useEffect(() => {
    if (!live) return;
    const again = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", again);
    const t = setInterval(again, 60_000);
    return () => { document.removeEventListener("visibilitychange", again); clearInterval(t); };
  }, [load, live]);
  return { data, error, reload: load, setData };
}

const ToastCtx = createContext<(m: string) => void>(() => {});
export function ToastHost({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null);
  const show = useCallback((m: string) => { setMsg(m); setTimeout(() => setMsg((cur) => (cur === m ? null : cur)), 2600); }, []);
  return <ToastCtx.Provider value={show}>{children}{msg && <div className="toast" role="status">{msg}</div>}</ToastCtx.Provider>;
}
export const useToast = () => useContext(ToastCtx);

export function ErrorNote({ error }: { error: ApiError | string | null }) {
  if (!error) return null;
  const msg = typeof error === "string" ? error : error.message;
  const upgrade = typeof error !== "string" && error.code === "UPGRADE";
  return <div className={`notice ${upgrade ? "info" : "err"}`}><span>{msg}</span>{upgrade && <a className="btn primary small" href="/app/settings#plan">See the Startup plan</a>}</div>;
}

export function RiskPill({ level, score }: { level: string; score?: number }) {
  const cls = level === "Critical" ? "crit" : level === "Elevated" ? "warn" : "ok";
  return <span className={`pill ${cls}`}>{level}{score !== undefined ? ` · ${score}` : ""}</span>;
}

export function Sparkline({ series, spike, width = 96, height = 26 }: { series: { usd: number }[]; spike?: boolean; width?: number; height?: number }) {
  if (series.length < 2) return <span className="muted" style={{ fontSize: 16.5 }}>no spend data</span>;
  const pts = series.slice(-30).map((s) => s.usd);
  const max = Math.max(...pts, 1), step = width / (pts.length - 1);
  const xy = pts.map((v, i) => [i * step, height - 3 - (v / max) * (height - 6)] as const);
  const line = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const [lx, ly] = xy[xy.length - 1];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={spike ? "Spend with a spike" : "Spend trend"}>
      <polygon points={`0,${height} ${line} ${width},${height}`} fill={spike ? "var(--hot-soft)" : "var(--sunk)"} />
      <polyline points={line} fill="none" stroke={spike ? "var(--hot)" : "var(--ink)"} strokeWidth="1.5" />
      <circle cx={lx} cy={ly} r="2.5" fill={spike ? "var(--hot)" : "var(--ink)"} />
    </svg>
  );
}

export const fmtUsd = (n: number) => "$" + (n >= 1000 ? Math.round(n).toLocaleString("en-US") : n.toFixed(2));
export const masked = (k: { prefix: string | null; last4: string }) => (k.last4 ? `${k.prefix ?? ""}…${k.last4}` : "value not readable");

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const t = document.createElement("textarea"); t.value = text; t.style.position = "fixed"; t.style.opacity = "0"; document.body.appendChild(t); t.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch {} t.remove(); return ok;
  }
}

export async function sha256Hex(v: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
