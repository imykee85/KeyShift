// Repos a workspace connected: scan, save what was found, and keep it true as the code changes.
import { db } from "./db";
import { HttpError } from "./http";
import { addKeys, type NewKey } from "./inventory";
import { FREE_KEY_LIMIT, isPaid } from "./plan";
import { scanRepo, type RepoScan } from "./github-app";
import { exposureScore, type Finding } from "./core/detect";
import { runOrg } from "./alerts";
import { audit } from "./audit";
import { checkMany } from "./live-check";
import { notifyOrg } from "./notify-org";

const VAR = /^[A-Za-z_$][A-Za-z0-9_$.\-]{0,119}$/;
function toItems(f: Finding, fullName: string): NewKey[] {
  return f.locations.map((l) => ({
    provider: f.provider, fingerprint: f.fingerprint, prefix: f.prefix, last4: f.last4, label: l.variable?.slice(0, 120) || undefined,
    host: "github", ref: l.source.slice(0, 200), varName: l.variable && VAR.test(l.variable) ? l.variable : null, runtimeRef: fullName, live: f.live,
    exposure: l.public ? "public" : l.hardcoded ? "hardcoded" : null, context: "build",
    gitTracked: !!f.committed, publicRepo: !!f.publicRepo, inHistory: !!l.inHistory, commitSha: l.commitSha ?? null, committedAt: l.committedAt ? new Date(l.committedAt) : null,
  }));
}
const worstFirst = (a: Finding, b: Finding) => exposureScore(b) - exposureScore(a) || Number(b.isAI) - Number(a.isAI) || Number(!!a.locations[0]?.inHistory) - Number(!!b.locations[0]?.inHistory);

export interface TrackResult { repo: string; files: number; commits: number; complete: boolean; notes: string[]; private: boolean; total: number; locked: number; added: number; keys: { id: string; fingerprint: string }[]; findings: Finding[]; liveCheck: boolean }

/** Values that were already replaced are dead, and findings the person removed stay removed. */
export async function settled(orgId: string) {
  const [old, ignored] = await Promise.all([
    db.rotation.findMany({ where: { key: { orgId }, oldFingerprint: { not: null } }, select: { oldFingerprint: true } }),
    db.ignoredKey.findMany({ where: { orgId }, select: { fingerprint: true } }),
  ]);
  return new Set([...old.map((r) => r.oldFingerprint!), ...ignored.map((i) => i.fingerprint)]);
}

/** Key values are kept in memory during a scan only when the workspace opted in to the live check. */
const valuesFor = async (orgId: string) => ((await db.org.findUniqueOrThrow({ where: { id: orgId } })).liveCheck ? new Map<string, string>() : undefined);
const RECHECK = 20 * 3_600_000;
/** Opt-in. Asks each provider whether the found keys still work, and whether a value that was "rotated" was really switched off. */
async function testKeys(orgId: string, kept: Finding[], all: Finding[], values: Map<string, string>) {
  const seen = new Map((await db.key.findMany({ where: { orgId, fingerprint: { in: kept.map((f) => f.fingerprint) } }, select: { fingerprint: true, liveStatus: true, liveCheckedAt: true } })).map((k) => [k.fingerprint, k]));
  const replaced = new Map((await db.rotation.findMany({ where: { key: { orgId }, oldFingerprint: { in: all.map((f) => f.fingerprint) } }, include: { key: { select: { id: true, label: true } } } })).map((r) => [r.oldFingerprint!, r.key]));
  const stale = kept.filter((f) => { const k = seen.get(f.fingerprint); return !k?.liveStatus || Date.now() - (k.liveCheckedAt?.getTime() ?? 0) > RECHECK; });
  const old = all.filter((f) => replaced.has(f.fingerprint));
  const res = await checkMany(orgId, [...stale, ...old].flatMap((f) => { const value = values.get(f.fingerprint); return value ? [{ provider: f.provider, fingerprint: f.fingerprint, value }] : []; }));
  for (const f of kept) {
    f.live = res.get(f.fingerprint) ?? (seen.get(f.fingerprint)?.liveStatus as "live" | "dead" | undefined) ?? undefined;
    // A Firebase or Maps web key is harmless in the page, unless Gemini accepts it too: then anyone can spend on it.
    if (f.provider === "google") { if (f.live === "live") { f.provider = "gemini"; f.isAI = f.public = f.committed = true; for (const l of f.locations) l.public = true; } else f.live = undefined; }
  }
  for (const f of old) if (res.get(f.fingerprint) === "live") {
    const k = replaced.get(f.fingerprint)!, text = `🔴 ${k.label} was marked rotated, but the old key (…${f.last4}) still works and is readable in ${f.locations[0]?.source ?? "your repo"}. Revoke it at the provider.`;
    const made = await db.alert.createMany({ data: [{ orgId, keyId: k.id, kind: "exposure", severity: "critical", dedupe: `old-live:${f.fingerprint}`, payload: { text } }], skipDuplicates: true });
    if (made.count) await notifyOrg(orgId, text, "KeyShift: an old key still works");
  }
}

