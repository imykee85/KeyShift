import { NextResponse } from "next/server";
export class HttpError extends Error { constructor(public status: number, message: string, public code?: string) { super(message); } }
export const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
/** Wraps a route: known errors become plain JSON; anything else is logged without the request body and answered with a generic message. */
export function handle<A extends unknown[]>(fn: (...a: A) => Promise<Response>) {
  return async (...a: A) => {
    try { return await fn(...a); }
    catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, code: e.code }, e.status);
      console.error("route error:", e instanceof Error ? e.message : "unknown");
      return json({ error: "Something went wrong. Try again in a moment." }, 500);
    }
  };
}
export async function body<T = Record<string, unknown>>(req: Request, max = 200_000): Promise<T> {
  const text = await req.text();
  if (text.length > max) throw new HttpError(413, "That request is too large.");
  try { return JSON.parse(text || "{}") as T; } catch { throw new HttpError(400, "That request could not be read."); }
}
