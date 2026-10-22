// Owner-only traction numbers, counted from our own tables. Real numbers only; nothing estimated.
import { currentUser } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { handle, HttpError, json } from "@/lib/http";
import { clerkEnabled, session } from "@/lib/session";

const DAY = 86_400_000;
export const dynamic = "force-dynamic";
export const GET = handle(async () => {
  await session();
  const admins = (process.env.ADMIN_EMAILS ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  const email = clerkEnabled ? (await currentUser())?.primaryEmailAddress?.emailAddress?.toLowerCase() : process.env.KEYSHIFT_DEV_USER && !process.env.VERCEL ? admins[0] : undefined;
  if (!email || !admins.includes(email)) throw new HttpError(403, "Owner only.");
  const now = Date.now(), d30 = new Date(now - 30 * DAY), d7 = new Date(now - 7 * DAY);
  const [orgs, activated, rotations, incidents, verifiedCaps, plans, scans, corpus, corpusWeek, cohort] = await Promise.all([
    db.org.count(),
    db.org.count({ where: { keys: { some: {} } } }),
    db.rotation.count({ where: { createdAt: { gte: d30 } } }),
    db.incident.count({ where: { createdAt: { gte: d30 } } }),
    db.key.count({ where: { capStatus: "verified", capVerifiedAt: { gte: d7 } } }),
    db.org.groupBy({ by: ["plan"], _count: true }),
    db.scanCount.aggregate({ _sum: { n: true }, where: { day: { gte: d30 } } }),
    db.leakEntry.count(),
    db.leakEntry.count({ where: { firstSeen: { gte: d7 } } }),
    db.org.findMany({ where: { createdAt: { gte: new Date(now - 35 * DAY), lt: new Date(now - 28 * DAY) } }, select: { id: true } }),
  ]);
  const active = cohort.length ? await db.auditEvent.groupBy({ by: ["orgId"], where: { orgId: { in: cohort.map((c) => c.id) }, createdAt: { gte: d7 } } }) : [];
  return json({
    asOf: new Date().toISOString(), workspaces: orgs, activated, rotations30: rotations, incidents30: incidents, capsVerified: verifiedCaps,
    plans: Object.fromEntries(plans.map((p) => [p.plan, p._count])), optInScans30: scans._sum.n ?? 0, leakCorpus: corpus, leakCorpusWeek: corpusWeek,
    week4: { cohort: cohort.length, active: active.length },
  });
});
