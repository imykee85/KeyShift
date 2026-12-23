import { session } from "@/lib/session";
import { db } from "@/lib/db";
import { json, body, handle } from "@/lib/http";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";
/** Repos this workspace is watching, and whether pushes reach us (the app's webhook is set). */
export const GET = handle(async () => {
  const s = await session();
  const repos = await db.watchedRepo.findMany({ where: { orgId: s.orgId }, orderBy: { createdAt: "asc" } });
  return json({ onPush: !!process.env.GITHUB_WEBHOOK_SECRET, repos: repos.map((r) => ({ fullName: r.fullName, installationId: r.installationId, isPrivate: r.isPrivate, files: r.files, commits: r.commits, complete: r.complete, found: r.found, lastScanAt: r.lastScanAt, lastPushAt: r.lastPushAt, lastError: r.lastError })) });
});
export const DELETE = handle(async (req: Request) => {
  const s = await session();
  const fullName = String((await body<{ fullName?: unknown }>(req)).fullName ?? "");
  const r = await db.watchedRepo.deleteMany({ where: { orgId: s.orgId, fullName } });
  if (r.count) await audit(s.orgId, s.name || s.userId, "repo_unwatched", { repo: fullName });
  return json({ ok: true });
});
