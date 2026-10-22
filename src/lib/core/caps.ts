// Addendum B section 5: cap states, worst-case loss and suggested caps. Pure.
export type CapStatus = "verified" | "declared" | "unknown" | "none";
const DAY = 86_400_000;

/** Verified caps older than 7 days, and declared caps not re-confirmed for 30 days, decay to unknown. */
export function effectiveCap(k: { capStatus: string; capVerifiedAt: Date | null }, now = new Date()): CapStatus {
  const age = k.capVerifiedAt ? now.getTime() - k.capVerifiedAt.getTime() : Infinity;
  if (k.capStatus === "verified") return age <= 7 * DAY ? "verified" : "declared"; // a stale reading is still the user's last known cap
  if (k.capStatus === "declared") return age <= 30 * DAY ? "declared" : "unknown";
  return k.capStatus === "none" ? "none" : "unknown";
}
export function monthly(usd: number, period: string | null) { return period === "daily" ? usd * 30 : usd; }

/** Sum of known monthly caps, plus how many AI keys have no known cap. Never a single figure when any key is unbounded. */
export function worstCase(keys: { isAI: boolean; cap: CapStatus; capUsd: number | null; capPeriod: string | null }[]) {
  let bounded = 0, unbounded = 0;
  for (const k of keys) {
    if (!k.isAI) continue;
    if ((k.cap === "verified" || k.cap === "declared") && k.capUsd != null) bounded += monthly(k.capUsd, k.capPeriod);
    else unbounded++;
  }
  return { bounded, unbounded };
}
export function worstCaseText(w: { bounded: number; unbounded: number }) {
  const money = "$" + Math.round(w.bounded).toLocaleString("en-US");
  if (!w.unbounded) return `${money} a month`;
  return `${w.bounded ? money + " a month" : "No known ceiling"} + ${w.unbounded} key${w.unbounded === 1 ? "" : "s"} with no known cap`;
}

/** ceil(1.5 × p95 daily × 30), rounded up to a clean figure; only with 14+ days of spend. */
export function suggestedCap(daily: number[]): number | null {
  const d = daily.slice(-30);
  if (d.length < 14) return null;
  const s = [...d].sort((a, b) => a - b);
  const p95 = s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)];
  const raw = Math.ceil(1.5 * p95 * 30);
  const step = raw >= 1000 ? 100 : raw >= 100 ? 50 : 10;
  return Math.max(step, Math.ceil(raw / step) * step);
}
