// Per-key risk score (master brief 5.3) and spike rule (5.4).
export interface RiskInput {
  lastRotatedAt: Date | null; rotationDays: number; isAI: boolean; spendCapSet: boolean;
  public: boolean; hardcoded: boolean; hostCount: number; activeSpike: boolean;
}
export interface Risk { score: number; level: "Healthy" | "Elevated" | "Critical"; reasons: string[]; dueInDays: number | null }

const DAY = 86_400_000;
export function daysBetween(a: Date, b: Date) { return Math.floor((Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate()) - Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate())) / DAY); }

export function riskOf(k: RiskInput, today = new Date()): Risk {
  let score = 0; const reasons: string[] = []; let dueInDays: number | null = null;
  if (!k.lastRotatedAt) { score += 25; reasons.push("No rotation date on record"); }
  else {
    dueInDays = k.rotationDays - daysBetween(k.lastRotatedAt, today);
    if (dueInDays < 0) { score += Math.min(40, 20 + 1.5 * -dueInDays); reasons.push(`Rotation ${-dueInDays} day${dueInDays === -1 ? "" : "s"} overdue`); }
    else if (dueInDays <= 1) { score += 8; reasons.push(dueInDays === 0 ? "Rotation due today" : "Rotation due tomorrow"); }
  }
  if (k.public) { score += 40; reasons.push("Shipped to the browser"); }
  if (k.hardcoded) { score += 30; reasons.push("Hardcoded in source"); }
  if (k.hostCount > 1) { score += 8 * (k.hostCount - 1); reasons.push(`On ${k.hostCount} hosts`); }
  if (k.isAI && !k.spendCapSet) { score += 10; reasons.push("No spend cap at the provider"); }
  if (k.activeSpike) { score += 25; reasons.push("Spend spike in the last 2 days"); }
  score = Math.min(100, Math.round(score));
  return { score, level: score >= 60 ? "Critical" : score >= 30 ? "Elevated" : "Healthy", reasons, dueInDays };
}

export function median(a: number[]) { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
export function spikeThreshold(history: number[], k = 4) {
  const h = history.slice(-14), med = median(h);
  const mad = median(h.map((v) => Math.abs(v - med))) * 1.4826 || med * 0.25;
  return { median: med, threshold: Math.max(med + k * mad, 1.8 * med, med + 5) };
}
export function isSpike(history: number[], today: number, k = 4) {
  if (history.length < 7) return false;
  const h = history.slice(-14), med = median(h);
  const mad = median(h.map((v) => Math.abs(v - med))) * 1.4826 || med * 0.25;
  return today > med + k * mad && today > 1.8 * med && today - med > 5;
}

/** Days flagged as spikes in a daily series (each judged against the 14 days before it). */
export function flaggedDays(series: { day: string; usd: number }[], k = 4): Set<string> {
  const out = new Set<string>();
  series.forEach((d, i) => { if (isSpike(series.slice(Math.max(0, i - 14), i).map((x) => x.usd), d.usd, k)) out.add(d.day); });
  return out;
}
