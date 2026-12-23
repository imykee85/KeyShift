import raw from "./demo-data.json";

/* Sample workspace for design previews (src/lib/demo.ts). Lives in this tab only: a change here is forgotten on reload. All keys are made up. */
type Obj = Record<string, unknown>;
// Move every date forward by the days since the sample was recorded, so "today" is always today.
const shift = Math.round((Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(raw.at)) / 86_400_000);
const moved = JSON.parse(JSON.stringify(raw).replace(/\b20\d\d-\d\d-\d\d(?=[T"\s])/g, (d) => new Date(Date.parse(d) + shift * 86_400_000).toISOString().slice(0, 10))) as { get: Record<string, Obj>; detail: Record<string, { rotations: Obj[] }> };
const keys = () => (moved.get["/api/keys"] as { keys: Obj[] }).keys;

export async function demoApi<T>(path: string, body: Obj | undefined, fail: (m: string) => Error): Promise<T> {
  const clone = (x: unknown) => JSON.parse(JSON.stringify(x)) as T;
  if (body) {
    if (path !== "/api/rotations") throw fail("This is a design preview with sample data, so nothing is saved.");
    for (const id of body.ids as string[]) {
      const k = keys().find((x) => x.id === id); if (!k) continue;
      const now = new Date().toISOString(), days = k.rotationDays as number, safe = !k.public && !k.hardcoded;
      moved.detail[id].rotations.unshift({ id: now, method: "manual", by: "You", at: now, newFingerprint: null });
      if (body.newFingerprint) { k.fingerprint = body.newFingerprint; if (body.newLast4) k.last4 = body.newLast4; }
      Object.assign(k, { lastRotatedAt: now.slice(0, 10), risk: { ...(k.risk as Obj), dueInDays: days, ...(safe ? { score: 0, level: "Healthy", reasons: [] } : { reasons: ((k.risk as Obj).reasons as string[]).filter((r) => !/overdue|rotat|due/i.test(r)) }) } });
    }
    return clone({ ok: true });
  }
  const id = path.match(/^\/api\/keys\/([^/]+)$/)?.[1];
  if (id) { const k = keys().find((x) => x.id === id); if (k) return clone({ key: { ...k, ...moved.detail[id] } }); }
  if (path === "/api/github/watch") return clone({ onPush: true, repos: [] });
  if (path === "/api/github/repos") return clone({ accounts: [] });
  if (moved.get[path]) return clone(moved.get[path]);
  throw fail("Not part of this preview.");
}
