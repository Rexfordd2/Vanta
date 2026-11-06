/**
 * Disposable local rehearsal for the legacy write freeze.
 * Refuses any URL that is not loopback or that names a hosted project.
 * Prints counts and denial markers only.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import {
  applyLocalFreeze,
  applyLocalRestore,
  assertDisposableTarget,
  evaluateWriteProbe,
  localAuthConfig,
  queryPostgres,
  runPostgres,
  schemaFreezeSql,
} from "./legacy-write-freeze.mjs";

const workdir = process.env.VANTA_FREEZE_STACK ?? "";
const psqlPath = process.env.PSQL_PATH ?? "C:\\Program Files\\PostgreSQL\\18\\bin\\psql.exe";
const configPath = `${workdir}\\supabase\\config.toml`;
if (!workdir.includes("vanta-freeze-stack")) {
  console.log("STOP rehearsal workdir must be the disposable vanta-freeze-stack");
  process.exit(2);
}
process.env.PSQL_PATH = psqlPath;

function supabase(args) {
  const result = spawnSync("npx", ["supabase", ...args, "--workdir", workdir, "--yes"], {
    encoding: "utf8",
    shell: true,
    timeout: 300000,
  });
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || "supabase command failed").slice(0, 500));
  return result.stdout ?? "";
}

function statusEnv() {
  const stdout = supabase(["status", "-o", "env"]);
  return Object.fromEntries(
    stdout.split(/\r?\n/).filter((line) => line.includes("=")).map((line) => {
      const index = line.indexOf("=");
      return [line.slice(0, index), line.slice(index + 1).replace(/^"|"$/g, "")];
    }),
  );
}

function writeAuth(mode) {
  writeFileSync(configPath, localAuthConfig(readFileSync(configPath, "utf8"), mode));
}

async function waitForApi(apiUrl, key) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const response = await fetch(`${apiUrl}/auth/v1/health`, { headers: { apikey: key } });
      if (response.status < 500) return;
    } catch {
      // The gateway resets connections for a few seconds after the containers start.
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error("local API did not return after restart");
}

async function waitForNotesSchema(exposed) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      const response = await fetch(`${apiUrl}/rest/v1/notes?select=id&limit=0`, {
        headers: { apikey: anon, Authorization: `Bearer ${anon}` },
      });
      const text = await response.text();
      const hidden = text.includes("PGRST205") || text.includes("PGRST106");
      if (exposed ? !hidden && response.status < 500 : hidden) return;
    } catch {
      // The gateway can reset while PostgREST reloads its schema cache.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(exposed ? "public schema did not return" : "frozen schema did not return");
}

async function request(url, { key, token, body, method = "POST", contentType = "application/json", headers = {} }) {
  const response = await fetch(url, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${token ?? key}`,
      ...(body == null ? {} : { "Content-Type": contentType }),
      ...headers,
    },
    body: body == null ? undefined : contentType === "application/json" ? JSON.stringify(body) : body,
  });
  const text = await response.text();
  let parsed = text;
  try { parsed = JSON.parse(text); } catch { parsed = text.slice(0, 300); }
  return { status: response.status, body: parsed };
}

function count(databaseUrl, sql) {
  return Number(queryPostgres(databaseUrl, sql, psqlPath)[0].n);
}

const report = [];
function record(name, result) {
  report.push({ name, pass: result.pass, marker: result.marker ?? null, reason: result.reason ?? null });
  if (!result.pass) throw new Error(`${name}: ${result.reason ?? "failed"}`);
}

const env = statusEnv();
const databaseUrl = env.DB_URL;
const apiUrl = env.API_URL;
const anon = env.ANON_KEY || env.PUBLISHABLE_KEY;
const service = env.SERVICE_ROLE_KEY || env.SECRET_KEY;
assertDisposableTarget(databaseUrl);
assertDisposableTarget(apiUrl);
if (!apiUrl.includes("127.0.0.1:54421") || !databaseUrl.includes("127.0.0.1:54422")) {
  throw new Error("rehearsal is not pointed at the disposable ports");
}

const password = randomBytes(18).toString("base64url");
const email = "freeze-probe@users.vanta.invalid";
writeAuth("open");
supabase(["stop"]);
supabase(["start"]);
await waitForApi(apiUrl, anon);

runPostgres(databaseUrl, `
drop function if exists vanta_internal.reject_frozen_write() cascade;
drop function if exists vanta_internal.operator_storage_remove(text, text);
alter role authenticator reset pgrst.db_schemas;
alter role authenticator reset pgrst.db_extra_search_path;
notify pgrst, 'reload config';
create extension if not exists pg_graphql;
create table if not exists public.notes (id bigint generated always as identity primary key, body text not null);
alter table public.notes disable row level security;
grant select, insert, update, delete on public.notes to anon, authenticated, service_role;
grant usage, select on sequence public.notes_id_seq to anon, authenticated, service_role;
insert into storage.buckets (id, name, public) values ('probe', 'probe', false) on conflict (id) do nothing;
drop policy if exists probe_insert on storage.objects;
drop policy if exists probe_update on storage.objects;
drop policy if exists probe_delete on storage.objects;
drop policy if exists probe_select on storage.objects;
drop policy if exists vanta_legacy_write_freeze_delete on storage.objects;
create policy probe_insert on storage.objects for insert to anon, authenticated with check (bucket_id = 'probe');
create policy probe_update on storage.objects for update to anon, authenticated using (bucket_id = 'probe');
create policy probe_delete on storage.objects for delete to anon, authenticated using (bucket_id = 'probe');
create policy probe_select on storage.objects for select to anon, authenticated using (bucket_id = 'probe');
delete from auth.identities where user_id in (select id from auth.users where email like '%@users.vanta.invalid');
delete from auth.sessions where user_id in (select id from auth.users where email like '%@users.vanta.invalid');
delete from auth.refresh_tokens where user_id in (select id::text from auth.users where email like '%@users.vanta.invalid');
delete from auth.users where email like '%@users.vanta.invalid';
truncate public.notes;
select set_config('storage.allow_delete_query', 'true', false);
delete from storage.objects where bucket_id = 'probe';
`, psqlPath);

const signup = await request(`${apiUrl}/auth/v1/signup`, { key: anon, body: { email, password } });
if (signup.status >= 300) throw new Error(`baseline signup failed with ${signup.status}`);
const signedIn = await request(`${apiUrl}/auth/v1/token?grant_type=password`, { key: anon, body: { email, password } });
const accessToken = signedIn.body?.access_token;
const refreshToken = signedIn.body?.refresh_token;
if (!accessToken || !refreshToken) throw new Error("baseline sign-in did not return a session");
await waitForNotesSchema(true);
const inserted = await request(`${apiUrl}/rest/v1/notes`, {
  key: anon, token: accessToken, body: { body: "baseline" },
});
if (inserted.status >= 300) throw new Error(`baseline insert failed with ${inserted.status}`);
const uploaded = await request(`${apiUrl}/storage/v1/object/probe/baseline.txt`, {
  key: anon, token: accessToken, body: "baseline", contentType: "text/plain",
});
if (uploaded.status >= 300) throw new Error(`baseline upload failed with ${uploaded.status}`);
const baselineGraphql = await request(`${apiUrl}/graphql/v1`, {
  key: anon,
  token: accessToken,
  body: { query: "mutation { insertIntonotesCollection(objects: [{body: \"graphql-baseline\"}]) { affectedCount } }" },
});
if (baselineGraphql.status >= 300 || baselineGraphql.body?.errors) {
  throw new Error(`baseline graphql failed with ${baselineGraphql.status} ${JSON.stringify(baselineGraphql.body).slice(0, 240)}`);
}

writeAuth("signup-only");
supabase(["stop"]);
supabase(["start"]);
await waitForApi(apiUrl, anon);
const usersBeforeSecondSignup = count(databaseUrl, "select count(*)::int as n from auth.users");
const signupBlocked = await request(`${apiUrl}/auth/v1/signup`, {
  key: anon, body: { email: "second-probe@users.vanta.invalid", password },
});
record("signup disable rejects a new account", evaluateWriteProbe({
  beforeCount: usersBeforeSecondSignup,
  afterCount: count(databaseUrl, "select count(*)::int as n from auth.users"),
  status: signupBlocked.status,
  body: signupBlocked.body,
}));
const stillSignsIn = await request(`${apiUrl}/auth/v1/token?grant_type=password`, { key: anon, body: { email, password } });
if (stillSignsIn.status !== 200 || !stillSignsIn.body?.access_token) {
  throw new Error("signup-only configuration blocked password sign-in");
}
report.push({ name: "signup disable leaves password sign-in working", pass: true });
const liveAccess = stillSignsIn.body.access_token;
const liveRefresh = stillSignsIn.body.refresh_token;

writeAuth("frozen");
supabase(["stop"]);
supabase(["start"]);
await waitForApi(apiUrl, anon);
const usersBeforeSignIn = count(databaseUrl, "select count(*)::int as n from auth.users");
const providerBlocked = await request(`${apiUrl}/auth/v1/token?grant_type=password`, { key: anon, body: { email, password } });
record("email provider disable rejects password sign-in", evaluateWriteProbe({
  beforeCount: usersBeforeSignIn,
  afterCount: count(databaseUrl, "select count(*)::int as n from auth.users"),
  status: providerBlocked.status,
  body: providerBlocked.body,
}));

const state = await applyLocalFreeze(databaseUrl, { includeSchema: false });
const notesBefore = count(databaseUrl, "select count(*)::int as n from public.notes");
const objectsBefore = count(databaseUrl, "select count(*)::int as n from storage.objects where bucket_id = 'probe'");
const userInsert = await request(`${apiUrl}/rest/v1/notes`, { key: anon, token: liveAccess, body: { body: "frozen" } });
record("valid access token cannot insert", evaluateWriteProbe({
  beforeCount: notesBefore,
  afterCount: count(databaseUrl, "select count(*)::int as n from public.notes"),
  status: userInsert.status,
  body: userInsert.body,
  accessTokenProof: true,
}));
const userUpload = await request(`${apiUrl}/storage/v1/object/probe/frozen.txt`, {
  key: anon, token: liveAccess, body: "frozen", contentType: "text/plain",
});
record("valid access token cannot upload", evaluateWriteProbe({
  beforeCount: objectsBefore,
  afterCount: count(databaseUrl, "select count(*)::int as n from storage.objects where bucket_id = 'probe'"),
  status: userUpload.status,
  body: userUpload.body,
  accessTokenProof: true,
}));
const overwrite = await request(`${apiUrl}/storage/v1/object/probe/baseline.txt`, {
  key: anon, token: liveAccess, body: "overwrite", contentType: "text/plain", headers: { "x-upsert": "true" },
});
record("valid access token cannot overwrite", evaluateWriteProbe({
  beforeCount: objectsBefore,
  afterCount: count(databaseUrl, "select count(*)::int as n from storage.objects where bucket_id = 'probe'"),
  status: overwrite.status,
  body: overwrite.body,
  accessTokenProof: true,
}));
const removed = await request(`${apiUrl}/storage/v1/object/probe/baseline.txt`, { key: anon, token: liveAccess, method: "DELETE" });
record("valid access token cannot delete storage", evaluateWriteProbe({
  beforeCount: objectsBefore,
  afterCount: count(databaseUrl, "select count(*)::int as n from storage.objects where bucket_id = 'probe'"),
  status: removed.status,
  body: removed.body,
  accessTokenProof: true,
}));
const serviceInsert = await request(`${apiUrl}/rest/v1/notes`, { key: service, token: service, body: { body: "service" } });
record("service role cannot insert", evaluateWriteProbe({
  beforeCount: notesBefore,
  afterCount: count(databaseUrl, "select count(*)::int as n from public.notes"),
  status: serviceInsert.status,
  body: serviceInsert.body,
  accessTokenProof: true,
}));
const serviceUpload = await request(`${apiUrl}/storage/v1/object/probe/service.txt`, {
  key: service, token: service, body: "service", contentType: "text/plain",
});
record("service role cannot upload", evaluateWriteProbe({
  beforeCount: objectsBefore,
  afterCount: count(databaseUrl, "select count(*)::int as n from storage.objects where bucket_id = 'probe'"),
  status: serviceUpload.status,
  body: serviceUpload.body,
  accessTokenProof: true,
}));
const sessionsBeforeRefresh = count(databaseUrl, "select count(*)::int as n from auth.sessions");
const refresh = await request(`${apiUrl}/auth/v1/token?grant_type=refresh_token`, { key: anon, body: { refresh_token: liveRefresh } });
record("revoked refresh token cannot mint a session", evaluateWriteProbe({
  beforeCount: sessionsBeforeRefresh,
  afterCount: count(databaseUrl, "select count(*)::int as n from auth.sessions"),
  status: refresh.status,
  body: refresh.body,
}));
for (const token of [anon, liveAccess]) {
  const mutation = await request(`${apiUrl}/graphql/v1`, {
    key: anon,
    token,
    body: { query: "mutation { insertIntonotesCollection(objects: [{body: \"graphql\"}]) { affectedCount } }" },
  });
  record(token === anon ? "anonymous graphql cannot insert" : "authenticated graphql cannot insert", evaluateWriteProbe({
    beforeCount: notesBefore,
    afterCount: count(databaseUrl, "select count(*)::int as n from public.notes"),
    status: mutation.status,
    body: mutation.body,
    accessTokenProof: token !== anon,
  }));
}

runPostgres(databaseUrl, schemaFreezeSql(), psqlPath);
await waitForNotesSchema(false);
const hiddenInsert = await request(`${apiUrl}/rest/v1/notes`, { key: anon, token: liveAccess, body: { body: "hidden" } });
record("removed public schema cannot insert", evaluateWriteProbe({
  beforeCount: notesBefore,
  afterCount: count(databaseUrl, "select count(*)::int as n from public.notes"),
  status: hiddenInsert.status,
  body: hiddenInsert.body,
}));

runPostgres(databaseUrl, "insert into public.notes (body) values ('operator');", psqlPath);
if (count(databaseUrl, "select count(*)::int as n from public.notes") !== notesBefore + 1) throw new Error("operator insert did not apply");
runPostgres(databaseUrl, "delete from public.notes where body = 'operator';", psqlPath);
report.push({ name: "postgres can still write application rows", pass: true });
runPostgres(databaseUrl, "select vanta_internal.operator_storage_remove('probe', 'baseline.txt');", psqlPath);
if (count(databaseUrl, "select count(*)::int as n from storage.objects where bucket_id = 'probe'") !== objectsBefore - 1) {
  throw new Error("operator storage remove did not apply");
}
report.push({ name: "operator storage remove still works", pass: true });

applyLocalRestore(databaseUrl, state.capture);
writeAuth("open");
supabase(["stop"]);
supabase(["start"]);
await waitForApi(apiUrl, anon);
const restoredSignup = await request(`${apiUrl}/auth/v1/signup`, {
  key: anon, body: { email: "restore-probe@users.vanta.invalid", password },
});
if (restoredSignup.status >= 300 || !restoredSignup.body?.access_token) throw new Error("restore did not return signup");
const restoredInsert = await request(`${apiUrl}/rest/v1/notes`, {
  key: anon, token: restoredSignup.body.access_token, body: { body: "restored" },
});
if (restoredInsert.status >= 300) throw new Error("restore did not allow an insert");
const restoredUpload = await request(`${apiUrl}/storage/v1/object/probe/restored.txt`, {
  key: anon, token: restoredSignup.body.access_token, body: "restored", contentType: "text/plain",
});
if (restoredUpload.status >= 300) throw new Error("restore did not allow an upload");
const sessionsBeforeStaleRefresh = count(databaseUrl, "select count(*)::int as n from auth.sessions");
const staleRefresh = await request(`${apiUrl}/auth/v1/token?grant_type=refresh_token`, { key: anon, body: { refresh_token: liveRefresh } });
record("restore does not recreate the revoked refresh token", evaluateWriteProbe({
  beforeCount: sessionsBeforeStaleRefresh,
  afterCount: count(databaseUrl, "select count(*)::int as n from auth.sessions"),
  status: staleRefresh.status,
  body: staleRefresh.body,
}));
report.push({ name: "restore allows a new signup, insert, and upload", pass: true, sessionsRestored: false });
console.log(JSON.stringify({ stack: "127.0.0.1:54421", sessionsRestored: false, report }, null, 2));
