import { db } from "@/lib/db";
import { body, handle, HttpError, json } from "@/lib/http";
import { session } from "@/lib/session";
import { cleanText } from "@/lib/inventory";
import { knownRuntimes } from "@/lib/incidents";
import { SOURCE_KINDS } from "@/lib/core/incident";

/** Record a component and where it runs, so a later incident is one click. */
export const POST = handle(async (req: Request) => {
  const s = await session();
  const b = await body<Record<string, unknown>>(req);
  const kind = String(b.kind);
  if (!SOURCE_KINDS.some((k) => k.id === kind) || kind === "host" || kind === "vendor") throw new HttpError(400, "Components are packages, images, workflows or tools.");
  const name = cleanText(b.name, 120, "Name", true)!;
  const all = await knownRuntimes(s.orgId);
  const runtimes = Array.isArray(b.runtimes) ? b.runtimes.map(String).filter((r) => all.includes(r)) : [];
  const c = await db.component.upsert({ where: { orgId_kind_name: { orgId: s.orgId, kind, name } }, update: { version: cleanText(b.version, 60, "Version"), highConcentration: !!b.highConcentration }, create: { orgId: s.orgId, kind, name, version: cleanText(b.version, 60, "Version"), highConcentration: !!b.highConcentration } });
  await db.componentRuntime.deleteMany({ where: { componentId: c.id } });
  if (runtimes.length) await db.componentRuntime.createMany({ data: runtimes.map((runtimeRef) => ({ componentId: c.id, runtimeRef })) });
  return json({ id: c.id });
});
