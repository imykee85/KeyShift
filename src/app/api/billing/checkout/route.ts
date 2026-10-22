import { body, handle, json } from "@/lib/http";
import { requireAdmin, session } from "@/lib/session";
import { createCheckout } from "@/lib/whop";

export const POST = handle(async (req: Request) => {
  const s = await session(); requireAdmin(s);
  const base = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  const b = await body<{ plan?: string }>(req);
  return json({ url: await createCheckout(s.orgId, `${base}/app/settings?paid=1`, b.plan === "growth" ? "growth" : "startup") });
});
