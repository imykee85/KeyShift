import { db } from "./db";
import { HttpError } from "./http";

/** At most `max` calls per `seconds` for this key, counted in the database so it holds across servers. */
export async function limit(key: string, max: number, seconds: number) {
  const now = new Date(), old = new Date(now.getTime() - seconds * 1000);
  const [r] = await db.$queryRaw<{ n: number }[]>`INSERT INTO rate_limits (key, start_at, n) VALUES (${key}, ${now}, 1)
    ON CONFLICT (key) DO UPDATE SET n = CASE WHEN rate_limits.start_at < ${old} THEN 1 ELSE rate_limits.n + 1 END, start_at = CASE WHEN rate_limits.start_at < ${old} THEN ${now} ELSE rate_limits.start_at END RETURNING n`;
  if (r.n > max) throw new HttpError(429, "That's a lot in a short time. Wait a few minutes and try again.");
}
