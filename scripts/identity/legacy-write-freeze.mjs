/**
 * Legacy write freeze.
 *
 * Covers PostgREST, anonymous and authenticated GraphQL, Storage mutations,
 * Auth signup, password sign-in, refresh, still-valid access tokens, service-role
 * table and Storage writes, privileged jobs, and clients baked into old deployment
 * URLs. Inspect and dry-run do not mutate. Hosted activation requires a freeze
 * approval phrase that is not the cutover phrase. The acceptance Preview is refused.
 *
 * Session deletion cannot be restored and does not invalidate an access token that
 * has already been issued. Grant revocation and the storage trigger cover that window.
 * Removing a Vercel environment variable is not a control: existing deployments keep
 * the keys they were built with.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { approvalPhrase, PREVIEW_REF, PRODUCTION_REF } from "./clean-slate-reset.mjs";

export const FROZEN_SCHEMAS = "vanta_freeze";
export const KNOWN_LEGACY_URLS = ["https://vanta-beta.vercel.app"];
export const KNOWN_SERVICE_ROLE_WRITERS = [
  "src/lib/supabase/admin.ts",
  "src/lib/supabase/server-writer.ts",
  "POST /api/internal/rep-video-pipeline",
  "POST /api/webhooks/stripe",
  "POST /api/events",
  "POST /api/invite",
  "POST /api/internal/enrollment-invite",
];
export const REQUIRED_WRITERS = [
  "postgrest_rest",
  "graphql_anon",
  "graphql_authenticated",
  "storage_insert",
  "storage_update",
  "storage_delete",
  "auth_signup",
  "auth_password_signin",
  "auth_refresh",
  "access_token_window",
  "service_role_tables",
  "service_role_storage",
  "service_role_jobs",
  "legacy_deployment_urls",
];
export const REJECTED_ASSUMPTIONS = [
  "disable_signup_blocks_password_sign_in",
  "session_revocation_invalidates_access_tokens",
  "environment_removal_changes_existing_deployments",
  "absent_cron_means_no_service_role_writer",
  "generic_http_error_proves_the_control",
];

const WRITE_PRIVILEGES = ["INSERT", "UPDATE", "DELETE", "TRUNCATE"];
const TABLE_GRANTEES = ["anon", "authenticated", "service_role"];
const ACCESS_TOKEN_MARKERS = [
  "42501",
  "permission denied",
  "legacy write freeze",
  "row-level security",
  // pg_graphql removes the Mutation type after INSERT is revoked. That is the grant
  // control, not a JWT failure and not a generic HTTP status.
  "Unknown type Mutation",
];
const JWT_REJECTION_MARKERS = ["PGRST301", "JWT expired", "invalid JWT", "Invalid API key"];
const GENERIC_STATUS_IS_NOT_PROOF = new Set([404, 408, 429, 500, 502, 503, 504]);

export function freezeApprovalPhrase(sha) {
  return `APPROVE VANTA LEGACY WRITE FREEZE ${PRODUCTION_REF} ${sha}`;
}

export function truthy(value) {
  return value === true || value === "t" || value === "true" || value === 1;
}

export function quoteIdent(value) {
  const text = String(value);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(text)) throw new Error("unsafe identifier");
  return `"${text}"`;
}

export function quoteLiteral(value) {
  const text = String(value);
  if (text.includes("\u0000")) throw new Error("unsafe literal");
  return `'${text.replace(/'/g, "''")}'`;
}

export function hostedActivationDecision({ target, ref, action, sha, head, approval }) {
  if (!["inspect", "dry-run", "freeze", "restore"].includes(action)) return { allow: false, reason: "unknown action" };
  if (target === "preview" || ref === PREVIEW_REF) return { allow: false, reason: "acceptance preview is not a freeze target" };
  if (target !== "local" && target !== "production") return { allow: false, reason: "unknown target" };
  if (target === "local") return { allow: true, mode: action === "freeze" || action === "restore" ? "activate" : "read-only" };
  if (ref && ref !== PRODUCTION_REF) return { allow: false, reason: "project ref is not the production project" };
  if (action === "inspect" || action === "dry-run") return { allow: true, mode: "read-only" };
  if (!/^[0-9a-f]{40}$/.test(sha ?? "") || sha !== head) return { allow: false, reason: "approved SHA is not checked out" };
  if (approval && approval === approvalPhrase(sha)) return { allow: false, reason: "cutover approval does not activate the write freeze" };
  if (approval !== freezeApprovalPhrase(sha)) return { allow: false, reason: "production freeze needs the freeze approval phrase and approved SHA" };
  return { allow: true, mode: "activate" };
}

export function assertDisposableTarget(databaseUrl) {
  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error("local database URL is invalid");
  }
  if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") throw new Error("local database host is not loopback");
  if ([PRODUCTION_REF, PREVIEW_REF].some((ref) => databaseUrl.includes(ref))) throw new Error("local target names a hosted project");
  return url;
}

export function authFreezeFields(config) {
  const fields = {};
  for (const [key, value] of Object.entries(config ?? {})) {
    if (key === "disable_signup" || /^external_[a-z0-9_]+_enabled$/.test(key)) {
      if (typeof value === "boolean") fields[key] = value;
    }
  }
  return fields;
}

export function authFreezePatch(current) {
  const patch = {
    disable_signup: true,
    external_email_enabled: false,
    external_phone_enabled: false,
    external_anonymous_users_enabled: false,
  };
  for (const [key, value] of Object.entries(authFreezeFields(current))) {
    if (key !== "disable_signup") patch[key] = false;
    else patch[key] = true;
  }
  return patch;
}

export function passwordSignInControlled(patch) {
  const providers = Object.entries(patch).filter(([key]) => /^external_[a-z0-9_]+_enabled$/.test(key));
  return providers.length > 0 && providers.every(([, value]) => value === false);
}

export function aclAllows(aclText, role, letter) {
  const match = String(aclText ?? "").match(new RegExp(`(?:^|[{,])${role}=([^/}]*)`));
  return Boolean(match && match[1].includes(letter));
}

const ACL_PRIVILEGE = { a: "insert", w: "update", d: "delete", D: "truncate", X: "execute" };

export function filterDefaultPrivileges(rows, actor) {
  const applicable = [];
  const unmanaged = [];
  for (const row of rows ?? []) {
    const writable = TABLE_GRANTEES.some((role) => ["a", "w", "d", "D", "X"].some((letter) => aclAllows(row.acl, role, letter)));
    if (row.role === actor) applicable.push(row);
    else if (writable) unmanaged.push(`${row.role}:${row.objtype}`);
  }
  return { applicable, unmanaged: [...new Set(unmanaged)] };
}

export function defaultPrivilegeStatements(rows, direction) {
  if (direction !== "revoke" && direction !== "grant") throw new Error("unknown default privilege direction");
  const statements = [];
  for (const row of rows ?? []) {
    const relation = row.objtype === "r" ? "tables" : row.objtype === "f" ? "routines" : null;
    if (!relation || row.schema !== "public") continue;
    for (const role of TABLE_GRANTEES) {
      for (const [letter, privilege] of Object.entries(ACL_PRIVILEGE)) {
        if (relation === "tables" && letter === "X") continue;
        if (relation === "routines" && letter !== "X") continue;
        if (!aclAllows(row.acl, role, letter)) continue;
        statements.push(
          `alter default privileges for role ${quoteIdent(row.role)} in schema public ${direction} ${privilege} on ${relation} ${direction === "grant" ? "to" : "from"} ${role};`,
        );
      }
    }
  }
  return statements;
}

export function grantStatement(grant) {
  const privilege = String(grant.privilege ?? "").toUpperCase();
  if (!WRITE_PRIVILEGES.includes(privilege) && privilege !== "EXECUTE") throw new Error("unexpected privilege");
  if (!TABLE_GRANTEES.includes(grant.grantee)) throw new Error("unexpected grantee");
  if (privilege === "EXECUTE") {
    const signature = String(grant.signature ?? "");
    if (!/^[A-Za-z0-9_."(), ]+$/.test(signature)) throw new Error("unsafe function signature");
    return `grant execute on function ${signature} to ${grant.grantee};`;
  }
  return `grant ${privilege} on table ${quoteIdent(grant.schema)}.${quoteIdent(grant.table)} to ${grant.grantee};`;
}

export function policyRestoreStatement(policy) {
  const roles = Array.isArray(policy.roles)
    ? policy.roles
    : String(policy.roles ?? "").replace(/[{}]/g, "").split(",").map((role) => role.trim()).filter(Boolean);
  const command = String(policy.cmd ?? "").toUpperCase();
  if (!["INSERT", "UPDATE", "DELETE", "ALL"].includes(command)) throw new Error("unexpected policy command");
  if (roles.length === 0 || roles.some((role) => role !== "PUBLIC" && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(role))) throw new Error("unexpected policy role");
  const permissive = String(policy.permissive).toUpperCase() === "RESTRICTIVE" || policy.permissive === false ? "restrictive" : "permissive";
  let sql = `create policy ${quoteIdent(policy.policyname)} on ${quoteIdent(policy.schemaname)}.${quoteIdent(policy.tablename)} as ${permissive} for ${command.toLowerCase()} to ${roles.join(", ")}`;
  if (policy.qual) sql += ` using (${policy.qual})`;
  if (policy.with_check) sql += ` with check (${policy.with_check})`;
  return `${sql};`;
}

export function unscheduleStatements(jobs) {
  return (jobs ?? []).map((job) => {
    if (!/^[0-9]+$/.test(String(job.jobid))) throw new Error("unsafe cron job id");
    return `select cron.unschedule(${Number(job.jobid)});`;
  });
}

export function rescheduleStatements(jobs) {
  return (jobs ?? []).map((job) => `select cron.schedule(${quoteLiteral(job.jobname)}, ${quoteLiteral(job.schedule)}, ${quoteLiteral(job.command)});`);
}

export function hookStatements(hooks, enabled) {
  return (hooks ?? []).map((hook) => {
    if (!/^[A-Za-z0-9-]+$/.test(String(hook.id))) throw new Error("unsafe hook id");
    return `update supabase_functions.hooks set enabled = ${enabled ? "true" : "false"} where id = ${quoteLiteral(hook.id)};`;
  });
}

export function planFreeze(inspection) {
  const uncontrolled = [];
  const catalogs = inspection?.catalogs ?? {};
  for (const name of ["tables", "policies", "grants"]) {
    if (catalogs[name] !== "ok") uncontrolled.push(`catalog:${name}`);
  }
  if (!["absent", "empty", "jobs"].includes(catalogs.cron)) uncontrolled.push("catalog:cron");
  if (!["absent", "empty", "enabled", "log"].includes(catalogs.hooks)) uncontrolled.push("catalog:hooks");
  if (inspection?.scope === "hosted" && inspection.edgeCatalog !== "listed") uncontrolled.push("catalog:edge");
  if (!Array.isArray(KNOWN_SERVICE_ROLE_WRITERS) || KNOWN_SERVICE_ROLE_WRITERS.length === 0) uncontrolled.push("service_role_inventory");

  const patch = authFreezePatch(inspection?.auth);
  if (patch.disable_signup !== true) uncontrolled.push("auth_signup");
  if (!passwordSignInControlled(patch)) uncontrolled.push("auth_password_signin");
  if (catalogs.cron === "jobs" && !(inspection?.cronJobs ?? []).length) uncontrolled.push("catalog:cron");
  if (catalogs.hooks === "enabled" && !(inspection?.hooks ?? []).length) uncontrolled.push("catalog:hooks");
  if (inspection?.scope === "hosted") {
    if (!KNOWN_LEGACY_URLS.every((url) => (inspection.legacyUrls ?? []).includes(url))) uncontrolled.push("legacy_deployment_urls");
    if (typeof inspection.legacyKeysEnabled !== "boolean") uncontrolled.push("legacy_api_keys");
  }

  const dataPlane = {
    id: "revoke_dml_and_storage_trigger",
    covers: ["anon", "authenticated", "service_role"],
    sessionRevocationIsNotThisControl: true,
  };
  const controls = {
    postgrest_rest: { id: "expose_only_vanta_freeze", schemas: FROZEN_SCHEMAS },
    graphql_anon: dataPlane,
    graphql_authenticated: dataPlane,
    storage_insert: { id: "drop_write_policies_and_storage_trigger", command: "INSERT" },
    storage_update: { id: "drop_write_policies_and_storage_trigger", command: "UPDATE" },
    storage_delete: { id: "drop_write_policies_and_storage_trigger", command: "DELETE" },
    auth_signup: { id: "disable_signup", alsoDisablesPasswordSignIn: false },
    auth_password_signin: { id: "disable_email_phone_anonymous_and_oauth", patch },
    auth_refresh: {
      id: "delete_sessions_and_refresh_tokens",
      reversible: false,
      doesNotInvalidateIssuedAccessTokens: true,
    },
    access_token_window: dataPlane,
    service_role_tables: { ...dataPlane, writers: KNOWN_SERVICE_ROLE_WRITERS },
    service_role_storage: { id: "storage_trigger_blocks_service_role", operator: "vanta_internal.operator_storage_remove" },
    service_role_jobs: {
      id: "catalog_query_plus_data_plane",
      cron: catalogs.cron,
      hooks: catalogs.hooks,
      edgeCatalog: inspection?.edgeCatalog ?? "not_applicable",
      vercelJsonIsNotEvidence: true,
      statements: [...unscheduleStatements(inspection?.cronJobs), ...hookStatements(inspection?.hooks, false)],
    },
    legacy_deployment_urls: {
      id: "data_plane_and_legacy_key_disable",
      urls: inspection?.scope === "hosted" ? KNOWN_LEGACY_URLS : [],
      environmentRemovalChangesExistingDeployments: false,
      legacyKeysEnabled: inspection?.legacyKeysEnabled ?? null,
    },
  };
  if (inspection?.scope === "hosted" && inspection.legacyKeysEnabled !== true && inspection.legacyKeysEnabled !== false) {
    uncontrolled.push("legacy_deployment_urls");
  }
  for (const writer of REQUIRED_WRITERS) {
    if (!controls[writer] || controls[writer].id === "none" || controls[writer].id === "assumed_absent") uncontrolled.push(writer);
  }
  const unique = [...new Set(uncontrolled)];
  return {
    ok: unique.length === 0,
    uncontrolled: unique,
    controls,
    rejectedAssumptions: REJECTED_ASSUMPTIONS,
    irreversible: ["auth.sessions and auth.refresh_tokens are deleted and cannot be restored"],
    operator: ["postgres and supabase_admin SQL", "vanta_internal.operator_storage_remove(text, text)", "management API"],
  };
}

export function assertProductionFreezeReady(snapshot) {
  const schemas = String(snapshot.dbSchema ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  if (schemas.includes("public") || schemas.includes("graphql_public") || !schemas.includes(FROZEN_SCHEMAS)) {
    throw new Error("Data API freeze is not active");
  }
  const auth = authFreezeFields(snapshot.auth);
  if (auth.disable_signup !== true) throw new Error("signup freeze is not active");
  if (!passwordSignInControlled(authFreezePatch(auth))) throw new Error("password sign-in freeze is not active");
  if (snapshot.legacyKeysEnabled !== false) throw new Error("legacy API keys remain enabled");
  if (snapshot.freezeTriggerInstalled !== true) throw new Error("write trigger is not installed");
  if (snapshot.serviceRoleInsertsRemain !== false) throw new Error("service role insert grants remain");
  if (snapshot.storageWritePoliciesRemain !== false) throw new Error("storage write policies remain");
  if (snapshot.storageDeleteReachesTrigger !== true) throw new Error("storage delete does not reach the freeze trigger");
  if (snapshot.privilegedJobsRemain !== false) throw new Error("privileged jobs remain");
}

export function buildHostedFreezeRequests(snapshot) {
  const patch = authFreezePatch(snapshot.auth);
  if (!passwordSignInControlled(patch)) throw new Error("password sign-in freeze is incomplete");
  return [
    { method: "PATCH", path: `/v1/projects/${PRODUCTION_REF}/postgrest`, body: { db_schema: FROZEN_SCHEMAS, db_extra_search_path: "extensions" } },
    { method: "PATCH", path: `/v1/projects/${PRODUCTION_REF}/config/auth`, body: patch },
    { method: "PUT", path: `/v1/projects/${PRODUCTION_REF}/api-keys/legacy`, query: { enabled: "false" } },
  ];
}

export function buildHostedRestoreRequests(capture) {
  const auth = authFreezeFields(capture?.auth);
  if (!capture?.dbSchema || typeof capture.dbSchema !== "string") throw new Error("captured PostgREST schema is missing");
  if (typeof capture.legacyKeysEnabled !== "boolean") throw new Error("captured legacy key state is missing");
  if (!("external_email_enabled" in auth)) throw new Error("captured auth providers are missing");
  return [
    { method: "PATCH", path: `/v1/projects/${PRODUCTION_REF}/postgrest`, body: { db_schema: capture.dbSchema, db_extra_search_path: capture.dbExtraSearchPath ?? "extensions" } },
    { method: "PATCH", path: `/v1/projects/${PRODUCTION_REF}/config/auth`, body: auth },
    { method: "PUT", path: `/v1/projects/${PRODUCTION_REF}/api-keys/legacy`, query: { enabled: capture.legacyKeysEnabled ? "true" : "false" } },
  ];
}

export function recognizedMarker(serialized) {
  const text = String(serialized ?? "");
  const markers = [
    ...ACCESS_TOKEN_MARKERS,
    "PGRST106",
    "PGRST205",
    "signup_disabled",
    "email_provider_disabled",
    "phone_provider_disabled",
    "anonymous_provider_disabled",
    "provider_disabled",
    "refresh_token_not_found",
    "invalid_grant",
    "session_not_found",
  ];
  return markers.find((marker) => text.includes(marker)) ?? null;
}

export function evaluateWriteProbe({ beforeCount, afterCount, status, body, accessTokenProof }) {
  const before = Number(beforeCount);
  const after = Number(afterCount);
  if (!Number.isInteger(before) || !Number.isInteger(after)) return { pass: false, reason: "counts missing" };
  if (before !== after) return { pass: false, reason: "count changed" };
  const serialized = typeof body === "string" ? body : JSON.stringify(body ?? {});
  if (accessTokenProof && JWT_REJECTION_MARKERS.some((marker) => serialized.includes(marker))) {
    return { pass: false, reason: "token rejection is not the write control" };
  }
  const errors = body && typeof body === "object" ? body.errors : undefined;
  const accepted = status >= 200 && status < 300 && !errors && !(body && typeof body === "object" && (body.error || body.error_code || body.code));
  if (accepted) return { pass: false, reason: "response was accepted" };
  if (GENERIC_STATUS_IS_NOT_PROOF.has(status) && !recognizedMarker(serialized)) return { pass: false, reason: "generic failure is not proof" };
  const marker = accessTokenProof
    ? ACCESS_TOKEN_MARKERS.find((item) => serialized.includes(item)) ?? null
    : recognizedMarker(serialized);
  if (!marker) return { pass: false, reason: "generic failure is not proof" };
  return { pass: true, marker };
}

export function replaceInSection(toml, section, key, value) {
  const escaped = section.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(String.raw`(^\[${escaped}\]\r?\n(?:(?!^\[).*(?:\r?\n|$))*?)(${key}\s*=\s*)(true|false)`, "m");
  if (!pattern.test(toml)) throw new Error(`missing [${section}] ${key}`);
  return toml.replace(pattern, `$1$2${value === true ? "true" : "false"}`);
}

export function localAuthConfig(toml, mode) {
  if (!["open", "signup-only", "frozen"].includes(mode)) throw new Error("unknown local auth mode");
  let next = replaceInSection(toml, "auth", "enable_signup", mode === "open");
  next = replaceInSection(next, "auth.email", "enabled", mode !== "frozen");
  next = replaceInSection(next, "auth.sms", "enabled", false);
  next = replaceInSection(next, "auth", "enable_anonymous_sign_ins", false);
  return next;
}

export const DATABASE_FREEZE_SQL = `
create schema if not exists vanta_internal;
create schema if not exists vanta_freeze;
revoke all on schema vanta_internal from public, anon, authenticated, service_role;
revoke all on schema vanta_freeze from public, anon, authenticated, service_role;
grant usage on schema vanta_freeze to authenticator, anon, authenticated, service_role;
create or replace function vanta_internal.reject_frozen_write()
returns trigger
language plpgsql
as $fn$
begin
  if current_user in ('postgres', 'supabase_admin') then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  raise exception 'legacy write freeze' using errcode = '42501';
end;
$fn$;
revoke all on function vanta_internal.reject_frozen_write() from public, anon, authenticated, service_role;
create or replace function vanta_internal.operator_storage_remove(bucket text, object_name text)
returns void
language plpgsql
security definer
set search_path = vanta_internal, storage, pg_temp
as $fn$
begin
  if current_user not in ('postgres', 'supabase_admin') then
    raise exception 'operator only' using errcode = '42501';
  end if;
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = bucket and name = object_name;
end;
$fn$;
revoke all on function vanta_internal.operator_storage_remove(text, text) from public, anon, authenticated, service_role;
revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated, service_role;
revoke update on all sequences in schema public from anon, authenticated, service_role;
do $freeze$
declare
  rec record;
  signature text;
begin
  for rec in
    select n.nspname, c.relname, c.relkind
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
  loop
    execute format('drop trigger if exists vanta_legacy_write_freeze on %I.%I', rec.nspname, rec.relname);
    execute format('create trigger vanta_legacy_write_freeze before insert or update or delete on %I.%I for each row execute function vanta_internal.reject_frozen_write()', rec.nspname, rec.relname);
  end loop;
  if to_regclass('storage.objects') is null then
    raise exception 'storage.objects is missing';
  end if;
  execute 'drop trigger if exists vanta_legacy_write_freeze on storage.objects';
  execute 'create trigger vanta_legacy_write_freeze before insert or update or delete on storage.objects for each row execute function vanta_internal.reject_frozen_write()';
  for rec in
    select n.nspname, c.relname, p.polname
    from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'storage' and c.relname in ('objects', 'buckets') and p.polcmd in ('a', 'w', 'd', '*')
  loop
    execute format('drop policy %I on %I.%I', rec.polname, rec.nspname, rec.relname);
  end loop;
  -- A delete with no policy never reaches the trigger: Storage reports a generic
  -- "Access denied" and that response is not proof. This policy makes the DELETE
  -- visible to the trigger, which rejects every role except the operator roles.
  execute 'drop policy if exists vanta_legacy_write_freeze_delete on storage.objects';
  execute 'create policy vanta_legacy_write_freeze_delete on storage.objects for delete to public using (true)';
  for rec in
    select p.oid::regprocedure::text as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
  loop
    signature := rec.signature;
    execute format('revoke all on function %s from public, anon, authenticated, service_role', signature);
  end loop;
  if to_regclass('auth.sessions') is not null then
    delete from auth.refresh_tokens;
    delete from auth.sessions;
  end if;
end
$freeze$;
`;

export function schemaFreezeSql() {
  return [
    `alter role authenticator set pgrst.db_schemas = ${quoteLiteral(FROZEN_SCHEMAS)};`,
    "alter role authenticator set pgrst.db_extra_search_path = 'extensions';",
    "notify pgrst, 'reload config';",
  ].join("\n");
}

export function schemaRestoreSql(rolconfig) {
  const entries = new Map();
  for (const item of rolconfig ?? []) {
    const index = String(item).indexOf("=");
    if (index > 0) entries.set(String(item).slice(0, index), String(item).slice(index + 1));
  }
  const line = (key) => entries.has(key)
    ? `alter role authenticator set ${key} = ${quoteLiteral(entries.get(key))};`
    : `alter role authenticator reset ${key};`;
  return [line("pgrst.db_schemas"), line("pgrst.db_extra_search_path"), "notify pgrst, 'reload config';"].join("\n");
}

export function restoreDatabaseSql(capture) {
  const statements = [`
drop policy if exists vanta_legacy_write_freeze_delete on storage.objects;
do $restore$
declare rec record;
begin
  for rec in
    select n.nspname, c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_trigger t on t.tgrelid = c.oid and t.tgname = 'vanta_legacy_write_freeze' and not t.tgisinternal
  loop
    execute format('drop trigger if exists vanta_legacy_write_freeze on %I.%I', rec.nspname, rec.relname);
  end loop;
end
$restore$;
`];
  for (const grant of capture?.grants ?? []) statements.push(grantStatement(grant));
  for (const signature of capture?.routines ?? []) statements.push(grantStatement(signature));
  for (const policy of capture?.policies ?? []) statements.push(policyRestoreStatement(policy));
  statements.push(...defaultPrivilegeStatements(capture?.defaultPrivileges, "grant"));
  statements.push(...rescheduleStatements(capture?.cronJobs));
  statements.push(...hookStatements(capture?.hooks, true));
  statements.push("drop function if exists vanta_internal.operator_storage_remove(text, text);");
  statements.push("drop function if exists vanta_internal.reject_frozen_write();");
  return statements.join("\n");
}

export const FREEZE_STATUS_SQL = `select
  exists(select 1 from pg_trigger where tgname = 'vanta_legacy_write_freeze' and not tgisinternal) as freeze_trigger,
  exists(
    select 1 from information_schema.role_table_grants
    where grantee = 'service_role' and privilege_type = 'INSERT' and table_schema = 'public'
  ) as service_role_inserts,
  exists(
    select 1 from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'storage' and c.relname in ('objects', 'buckets') and p.polcmd in ('a', 'w', 'd', '*')
      and p.polname <> 'vanta_legacy_write_freeze_delete'
  ) as storage_write_policies,
  exists(
    select 1 from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'storage' and c.relname = 'objects' and p.polname = 'vanta_legacy_write_freeze_delete' and p.polcmd = 'd'
  ) as storage_delete_policy`;

export function inspectionFromCapture(capture, { scope, edgeCatalog = "disabled_in_disposable_config", legacyUrls = [], legacyKeysEnabled = null, auth = {} } = {}) {
  return {
    scope,
    auth,
    catalogs: {
      tables: "ok",
      policies: "ok",
      grants: "ok",
      cron: capture.cronState,
      hooks: capture.hookState,
    },
    cronJobs: capture.cronJobs ?? [],
    hooks: capture.hooks ?? [],
    edgeCatalog,
    legacyUrls,
    legacyKeysEnabled,
  };
}

export function freezeApplicationSql(capture, { includeSchema = true } = {}) {
  return [
    ...defaultPrivilegeStatements(capture.defaultPrivileges, "revoke"),
    ...unscheduleStatements(capture.cronJobs),
    ...hookStatements(capture.hooks?.filter((hook) => truthy(hook.enabled)), false),
    DATABASE_FREEZE_SQL,
    includeSchema ? schemaFreezeSql() : "",
  ].join("\n");
}

export function restoreApplicationSql(capture) {
  return `${restoreDatabaseSql(capture)}\n${schemaRestoreSql(capture.rolconfig)}`;
}

const GRANT_SQL = `select table_schema as schema, table_name as "table", grantee, privilege_type as privilege
  from information_schema.role_table_grants
  where table_schema = 'public' and grantee in ('anon', 'authenticated', 'service_role')
    and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')`;
const POLICY_SQL = `select schemaname, tablename, policyname, permissive, cmd, qual, with_check, to_json(roles) as roles
  from pg_policies
  where schemaname = 'storage' and tablename in ('objects', 'buckets') and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')`;
const ROUTINE_SQL = `select p.oid::regprocedure::text as signature, r.rolname as grantee, 'EXECUTE' as privilege
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a on true
  join pg_roles r on r.oid = a.grantee
  where n.nspname = 'public' and a.privilege_type = 'EXECUTE' and r.rolname in ('anon', 'authenticated', 'service_role')`;
const DEFAULT_ACL_SQL = `select pg_get_userbyid(d.defaclrole) as role, n.nspname as schema, d.defaclobjtype as objtype, d.defaclacl::text as acl
  from pg_default_acl d
  left join pg_namespace n on n.oid = d.defaclnamespace
  where n.nspname = 'public'`;
const ROLCONFIG_SQL = `select rolconfig from pg_roles where rolname = 'authenticator'`;

export async function readLocalCapture(query) {
  const cronPresent = await query(`select to_regnamespace('cron') is not null as present`);
  const cronJobs = truthy(cronPresent[0]?.present) ? await query(`select jobid::text as jobid, jobname, schedule, command from cron.job`) : [];
  const hookPresent = await query(`select to_regclass('supabase_functions.hooks') is not null as present`);
  let hookState = "absent";
  let hooks = [];
  if (truthy(hookPresent[0]?.present)) {
    const columns = await query(`select column_name from information_schema.columns where table_schema = 'supabase_functions' and table_name = 'hooks'`);
    const names = columns.map((column) => column.column_name);
    if (names.includes("hook_name") && names.includes("request_id") && !names.includes("enabled")) hookState = "log";
    else if (!names.includes("id") || !names.includes("enabled")) hookState = "error";
    else {
      hooks = await query(`select id::text as id, enabled from supabase_functions.hooks`);
      hookState = hooks.some((hook) => truthy(hook.enabled)) ? "enabled" : "empty";
    }
  }
  const sessions = await query(`select (select count(*) from auth.sessions) as sessions`);
  const rolconfig = (await query(ROLCONFIG_SQL))[0]?.rolconfig ?? [];
  return {
    grants: await query(GRANT_SQL),
    policies: await query(POLICY_SQL),
    routines: await query(ROUTINE_SQL),
    defaultPrivileges: await query(DEFAULT_ACL_SQL),
    cronJobs,
    cronState: !truthy(cronPresent[0]?.present) ? "absent" : cronJobs.length ? "jobs" : "empty",
    hooks,
    hookState,
    rolconfig: Array.isArray(rolconfig) ? rolconfig : [],
    sessionsBefore: Number(sessions[0]?.sessions ?? 0),
    sessionsRestored: false,
  };
}

export function queryPostgres(databaseUrl, sql, psqlPath = process.env.PSQL_PATH || "psql") {
  assertDisposableTarget(databaseUrl);
  const output = execFileSync(psqlPath, [databaseUrl, "-v", "ON_ERROR_STOP=1", "-At"], {
    input: `select coalesce(json_agg(t), '[]'::json) from (${sql}) t;`,
    encoding: "utf8",
  });
  return JSON.parse(output.trim() || "[]");
}

export function runPostgres(databaseUrl, sql, psqlPath = process.env.PSQL_PATH || "psql") {
  assertDisposableTarget(databaseUrl);
  execFileSync(psqlPath, [databaseUrl, "-v", "ON_ERROR_STOP=1", "-q"], {
    input: sql,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  });
}

export async function applyLocalFreeze(databaseUrl, options = {}) {
  const capture = await readLocalCapture((sql) => queryPostgres(databaseUrl, sql));
  const actor = queryPostgres(databaseUrl, "select current_user as role")[0]?.role;
  const privileges = filterDefaultPrivileges(capture.defaultPrivileges, actor);
  capture.defaultPrivileges = privileges.applicable;
  capture.unmanagedDefaultPrivileges = privileges.unmanaged;
  const plan = planFreeze(inspectionFromCapture(capture, {
    scope: "local",
    auth: { disable_signup: false, external_email_enabled: true, external_phone_enabled: false, external_anonymous_users_enabled: false },
  }));
  if (!plan.ok) throw new Error(`freeze plan is incomplete: ${plan.uncontrolled.join(",")}`);
  plan.residuals = privileges.unmanaged;
  runPostgres(databaseUrl, freezeApplicationSql(capture, options));
  return { capture, plan };
}

export function applyLocalRestore(databaseUrl, capture) {
  assertDisposableTarget(databaseUrl);
  runPostgres(databaseUrl, restoreApplicationSql(capture));
  return { sessionsRestored: false };
}

export async function applyHostedFreeze({ ref, approval, sha, head, snapshot, fetchImpl, executeSql }) {
  const decision = hostedActivationDecision({ target: "production", ref, action: "freeze", sha, head, approval });
  if (!decision.allow || decision.mode !== "activate") throw new Error(decision.reason);
  if (ref !== PRODUCTION_REF) throw new Error("project ref is not the production project");
  const plan = planFreeze(snapshot);
  if (!plan.ok) throw new Error(`freeze plan is incomplete: ${plan.uncontrolled.join(",")}`);
  for (const request of buildHostedFreezeRequests(snapshot)) {
    if (!request.path.includes(`/${PRODUCTION_REF}/`)) throw new Error("project ref is not the production project");
    const url = new URL(`https://api.supabase.com${request.path}`);
    for (const [key, value] of Object.entries(request.query ?? {})) url.searchParams.set(key, value);
    const response = await fetchImpl(url, {
      method: request.method,
      headers: { "Content-Type": "application/json" },
      body: request.body ? JSON.stringify(request.body) : undefined,
    });
    if (!response.ok) throw new Error(`management ${request.method} returned ${response.status}`);
  }
  await executeSql(freezeApplicationSql(snapshot.capture ?? { defaultPrivileges: [], cronJobs: [], hooks: [] }));
  return { ok: true, irreversible: plan.irreversible };
}

export async function applyHostedRestore({ ref, approval, sha, head, capture, fetchImpl, executeSql }) {
  const decision = hostedActivationDecision({ target: "production", ref, action: "restore", sha, head, approval });
  if (!decision.allow || decision.mode !== "activate") throw new Error(decision.reason);
  if (ref !== PRODUCTION_REF) throw new Error("project ref is not the production project");
  for (const request of buildHostedRestoreRequests(capture)) {
    if (!request.path.includes(`/${PRODUCTION_REF}/`)) throw new Error("project ref is not the production project");
    const url = new URL(`https://api.supabase.com${request.path}`);
    for (const [key, value] of Object.entries(request.query ?? {})) url.searchParams.set(key, value);
    const response = await fetchImpl(url, {
      method: request.method,
      headers: { "Content-Type": "application/json" },
      body: request.body ? JSON.stringify(request.body) : undefined,
    });
    if (!response.ok) throw new Error(`management ${request.method} returned ${response.status}`);
  }
  await executeSql(restoreApplicationSql(capture));
  return { ok: true, sessionsRestored: false };
}

export function stop(message) {
  console.log(`STOP ${message}`);
  process.exit(2);
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index].startsWith("--")) args[argv[index].slice(2)] = argv[index + 1];
  }
  return args;
}

async function activateProduction(args, head) {
  const token = process.env.SUPABASE_ACCESS_TOKEN ?? "";
  if (!token.startsWith("sbp_")) stop("SUPABASE_ACCESS_TOKEN is required");
  if (!args.state) stop("state file is required");
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const get = async (path) => {
    const response = await fetch(`https://api.supabase.com${path}`, { headers });
    if (!response.ok) throw new Error(`management GET ${path} returned ${response.status}`);
    return response.json();
  };
  const query = async (sql) => {
    const response = await fetch(`https://api.supabase.com/v1/projects/${PRODUCTION_REF}/database/query`, {
      method: "POST",
      headers,
      body: JSON.stringify({ query: sql }),
    });
    if (!response.ok) throw new Error(`management query returned ${response.status}`);
    return response.json();
  };
  const [postgrest, auth, legacy, functions] = await Promise.all([
    get(`/v1/projects/${PRODUCTION_REF}/postgrest`),
    get(`/v1/projects/${PRODUCTION_REF}/config/auth`),
    get(`/v1/projects/${PRODUCTION_REF}/api-keys/legacy`),
    get(`/v1/projects/${PRODUCTION_REF}/functions`),
  ]);
  const capture = await readLocalCapture(query);
  const actor = (await query("select current_user as role"))[0]?.role;
  const privileges = filterDefaultPrivileges(capture.defaultPrivileges, actor);
  capture.defaultPrivileges = privileges.applicable;
  capture.unmanagedDefaultPrivileges = privileges.unmanaged;
  capture.auth = authFreezeFields(auth);
  capture.dbSchema = postgrest.db_schema;
  capture.dbExtraSearchPath = postgrest.db_extra_search_path;
  capture.legacyKeysEnabled = legacy.enabled === true;
  const snapshot = inspectionFromCapture(capture, {
    scope: "hosted",
    edgeCatalog: Array.isArray(functions) ? "listed" : "error",
    legacyUrls: KNOWN_LEGACY_URLS,
    legacyKeysEnabled: capture.legacyKeysEnabled,
    auth: capture.auth,
  });
  snapshot.capture = capture;
  const fetchImpl = (url, init) => fetch(url, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
  if (args.action === "freeze") {
    await applyHostedFreeze({
      ref: PRODUCTION_REF,
      approval: process.env.VANTA_FREEZE_APPROVAL,
      sha: args.sha,
      head,
      snapshot,
      fetchImpl,
      executeSql: (sql) => query(sql),
    });
    writeFileSync(args.state, JSON.stringify(capture));
    console.log(JSON.stringify({ action: "freeze", ok: true, sessionsRestored: false }));
    return;
  }
  const prior = JSON.parse(readFileSync(args.state, "utf8"));
  const restored = await applyHostedRestore({
    ref: PRODUCTION_REF,
    approval: process.env.VANTA_FREEZE_APPROVAL,
    sha: args.sha,
    head,
    capture: prior,
    fetchImpl,
    executeSql: (sql) => query(sql),
  });
  console.log(JSON.stringify({ action: "restore", ok: restored.ok, sessionsRestored: false }));
}

async function runCli() {
  const args = parseArgs(process.argv.slice(2));
  const target = args.target ?? "";
  const action = args.action ?? "";
  let head = "";
  if (target === "production" && (action === "freeze" || action === "restore")) {
    head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  }
  const decision = hostedActivationDecision({
    target,
    ref: target === "production" ? PRODUCTION_REF : target === "preview" ? PREVIEW_REF : undefined,
    action,
    sha: args.sha,
    head,
    approval: process.env.VANTA_FREEZE_APPROVAL,
  });
  if (!decision.allow) stop(decision.reason);
  if (target === "local") {
    if (!args["db-url"]) stop("local database URL is required");
    try {
      assertDisposableTarget(args["db-url"]);
    } catch (error) {
      stop(error.message);
    }
  }
  if (target === "production" && decision.mode === "activate") {
    await activateProduction(args, head);
    return;
  }
  if (target === "local" && (action === "freeze" || action === "restore")) {
    if (!args.state) stop("state file is required");
    if (action === "freeze") {
      const result = await applyLocalFreeze(args["db-url"]);
      writeFileSync(args.state, JSON.stringify(result.capture));
      console.log(JSON.stringify({ action, ok: true, sessionsRestored: false, irreversible: result.plan.irreversible }));
      return;
    }
    const capture = JSON.parse(readFileSync(args.state, "utf8"));
    applyLocalRestore(args["db-url"], capture);
    console.log(JSON.stringify({ action, ok: true, sessionsRestored: false }));
    return;
  }
  console.log(JSON.stringify({ target, action, mode: decision.mode, activation: "not performed" }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli().catch((error) => stop(error.message));
}
