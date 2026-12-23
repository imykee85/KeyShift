import { after } from "next/server";
import { session } from "@/lib/session";
import { body, handle, json } from "@/lib/http";
import { syncVercel } from "@/lib/vercel";
import { runOrg } from "@/lib/alerts";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
export const POST = handle(async (req: Request) => {
  const s = await session();
  const b = await body<{ installationId?: unknown }>(req);
  const r = await syncVercel(s.orgId, String(b.installationId ?? ""), s.name || s.userId);
  after(() => runOrg(s.orgId, new Date(), { digest: false }).catch(() => {}));
  return json(r);
});
