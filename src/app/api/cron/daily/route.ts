import { json } from "@/lib/http";
import { runAll } from "@/lib/alerts";
import { recheckRepos } from "@/lib/repo-watch";
import { recheckVercel } from "@/lib/vercel";

export const maxDuration = 300;
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET) return json({ error: "CRON_SECRET is not set" }, 503);
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return json({ error: "unauthorised" }, 401);
  const repos = await recheckRepos(); // before the alerts, so they speak about today
  const vercel = await recheckVercel();
  return json({ repos, vercel, sent: await runAll() });
}
