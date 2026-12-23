// GitHub App webhook: a push is checked within seconds. The signature is the only gate; the payload is used for ids and commit hashes only.
import { createHmac, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { db } from "@/lib/db";
import { json } from "@/lib/http";
import { onPush } from "@/lib/repo-watch";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export function verified(raw: string, header: string | null, secret: string) {
  const want = Buffer.from("sha256=" + createHmac("sha256", secret).update(raw).digest("hex")), got = Buffer.from(header ?? "");
  return want.length === got.length && timingSafeEqual(want, got);
}
interface Payload { ref?: string; deleted?: boolean; action?: string; commits?: { id: string; distinct?: boolean }[]; repository?: { full_name: string; default_branch: string }; installation?: { id: number }; repositories_removed?: { full_name: string }[] }

export async function POST(req: Request) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret) return json({ error: "GITHUB_WEBHOOK_SECRET is not set" }, 503);
  const raw = await req.text();
  if (!verified(raw, req.headers.get("x-hub-signature-256"), secret)) return json({ error: "bad signature" }, 401);
  const event = req.headers.get("x-github-event") ?? "";
  let p: Payload; try { p = JSON.parse(raw) as Payload; } catch { return json({ error: "bad body" }, 400); }
  const inst = String(p.installation?.id ?? "");
  if (event === "push" && inst && p.repository && !p.deleted && p.ref?.startsWith("refs/heads/")) {
    const repo = p.repository, commits = (p.commits ?? []).filter((c) => c.distinct !== false && /^[0-9a-f]{40}$/.test(c.id)).map((c) => c.id).slice(-100);
    after(() => onPush(inst, repo.full_name, p.ref === `refs/heads/${repo.default_branch}`, commits));
  } else if (event === "installation" && inst && (p.action === "deleted" || p.action === "suspend")) {
    await db.watchedRepo.deleteMany({ where: { installationId: inst } });
    if (p.action === "deleted") await db.githubInstall.deleteMany({ where: { installationId: inst } });
  } else if (event === "installation_repositories" && inst && p.repositories_removed?.length) {
    await db.watchedRepo.deleteMany({ where: { installationId: inst, fullName: { in: p.repositories_removed.map((r) => r.full_name) } } });
  }
  return json({ ok: true }, 202);
}
