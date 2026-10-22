// Addendum A: blast radius, evidence and priority for a compromised source. Pure; unit-tested in tests/incident.test.ts.
export type SourceKind = "host" | "package" | "image" | "workflow" | "tool" | "vendor";
export type Evidence = "exposed" | "rotated_before" | "rotated_after" | "abuse_signal" | "not_affected";
export const SOURCE_KINDS: { id: SourceKind; label: string }[] = [
  { id: "host", label: "Host" }, { id: "package", label: "Package" }, { id: "image", label: "Container image" },
  { id: "workflow", label: "CI workflow" }, { id: "tool", label: "Tool or binary" }, { id: "vendor", label: "A service that held my keys" },
];
const DAY = 86_400_000;

export interface RLoc { keyId: string; host: string; runtimeRef: string | null; exposure: string | null }
export interface RKey { id: string; provider: string; providerName: string; isAI: boolean; createdAt: Date; spend30: number; hostCount: number; publicOrHard: boolean }

/** Keys a compromised source could read. Hosts: everything stored there. Package/image/workflow/tool: everything in the runtimes it runs in.
 *  Vendor: the keys the user says they gave it, else every key of a matching provider. Hosts are matched on id or label, case-insensitive. */
export function blastRadius(o: { kind: SourceKind; name: string; hostLabels?: Record<string, string>; runtimes?: string[]; vendorKeyIds?: string[] | null; locations: RLoc[]; keys: RKey[] }): Set<string> {
  const n = o.name.trim().toLowerCase();
  if (o.kind === "host") return new Set(o.locations.filter((l) => l.host.toLowerCase() === n || (o.hostLabels?.[l.host] ?? "").toLowerCase() === n).map((l) => l.keyId));
  if (o.kind === "vendor") {
    if (o.vendorKeyIds?.length) return new Set(o.vendorKeyIds);
    const match = o.keys.filter((k) => k.provider.toLowerCase() === n || k.providerName.toLowerCase() === n);
    return new Set((match.length ? match : o.keys.filter((k) => k.isAI)).map((k) => k.id));
  }
  const rts = new Set(o.runtimes ?? []);
  return new Set(o.locations.filter((l) => l.runtimeRef && rts.has(l.runtimeRef)).map((l) => l.keyId));
}

/**
 * Evidence for one key. Rotations are the moments the key's value was replaced (with or without a recorded new fingerprint), so the value
 * live at time t is identified by how many rotations happened at or before t. Spend flags are days (YYYY-MM-DD) flagged as spikes.
 * Note: a key replaced BEFORE the window still had its current value live during the window, so it is "exposed", not
 * "rotated_before". Addendum A's test A4 expects rotated_before there; that conflicts with its own definition of exposed, so the owner
 * was asked (see docs/owner-todo.md). rotated_before is kept as a label only.
 */
export function evidenceFor(o: { createdAt: Date; rotations: Date[]; windowStart: Date | null; windowEnd: Date | null; spikeDays: string[]; now?: Date }): Evidence {
  const now = o.now ?? new Date();
  const s = o.windowStart, e = o.windowEnd;
  const lo = s ? s.getTime() : now.getTime() - 30 * DAY; // unknown window: look at the last 30 days of spend
  const hi = (e ? e.getTime() : now.getTime()) + 2 * DAY;
  if (o.spikeDays.some((d) => { const t = Date.parse(d + "T12:00:00Z"); return t >= lo - DAY && t <= hi; })) return "abuse_signal";
  if (!s) return "exposed";
  const end = e ?? now;
  if (o.createdAt.getTime() > end.getTime()) return "not_affected";
  const epoch = (t: number) => o.rotations.filter((r) => r.getTime() <= t).length;
  const current = o.rotations.length;
  if (epoch(s.getTime()) !== epoch(end.getTime())) return "exposed"; // value changed mid-window: an old value was exposed and may still work until revoked
  if (e && epoch(e.getTime()) !== current) return "rotated_after"; // the value live in the window was replaced afterwards
  return "exposed";
}

