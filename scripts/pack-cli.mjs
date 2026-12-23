// Builds public/keyshift.tgz, the download behind `npx https://usekeyshift.dev/keyshift.tgz scan`. Run after any change in packages/cli
// (a test fails when the two differ). The npm name "keyshift" belongs to someone else's keyboard tool: never tell people to run `npx keyshift`.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const root = new URL("..", import.meta.url).pathname, out = mkdtempSync(join(tmpdir(), "ks-pack-"));
const [{ filename }] = JSON.parse(execFileSync("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", out], { cwd: join(root, "packages/cli"), encoding: "utf8" }));
copyFileSync(join(out, filename), join(root, "public/keyshift.tgz"));
console.log("public/keyshift.tgz written");
