import { handle, json } from "@/lib/http";
import { requireAdmin, session } from "@/lib/session";
import { createCheckout } from "@/lib/whop";

export const POST = handle(async (req: Request) => {
  const s = await session(); requireAdmin(s);
  const base = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  return json({ url: await createCheckout(s.orgId, `${base}/app/settings?paid=1`) });
});
