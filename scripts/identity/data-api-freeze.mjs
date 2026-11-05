/**
 * Data API write freeze for the clean-slate maintenance window.
 *
 *   --action status|freeze|restore --target preview|production [--sha <approved sha>]
 *
 * Freeze removes `public` from the PostgREST exposed schemas so anon and authenticated
 * requests cannot read or write application tables. SQL run by the operator, the
 * Storage API, and the Auth Admin API keep working. Restore puts back the recorded value.
 */
import { execFileSync } from "node:child_process";
import { approvalPhrase, PREVIEW_REF, PRODUCTION_REF } from "./clean-slate-reset.mjs";

const OPEN_SCHEMAS = "public,graphql_public";
const FROZEN_SCHEMAS = "graphql_public";

const args = {};
const argv = process.argv.slice(2);
for (let index = 0; index < argv.length; index += 1) {
  if (argv[index].startsWith("--")) args[argv[index].slice(2)] = argv[index + 1];
}

function stop(message) {
  console.log(`STOP ${message}`);
  process.exit(2);
}

const ref = args.target === "production" ? PRODUCTION_REF : args.target === "preview" ? PREVIEW_REF : null;
if (!ref) stop("unknown target");
const token = process.env.SUPABASE_ACCESS_TOKEN ?? "";
if (!token.startsWith("sbp_")) stop("SUPABASE_ACCESS_TOKEN is required");

async function api(path, init = {}) {
  const response = await fetch(`https://api.supabase.com${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  if (!response.ok) stop(`management ${init.method ?? "GET"} ${path} returned ${response.status}`);
  return response.json();
}

async function anonStatus() {
  const keys = await api(`/v1/projects/${ref}/api-keys`);
  const anon = keys.find((item) => item.name === "anon")?.api_key ?? keys.find((item) => item.type === "publishable")?.api_key;
  const response = await fetch(`https://${ref}.supabase.co/rest/v1/movement_profiles?select=id&limit=1`, {
    headers: { apikey: anon, Authorization: `Bearer ${anon}` },
  });
  return response.status;
}

async function waitFor(predicate) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const status = await anonStatus();
    if (predicate(status)) return status;
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  return anonStatus();
}

const current = (await api(`/v1/projects/${ref}/postgrest`)).db_schema;
if (args.action === "status") {
  console.log(JSON.stringify({ ref, db_schema: current, anon_table_read: await anonStatus() }));
  process.exit(0);
}

if (args.target === "production") {
  const sha = args.sha ?? "";
  const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  if (head !== sha || process.env.VANTA_CUTOVER_APPROVAL !== approvalPhrase(sha)) stop("production freeze needs the founder approval phrase and approved SHA");
}

if (args.action === "freeze") {
  if (current !== OPEN_SCHEMAS) stop(`unexpected exposed schemas ${current}`);
  await api(`/v1/projects/${ref}/postgrest`, { method: "PATCH", body: JSON.stringify({ db_schema: FROZEN_SCHEMAS }) });
  const status = await waitFor((value) => value >= 400);
  console.log(JSON.stringify({ ref, action: "freeze", anon_table_read: status }));
  if (status < 400) stop("freeze did not take effect");
} else if (args.action === "restore") {
  await api(`/v1/projects/${ref}/postgrest`, { method: "PATCH", body: JSON.stringify({ db_schema: OPEN_SCHEMAS }) });
  const status = await waitFor((value) => value === 200);
  console.log(JSON.stringify({ ref, action: "restore", anon_table_read: status }));
  if (status !== 200) stop("restore did not take effect");
} else {
  stop("unknown action");
}
