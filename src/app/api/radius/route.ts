import { handle, json } from "@/lib/http";
import { session } from "@/lib/session";
import { radius } from "@/lib/radius";

export const dynamic = "force-dynamic";
export const GET = handle(async () => { const s = await session(); return json(await radius(s.orgId)); });