async function save(orgId: string, fullName: string, scan: RepoScan, actor: string, values?: Map<string, string>) {
  const org = await db.org.findUniqueOrThrow({ where: { id: orgId } });
  const skip = await settled(orgId);
  const live = scan.findings.filter((f) => !skip.has(f.fingerprint)).sort(worstFirst);
  const known = new Set((await db.key.findMany({ where: { orgId, fingerprint: { in: live.map((f) => f.fingerprint) } }, select: { fingerprint: true } })).map((k) => k.fingerprint));
  let room = isPaid(org) ? Infinity : Math.max(0, FREE_KEY_LIMIT - (await db.key.count({ where: { orgId, status: "active" } })));
  const kept = live.filter((f) => known.has(f.fingerprint) || room-- > 0);
  if (values) { await testKeys(orgId, kept, scan.findings, values); values.clear(); }
  const r = kept.length ? await addKeys(orgId, kept.flatMap((f) => toItems(f, fullName)), undefined, actor) : { added: 0 };
  return { live, kept, added: r.added, liveCheck: org.liveCheck };
}

/** Full check of a repo's current files and recent history. Saves the findings, corrects old ones, and remembers the repo. */
export async function scanAndTrack(orgId: string, installationId: string, fullName: string, actor: string, o: { commits?: string[] } = {}): Promise<TrackResult> {
  const values = await valuesFor(orgId);
  const scan = await scanRepo(installationId, fullName, { ...o, values });
  const { live, kept, added, liveCheck } = await save(orgId, fullName, scan, actor, values);
  // A tracked place that is no longer in the current files: the value is still in git history, so it stays, marked as such.
  const here = new Set(scan.findings.flatMap((f) => f.locations.filter((l) => !l.inHistory).map((l) => `${f.fingerprint}|${l.source.slice(0, 200)}|${l.variable ?? ""}`)));
  const rows = await db.keyLocation.findMany({ where: { host: "github", runtimeRef: fullName, gitTracked: true, key: { orgId } }, include: { key: { select: { fingerprint: true } } } });
  if (scan.filesComplete) {
    const gone = rows.filter((l) => !l.inHistory && !here.has(`${l.key.fingerprint}|${l.ref}|${l.varName ?? ""}`));
    if (gone.length) await db.keyLocation.updateMany({ where: { id: { in: gone.map((g) => g.id) } }, data: { inHistory: true } });
  }
  if (rows.length) await db.keyLocation.updateMany({ where: { id: { in: rows.map((l) => l.id) } }, data: { publicRepo: !scan.private } }); // the repo may have been made public or private
  const data = { installationId, isPrivate: scan.private, headSha: scan.sha || null, files: scan.files, found: live.length, lastScanAt: new Date(), lastError: null, ...(o.commits ? {} : { commits: scan.commits, complete: scan.complete }) };
  const before = await db.watchedRepo.findUnique({ where: { orgId_fullName: { orgId, fullName } } });
  await db.watchedRepo.upsert({ where: { orgId_fullName: { orgId, fullName } }, update: data, create: { orgId, fullName, ...data } });
  if (!before) await audit(orgId, actor, "repo_watched", { repo: fullName });
  const keys = await db.key.findMany({ where: { orgId, fingerprint: { in: kept.map((f) => f.fingerprint) } }, select: { id: true, fingerprint: true } });
  return { repo: fullName, files: scan.files, commits: scan.commits, complete: scan.complete, notes: scan.notes, private: scan.private, total: live.length, locked: live.length - kept.length, added, keys, findings: kept, liveCheck };
}

/** A push reached GitHub. Every workspace watching that repo gets it checked now, and an alert at once if a key was in it. */
export async function onPush(installationId: string, fullName: string, isDefault: boolean, commits: string[]) {
  const watchers = await db.watchedRepo.findMany({ where: { installationId, fullName } });
  for (const w of watchers) {
    try {
      if (isDefault) await scanAndTrack(w.orgId, installationId, fullName, "github push", { commits });
      else if (commits.length) { const values = await valuesFor(w.orgId); await save(w.orgId, fullName, await scanRepo(installationId, fullName, { commits, files: false, values }), "github push", values); }
      await db.watchedRepo.update({ where: { id: w.id }, data: { lastPushAt: new Date(), lastError: null } });
    } catch (e) { await fail(w.id, e); }
    await runOrg(w.orgId, new Date(), { digest: false }).catch((e) => console.error("alerts after a push failed", e instanceof Error ? e.message : ""));
  }
}
const fail = (id: string, e: unknown) => {
  console.error("repo check failed", e instanceof Error ? e.message : "");
  return db.watchedRepo.update({ where: { id }, data: { lastError: e instanceof HttpError ? e.message.slice(0, 200) : "The last check failed. It will be tried again." } }).catch(() => {});
};

/** Daily safety net: checks every watched repo again, oldest first, until the time is used up. */
export async function recheckRepos(budgetMs = 200_000) {
  const until = Date.now() + budgetMs; let n = 0;
  for (const w of await db.watchedRepo.findMany({ orderBy: { lastScanAt: { sort: "asc", nulls: "first" } }, take: 500 })) {
    if (Date.now() > until) break;
    try { await scanAndTrack(w.orgId, w.installationId, w.fullName, "daily check"); n++; } catch (e) { await fail(w.id, e); }
  }
  return n;
}

export async function assertRepo(orgId: string, installationId: string, fullName: string) {
  if (!/^\d{1,12}$/.test(installationId)) throw new HttpError(400, "Pick a GitHub connection first.");
  if (!/^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/.test(fullName)) throw new HttpError(400, "Pick a repo first.");
  if (!(await db.githubInstall.findUnique({ where: { orgId_installationId: { orgId, installationId } } }))) throw new HttpError(404, "That GitHub connection is not in this workspace.");
}
