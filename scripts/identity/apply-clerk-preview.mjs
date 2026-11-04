/**
 * Apply reviewed Vanta migrations and the preview Clerk schema.
 *
 * `supabase db push` defaults to --linked, and this checkout is linked to
 * production. This script never uses that default. It exits blocked until a
 * dedicated preview database URL passes the Clerk preview guard.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  DENIED_SUPABASE_PROJECT_REFS,
  collectClerkPreviewViolations,
} from "../../src/lib/identity/nonproduction-environment-guard.mjs";

const root = process.cwd();
const args = process.argv.slice(2);
const env = { ...process.env };
const apply = args.includes("--apply");

for (let index = 0; index < args.length; index += 1) {
  if (args[index] === "--env-file") Object.assign(env, readEnvFile(args[++index]));
}

const violations = collectClerkPreviewViolations(env);
const dbUrl = String(env.PREVIEW_DB_URL ?? "");
if (DENIED_SUPABASE_PROJECT_REFS.some((ref) => dbUrl.includes(ref))) {
  violations.push({ code: "live_project_selected", key: "PREVIEW_DB_URL" });
}
const previewRef = String(env.VANTA_PREVIEW_SUPABASE_PROJECT_REF ?? "").trim();
if (apply && previewRef && !dbUrl.includes(previewRef)) {
  violations.push({ code: "preview_url_mismatch", key: "PREVIEW_DB_URL" });
}

const linkedRef = readLinkedProjectRef();
if (linkedRef && DENIED_SUPABASE_PROJECT_REFS.includes(linkedRef)) {
  console.error("apply-clerk-preview: linked CLI project is a denied live project.");
  console.error("supabase db push --linked is refused.");
}

if (!apply || violations.length > 0) {
  console.error(apply ? "apply-clerk-preview: rejected" : "apply-clerk-preview: BLOCKED");
  for (const item of violations) console.error(`${item.code} ${item.key}`);
  process.exit(2);
}

const push = spawnSync(
  "supabase",
  ["db", "push", "--db-url", dbUrl, "--linked=false", "--yes"],
  { cwd: root, stdio: "inherit", env }
);
if (push.status !== 0) process.exit(push.status ?? 1);

const sql = fs.readFileSync(
  path.join(root, "supabase/preview-clerk/001_identity_storage_and_seed.sql"),
  "utf8"
);
const psql = spawnSync("psql", [dbUrl, "-v", "ON_ERROR_STOP=1", "-f", "-"], {
  input: sql,
  stdio: ["pipe", "inherit", "inherit"],
});
process.exit(psql.status ?? 1);

function readLinkedProjectRef() {
  const file = path.join(root, "supabase/.temp/project-ref");
  if (!fs.existsSync(file)) return "";
  return fs.readFileSync(file, "utf8").trim();
}

function readEnvFile(file) {
  const parsed = {};
  for (const line of fs.readFileSync(path.resolve(file), "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const index = line.indexOf("=");
    let value = line.slice(index + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    parsed[line.slice(0, index).trim()] = value;
  }
  return parsed;
}
