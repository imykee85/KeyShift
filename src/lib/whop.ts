// Whop: one subscription plan (Startup $19, Growth $49). Same request and webhook shapes as the Eclipse adapter that was live-tested with Whop on 2026-10-20.
// Settings: WHOP_API_KEY and WHOP_WEBHOOK_SECRET (Secrets), WHOP_PLAN_STARTUP and WHOP_COMPANY_ID (Config values).
import { unwrapWebhook } from "@whop/sdk/helpers";
import { db } from "./db";
import { HttpError } from "./http";

const API = () => process.env.WHOP_API_BASE ?? "https://api.whop.com/api/v1";
const PERIOD_MS = 33 * 86_400_000; // a month plus grace; each renewal payment moves it forward
const ENDED = new Set(["canceled", "cancelled", "expired", "completed"]);
const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const idOf = (v: unknown) => text(v) ?? (v && typeof v === "object" ? text((v as { id?: unknown }).id) : undefined);

const whopPlan = (p: "startup" | "growth") => (p === "growth" ? process.env.WHOP_PLAN_GROWTH : process.env.WHOP_PLAN_STARTUP);
function ourPlan(whopId: string | undefined): "startup" | "growth" | undefined {
  if (!whopId) return undefined;
  if (whopId === process.env.WHOP_PLAN_GROWTH) return "growth";
  if (whopId === process.env.WHOP_PLAN_STARTUP) return "startup";
  return undefined;
}

export async function createCheckout(orgId: string, returnUrl: string, planId: "startup" | "growth" = "startup") {
  const plan = whopPlan(planId);
  if (!process.env.WHOP_API_KEY || !plan) throw new HttpError(503, "Payments are not set up yet.");
  const res = await fetch(`${API()}/checkout_configurations`, {
    signal: AbortSignal.timeout(15_000),
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.WHOP_API_KEY}` },
    body: JSON.stringify({ plan_id: plan, ...(process.env.WHOP_COMPANY_ID ? { account_id: process.env.WHOP_COMPANY_ID } : {}), redirect_url: returnUrl, metadata: { orgId, planId } }),
  });
  if (!res.ok) { console.error("whop checkout failed", res.status); throw new HttpError(502, "The checkout could not be opened. Try again in a moment."); }
  const b = (await res.json()) as { purchase_url?: string };
  if (!b.purchase_url) throw new HttpError(502, "The checkout could not be opened.");
  return b.purchase_url;
}

export async function cancelAtPeriodEnd(membershipId: string) {
  const res = await fetch(`${API()}/memberships/${encodeURIComponent(membershipId)}/cancel`, {
    signal: AbortSignal.timeout(15_000),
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
  const paid = (d.payment && typeof d.payment === "object" ? d.payment : {}) as Record<string, unknown>; // a refund carries its payment
  const membershipId = ev.type?.startsWith("membership.") ? idOf(d.id) : idOf(d.membership) ?? text(d.membership_id) ?? idOf(paid.membership) ?? text(paid.membership_id);
  let orgId = text(meta.orgId) ?? text((paid.metadata as Record<string, unknown> | undefined)?.orgId);
  if (!orgId && membershipId) orgId = (await db.org.findFirst({ where: { whopMembershipId: membershipId }, select: { id: true } }))?.id;
  let outcome = "ignored";

  if (ev.type === "payment.succeeded") {
    // Which of our plans was paid: Whop's plan id first, else our metadata (first payment), else the workspace's current plan (renewal).
    let plan = ourPlan(idOf(d.plan) ?? text(d.plan_id)) ?? (text(meta.planId) === "growth" ? "growth" : text(meta.planId) === "startup" ? "startup" : undefined);
    if (!orgId) return { status: 422, outcome: "unmatched payment" }; // Whop retries; the membership id may be saved by then
    if (!plan) { const cur = await db.org.findUnique({ where: { id: orgId }, select: { plan: true } }); if (cur?.plan === "growth" || cur?.plan === "startup") plan = cur.plan; }
    if (plan) {
      await db.org.upsert({ where: { id: orgId }, update: { plan, planUntil: new Date(Date.now() + PERIOD_MS), ...(membershipId ? { whopMembershipId: membershipId } : {}) }, create: { id: orgId, plan, planUntil: new Date(Date.now() + PERIOD_MS), whopMembershipId: membershipId } });
      outcome = "plan active";
    }
  } else if (ev.type === "refund.created" || ev.type === "refund.updated") {
    // A full refund ends the plan now. A part refund is a goodwill gesture: the plan stays.
    const back = Number(d.amount), total = Number(paid.total ?? paid.final_amount ?? paid.amount);
    if (text(d.status) !== "succeeded") outcome = "refund pending";
    else if (!orgId) return { status: 422, outcome: "unmatched refund" };
    else if (back > 0 && total > 0 && back < total) outcome = "part refund";
    else { await db.org.updateMany({ where: { id: orgId }, data: { plan: "free", planUntil: new Date() } }); outcome = "refunded, plan ended"; }
  } else if (ev.type === "membership.updated" || ev.type === "membership.activated") {
    const status = ev.type === "membership.activated" ? text(d.status) ?? "active" : text(d.status);
    if (orgId && status && ENDED.has(status)) { await db.org.update({ where: { id: orgId }, data: { plan: "free", planUntil: new Date() } }); outcome = "plan ended"; }
    else if (orgId && status === "active" && membershipId) { await db.org.update({ where: { id: orgId }, data: { whopMembershipId: membershipId } }); outcome = "membership saved"; }
  }
  await db.paymentEvent.create({ data: { id: deliveryId, type: ev.type ?? "unknown", orgId: orgId ?? null, outcome } });
  return { status: 200, outcome };
}
