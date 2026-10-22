import { json } from "@/lib/http";
import { runAll } from "@/lib/alerts";

export const maxDuration = 300;
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET) return json({ error: "CRON_SECRET is not set" }, 503);
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return json({ error: "unauthorised" }, 401);
  return json({ sent: await runAll() });
}
