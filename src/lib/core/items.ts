// Digest lines from key summaries; shared by the server job and the Overview preview.
import type { DigestItem } from "./messages";
import { median } from "./risk";
import { money } from "./messages";

export interface ItemKey { label: string; last4: string; activeSpike: boolean; public: boolean; hardcoded: boolean; committed?: boolean; publicRepo?: boolean; rotationDays: number; series: { usd: number }[]; live?: string | null; risk: { dueInDays: number | null } }
/** Time-aware: usage data arrives late, so never claim real-time detection. */
export function spikeText(k: ItemKey) {
  const last = k.series[k.series.length - 1];
  return `Spend on ${(last as { day?: string })?.day ?? "the latest day"} was ${money(last?.usd ?? 0)} vs a ${money(median(k.series.slice(-15, -1).map((s) => s.usd)))} normal. Usage data can be up to a day old. Check usage, then rotate.`;
}
export function itemsFor(keys: ItemKey[]): DigestItem[] {
  const items: DigestItem[] = [];
  for (const k of keys) {
    if (k.live === "dead") continue;
    if (k.activeSpike) items.push({ severity: "critical", label: k.label, last4: k.last4, text: spikeText(k) });
    else if (k.public) items.push({ severity: "critical", label: k.label, last4: k.last4, text: "reachable from the browser" + (k.live === "live" ? " and still working" : "") + ". Rotate and move it server-side." });
    else if (k.committed) items.push({ severity: "critical", label: k.label, last4: k.last4, text: `readable in ${k.publicRepo ? "a public" : "a"} git repo${k.live === "live" ? " and still working" : ""}. Rotate it; removing the file is not enough.` });
    else if (k.hardcoded) items.push({ severity: "critical", label: k.label, last4: k.last4, text: "hardcoded in source. Move it to an environment variable and rotate." });
    else if (k.risk.dueInDays !== null && k.risk.dueInDays < 0) items.push({ severity: "warn", label: k.label, last4: k.last4, text: `${-k.risk.dueInDays} days past its ${k.rotationDays}-day policy.` });
    else if (k.risk.dueInDays === null) items.push({ severity: "warn", label: k.label, last4: k.last4, text: "no rotation date on record." });
  }
  return items;
}
