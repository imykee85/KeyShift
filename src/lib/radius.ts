import { db } from "./db";
import { PROVIDERS } from "./core/detect";

/** Runtimes (process + environment) with the keys any code running there can read, and the components known to run there. */
export async function radius(orgId: string) {
  const locs = await db.keyLocation.findMany({ where: { key: { orgId: orgId, status: "active" } }, include: { key: { select: { id: true, label: true, isAI: true, provider: true } } } });
  const comps = await db.component.findMany({ where: { orgId: orgId }, include: { runtimes: true } });
  const map = new Map<string, { runtime: string; ai: Map<string, string>; other: Map<string, string>; hosts: Set<string> }>();
  for (const l of locs) {
    const rt = l.runtimeRef || l.ref;
    const m = map.get(rt) ?? { runtime: rt, ai: new Map(), other: new Map(), hosts: new Set<string>() };
    (l.key.isAI ? m.ai : m.other).set(l.key.id, `${l.key.label} (${PROVIDERS[l.key.provider] ?? l.key.provider})`);
    m.hosts.add(l.host); map.set(rt, m);
  }
  const runtimes = [...map.values()].map((m) => ({
    runtime: m.runtime, aiKeys: [...m.ai.values()], otherKeys: [...m.other.values()], hosts: [...m.hosts],
    components: comps.filter((c) => c.runtimes.some((r) => r.runtimeRef === m.runtime)).map((c) => ({ id: c.id, kind: c.kind, name: c.name, highConcentration: c.highConcentration })),
  })).sort((a, b) => b.aiKeys.length - a.aiKeys.length);
  return { runtimes, components: comps.map((c) => ({ id: c.id, kind: c.kind, name: c.name, version: c.version, highConcentration: c.highConcentration, runtimes: c.runtimes.map((r) => r.runtimeRef) })) };
}
