import type { Org } from "@prisma/client";
import { HttpError } from "./http";

export const FREE_KEY_LIMIT = 5;
export const PLANS = {
  free: { name: "Free", price: 0, keys: FREE_KEY_LIMIT },
  startup: { name: "Startup", price: 99, keys: Infinity },
} as const;

/** Paid features stay on while the plan has not lapsed (a grace day on top of the paid period). */
export function isPaid(org: Pick<Org, "plan" | "planUntil">, now = new Date()) {
  return org.plan === "startup" && (!org.planUntil || org.planUntil.getTime() + 86_400_000 > now.getTime());
}
export function requirePaid(org: Pick<Org, "plan" | "planUntil">, feature: string) {
  if (!isPaid(org)) throw new HttpError(402, `${feature} is part of the Startup plan.`, "UPGRADE");
}