export function rankOf(ev: Evidence, k: { publicOrHard: boolean; isAI: boolean }, revokedConfirmed = false) {
  if (ev === "abuse_signal") return 0;
  if (ev === "exposed") return k.publicOrHard ? 1 : k.isAI ? 2 : 3;
  if (ev === "rotated_after" && !revokedConfirmed) return 4;
  return 9;
}
/** Sort by rank, then 30-day spend (more money at risk first), then keys on more hosts first. */
export function prioritise<T extends { rank: number; spend30: number; hostCount: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.rank - b.rank || b.spend30 - a.spend30 || b.hostCount - a.hostCount);
}

export const EVIDENCE_LABEL: Record<Evidence, string> = {
  exposed: "Exposed", rotated_after: "Rotated after the window", rotated_before: "Rotated before the window",
  abuse_signal: "Unusual spend during the window", not_affected: "Not affected",
};
export const EVIDENCE_HELP: Record<Evidence, string> = {
  exposed: "The value that was live during the window is still the current value. Rotate now.",
  rotated_after: "The value live during the window was later replaced. It is dead only if it was revoked at the provider.",
  rotated_before: "Replaced before the window began.",
  abuse_signal: "Spend spiked during the window. Rotate first and check provider usage.",
  not_affected: "This key did not exist during the window.",
};

export const BEYOND_KEYS: Record<SourceKind, string[]> = {
  host: ["Database passwords and connection strings stored there", "Deploy tokens, last"],
  package: ["Pin or remove the bad version", "Rebuild from a clean base and redeploy, then rotate (rotating first sends the new key straight back to the bad code)"],
  image: ["Pin or remove the bad image tag", "Rebuild from a clean base and redeploy, then rotate"],
  workflow: ["Delete the workflow run logs and caches", "Review repository and organisation secrets", "Check recent pushes and new deploy keys"],
  tool: ["Reinstall from a trusted source", "Check that machine for new credentials or persistence"],
  vendor: ["Check the vendor's own dashboard for key usage", "Revoke any key you shared with them"],
};
export const needsCleanBuild = (k: SourceKind) => k === "package" || k === "image";

export function statusUpdate(o: { date: Date; sourceName: string; sourceKind: SourceKind; verification: string; statementUrl?: string | null; windowStart?: Date | null; windowEnd?: Date | null; rotated: number; total: number; abuse: number; remaining: string[]; nextUpdate?: string | null }) {
  const d = (x: Date) => x.toISOString().slice(0, 10);
  const kind = SOURCE_KINDS.find((k) => k.id === o.sourceKind)?.label.toLowerCase() ?? o.sourceKind;
  return [
    `Incident update (${d(o.date)}): ${o.sourceName} (${kind}) — ${o.verification === "vendor_confirmed" ? "vendor-confirmed" : "unverified report"}.`,
    ...(o.statementUrl ? [`Vendor statement: ${o.statementUrl}`] : []),
    `Window: ${o.windowStart ? d(o.windowStart) : "unknown"} to ${o.windowEnd ? d(o.windowEnd) : "unknown"}.`,
    `Progress: ${o.rotated}/${o.total} keys rotated. ${o.abuse} showed unusual spend.`,
    `Remaining: ${o.remaining.length ? o.remaining.join(", ") : "none"}.`,
    `Next update: ${o.nextUpdate?.trim() || "to be set"}`,
  ].join("\n");
}

export const RADIUS_ADVICE = [
  "One provider key per service and per environment. Don't share one key across production, preview and local.",
  "Cap spend at the provider for every AI key in a shared runtime.",
  "Keep keys server-side; never behind a public prefix.",
  "Prefer scoped or project keys over account-wide keys where the provider offers them.",
];
export const CONCENTRATION_ADVICE = "A gateway or proxy that holds many provider keys is a concentrated target: give each key its own spend cap and a tight rotation policy.";
