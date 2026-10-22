import { db } from "@/lib/db";
import { handle, HttpError, json } from "@/lib/http";
import { session } from "@/lib/session";
import { open } from "@/lib/secret-box";
import { sendSlack } from "@/lib/notify";

export const POST = handle(async () => {
  const s = await session();
  const o = await db.org.findUniqueOrThrow({ where: { id: s.orgId } });
  if (!o.slackWebhookEnc) throw new HttpError(400, "Add a Slack webhook first.");
  const ok = await sendSlack(open(o.slackWebhookEnc), "✅ Keyshift is connected. Spend spikes, exposures and the Monday digest will arrive here.");
  if (!ok) throw new HttpError(502, "Slack didn't accept the message. Check the webhook address.");
  return json({ ok: true });
});
