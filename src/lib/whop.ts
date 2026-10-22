// Whop: one subscription plan (Startup, $99/month). Same request and webhook shapes as the Eclipse adapter that was live-tested with Whop on 2026-10-20.
// Settings: WHOP_API_KEY and WHOP_WEBHOOK_SECRET (Secrets), WHOP_PLAN_STARTUP and WHOP_COMPANY_ID (Config values).
import { unwrapWebhook } from "@whop/sdk/helpers";
import { db } from "./db";
import { HttpError } from "./http";

const API = () => process.env.WHOP_API_BASE ?? "https://api.whop.com/api/v1";
const PERIOD_MS = 33 * 86_400_000; // a month plus grace; each renewal payment moves it forward
const ENDED = new Set(["canceled", "cancelled", "expired", "completed"]);
const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const idOf = (v: unknown) => text(v) ?? (v && typeof v === "object" ? text((v as { id?: unknown }).id) : undefined);

export async function createCheckout(orgId: string, returnUrl: string) {
  const plan = process.env.WHOP_PLAN_STARTUP;
  if (!process.env.WHOP_API_KEY || !plan) throw new HttpError(503, "Payments are not set up yet.");
  const res = await fetch(`${API()}/checkout_configurations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.WHOP_API_KEY}` },
    body: JSON.stringify({ plan_id: plan, ...(process.env.WHOP_COMPANY_ID ? { account_id: process.env.WHOP_COMPANY_ID } : {}), redirect_url: returnUrl, metadata: { orgId, planId: "startup" } }),
  });
  if (!res.ok) { console.error("whop checkout failed", res.status); throw new HttpError(502, "The checkout could not be opened. Try again in a moment."); }
  const b = (await res.json()) as { purchase_url?: string };
  if (!b.purchase_url) throw new HttpError(502, "The checkout could not be opened.");
  return b.purchase_url;
}

export async function cancelAtPeriodEnd(membershipId: string) {
  const res = await fetch(`${API()}/memberships/${encodeURIComponent(membershipId)}/cancel`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.WHOP_API_KEY}` }, body: JSON.stringify({ cancel_at_period_end: true }),
  });
  if (!res.ok) throw new HttpError(502, "The plan could not be cancelled right now. Try again, or cancel from your Whop account.");
}

/** Applies one verified webhook delivery. Returns what happened, for the event log. */
export async function handleWebhook(raw: string, headers: Headers): Promise<{ status: number; outcome: string }> {
  try { unwrapWebhook(raw, { headers: Object.fromEntries(headers), key: process.env.WHOP_WEBHOOK_SECRET ?? "" }); }
  catch { return { status: 401, outcome: "bad signature" }; }
  const ev = JSON.parse(raw) as { type?: string; account_id?: unknown; company_id?: unknown; data?: Record<string, unknown> };
  const company = text(ev.account_id) ?? text(ev.company_id);
  if (company && process.env.WHOP_COMPANY_ID && company !== process.env.WHOP_COMPANY_ID) return { status: 200, outcome: "other company" };
  const deliveryId = headers.get("webhook-id") ?? `${ev.type}:${idOf(ev.data?.id)}`;
  if (await db.paymentEvent.findUnique({ where: { id: deliveryId } })) return { status: 200, outcome: "duplicate" };
  const d = ev.data ?? {};
  const meta = (d.metadata && typeof d.metadata === "object" ? d.metadata : {}) as Record<string, unknown>;
  const membershipId = ev.type?.startsWith("membership.") ? idOf(d.id) : idOf(d.membership) ?? text(d.membership_id);
  let orgId = text(meta.orgId);
  if (!orgId && membershipId) orgId = (await db.org.findFirst({ where: { whopMembershipId: membershipId }, select: { id: true } }))?.id;
  let outcome = "ignored";

  if (ev.type === "payment.succeeded") {
    const planOk = !process.env.WHOP_PLAN_STARTUP || [idOf(d.plan), text(d.plan_id), text(meta.planId) === "startup" ? process.env.WHOP_PLAN_STARTUP : undefined].includes(process.env.WHOP_PLAN_STARTUP);
    if (!orgId) return { status: 422, outcome: "unmatched payment" }; // Whop retries; the membership id may be saved by then
    if (planOk) {
      await db.org.upsert({ where: { id: orgId }, update: { plan: "startup", planUntil: new Date(Date.now() + PERIOD_MS), ...(membershipId ? { whopMembershipId: membershipId } : {}) }, create: { id: orgId, plan: "startup", planUntil: new Date(Date.now() + PERIOD_MS), whopMembershipId: membershipId } });
      outcome = "plan active";
    }
  } else if (ev.type === "membership.updated" || ev.type === "membership.activated") {
    const status = ev.type === "membership.activated" ? text(d.status) ?? "active" : text(d.status);
    if (orgId && status && ENDED.has(status)) { await db.org.update({ where: { id: orgId }, data: { plan: "free", planUntil: new Date() } }); outcome = "plan ended"; }
    else if (orgId && status === "active" && membershipId) { await db.org.update({ where: { id: orgId }, data: { whopMembershipId: membershipId } }); outcome = "membership saved"; }
  }
  await db.paymentEvent.create({ data: { id: deliveryId, type: ev.type ?? "unknown", orgId: orgId ?? null, outcome } });
  return { status: 200, outcome };
}
