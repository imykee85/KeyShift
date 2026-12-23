import { auth, currentUser } from "@clerk/nextjs/server";
import { db } from "./db";
import { HttpError } from "./http";

export const clerkEnabled = !!(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY);

export interface Session { userId: string; orgId: string; isAdmin: boolean; name: string }

/** The signed-in person and their workspace: the active Clerk organization, else their own personal workspace. Creates the workspace row once. */
export async function session(): Promise<Session> {
  if (!clerkEnabled) {
    if (process.env.KEYSHIFT_DEV_USER && !process.env.VERCEL) return ensure({ userId: process.env.KEYSHIFT_DEV_USER, orgId: process.env.KEYSHIFT_DEV_USER, isAdmin: true, name: "Dev" });
    throw new HttpError(401, "Sign in first.");
  }
  const a = await auth();
  if (!a.userId) throw new HttpError(401, "Sign in first.");
  const orgId = a.orgId ?? a.userId;
  const isAdmin = !a.orgId || a.orgRole === "org:admin";
  let name = "", email = "";
  try { const u = await currentUser(); email = u?.primaryEmailAddress?.emailAddress ?? ""; name = u?.fullName || u?.username || u?.primaryEmailAddress?.emailAddress?.split("@")[0] || ""; } catch {}
  return ensure({ userId: a.userId, orgId, isAdmin, name }, email);
}

/** Creates the workspace once. Its alerts go to the address of whoever opened it first, until they change it in Settings. */
async function ensure(s: Session, email = ""): Promise<Session> {
  // Several requests from a new workspace's first page arrive together; a lost race to create the row is fine.
  try { await db.org.upsert({ where: { id: s.orgId }, update: {}, create: { id: s.orgId, alertEmail: email || null } }); }
  catch (e) { if ((e as { code?: string }).code !== "P2002") throw e; }
  return s;
}

export function requireAdmin(s: Session) {
  if (!s.isAdmin) throw new HttpError(403, "Only workspace admins can do this.", "NOT_ADMIN");
}
