import { db } from "./db";
import { isPaid } from "./plan";
import { open } from "./secret-box";
import { sendEmail, sendSlack } from "./notify";

/** Instant message to the workspace: Slack on the Startup plan, else the alert email. Never throws. */
export async function notifyOrg(orgId: string, text: string, subject = "Keyshift"): Promise<boolean> {
  try {
    const org = await db.org.findUnique({ where: { id: orgId } });
    if (!org) return false;
    if (isPaid(org) && org.slackWebhookEnc && (await sendSlack(open(org.slackWebhookEnc), text))) return true;
    if (org.alertEmail) return sendEmail(org.alertEmail, subject, text.replace(/\*/g, "").replace(/<([^|>]+)\|[^>]+>/g, "$1"));
  } catch (e) { console.error("notify failed", e instanceof Error ? e.message : ""); }
  return false;
}
