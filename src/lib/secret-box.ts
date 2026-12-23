// Encrypts the few settings that are themselves sensitive (the Slack webhook address) and hashes ingest tokens.
// The key comes from KEYSHIFT_SECRET_KEY (32+ random characters, a Secret in Vercel).
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

function key() {
  const k = process.env.KEYSHIFT_SECRET_KEY;
  if (!k || k.length < 32) throw new Error("KEYSHIFT_SECRET_KEY is not set (32+ characters)");
  return createHash("sha256").update(k).digest();
}
export function seal(plain: string) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), enc.toString("base64url")].join(".");
}
export function open(sealed: string) {
  const [v, iv, tag, enc] = sealed.split(".");
  if (v !== "v1") throw new Error("unknown sealed format");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(enc, "base64url")), d.final()]).toString("utf8");
}
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const newAgentToken = () => "ksm_" + randomBytes(24).toString("base64url");
export const newIngestToken = () => "ksi_" + randomBytes(24).toString("base64url");
