import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { approvalPhrase, PREVIEW_REF, PRODUCTION_REF } from "./clean-slate-reset.mjs";
import {
  DATABASE_FREEZE_SQL,
  KNOWN_SERVICE_ROLE_WRITERS,
  aclAllows,
  applyHostedFreeze,
  applyHostedRestore,
  buildHostedRestoreRequests,
  assertDisposableTarget,
  assertProductionFreezeReady,
  authFreezePatch,
  buildHostedFreezeRequests,
  defaultPrivilegeStatements,
  evaluateWriteProbe,
  filterDefaultPrivileges,
  freezeApprovalPhrase,
  hostedActivationDecision,
  localAuthConfig,
  passwordSignInControlled,
  planFreeze,
  policyRestoreStatement,
  replaceInSection,
  restoreApplicationSql,
  schemaRestoreSql,
} from "./legacy-write-freeze.mjs";

const SHA = "7feef642c82f59c603222a7caf10ece746beac6b";
const OPEN_AUTH = {
  disable_signup: false,
  external_email_enabled: true,
  external_phone_enabled: false,
  external_anonymous_users_enabled: false,
  external_google_enabled: false,
  smtp_pass: "do-not-copy",
};

function readyInspection(overrides = {}) {
  return {
    scope: "hosted",
    auth: OPEN_AUTH,
    catalogs: { tables: "ok", policies: "ok", grants: "ok", cron: "empty", hooks: "absent" },
    cronJobs: [],
    hooks: [],
    edgeCatalog: "listed",
    legacyUrls: ["https://vanta-beta.vercel.app"],
    legacyKeysEnabled: true,
    ...overrides,
  };
}

test("signup disable is not treated as a password sign-in control", () => {
  assert.equal(passwordSignInControlled({ disable_signup: true }), false);
  assert.equal(passwordSignInControlled({ disable_signup: true, external_email_enabled: true }), false);
  const patch = authFreezePatch(OPEN_AUTH);
  assert.equal(patch.disable_signup, true);
  assert.equal(patch.external_email_enabled, false);
  assert.equal(patch.smtp_pass, undefined);
  assert.equal(passwordSignInControlled(patch), true);
});

test("the freeze phrase is not the cutover phrase", () => {
  assert.notEqual(freezeApprovalPhrase(SHA), approvalPhrase(SHA));
  assert.equal(hostedActivationDecision({
    target: "production", ref: PRODUCTION_REF, action: "freeze", sha: SHA, head: SHA, approval: approvalPhrase(SHA),
  }).allow, false);
  assert.equal(hostedActivationDecision({
    target: "production", ref: PRODUCTION_REF, action: "freeze", sha: SHA, head: SHA, approval: freezeApprovalPhrase(SHA),
  }).allow, true);
});

test("preview and a mismatched project cannot be frozen", () => {
  assert.equal(hostedActivationDecision({ target: "preview", ref: PREVIEW_REF, action: "freeze" }).reason, "acceptance preview is not a freeze target");
  assert.equal(hostedActivationDecision({ target: "production", ref: "not-the-project", action: "dry-run" }).allow, false);
  assert.throws(() => assertDisposableTarget("postgres://postgres:postgres@127.0.0.1/postgres?options=" + PRODUCTION_REF), /hosted project/);
  assert.throws(() => assertDisposableTarget("postgres://postgres:postgres@example.com/postgres"), /loopback/);
});

test("a complete plan names every writer and rejects the forbidden assumptions", () => {
  const plan = planFreeze(readyInspection());
  assert.equal(plan.ok, true, plan.uncontrolled.join(","));
  assert.equal(plan.controls.auth_signup.alsoDisablesPasswordSignIn, false);
  assert.equal(plan.controls.auth_password_signin.id, "disable_email_phone_anonymous_and_oauth");
  assert.equal(plan.controls.auth_refresh.doesNotInvalidateIssuedAccessTokens, true);
  assert.equal(plan.controls.auth_refresh.reversible, false);
  assert.equal(plan.controls.access_token_window.id, "revoke_dml_and_storage_trigger");
  assert.equal(plan.controls.legacy_deployment_urls.environmentRemovalChangesExistingDeployments, false);
  assert.equal(plan.controls.service_role_jobs.vercelJsonIsNotEvidence, true);
  assert.ok(KNOWN_SERVICE_ROLE_WRITERS.includes("POST /api/internal/rep-video-pipeline"));
  assert.ok(plan.rejectedAssumptions.includes("absent_cron_means_no_service_role_writer"));
  assert.ok(plan.rejectedAssumptions.includes("generic_http_error_proves_the_control"));
});

test("skipped catalogs and a cron list that was not actually read fail closed", () => {
  const skipped = planFreeze(readyInspection({ catalogs: { tables: "ok", policies: "ok", grants: "ok", cron: "skipped", hooks: "absent" } }));
  assert.equal(skipped.ok, false);
  assert.ok(skipped.uncontrolled.includes("catalog:cron"));
  const unreadJobs = planFreeze(readyInspection({ catalogs: { tables: "ok", policies: "ok", grants: "ok", cron: "jobs", hooks: "absent" }, cronJobs: [] }));
  assert.equal(unreadJobs.ok, false);
  const unknownHooks = planFreeze(readyInspection({ catalogs: { tables: "ok", policies: "ok", grants: "ok", cron: "empty", hooks: "error" } }));
  assert.equal(unknownHooks.ok, false);
  const hookLog = planFreeze(readyInspection({ catalogs: { tables: "ok", policies: "ok", grants: "ok", cron: "empty", hooks: "log" } }));
  assert.equal(hookLog.ok, true);
});

test("hosted requests disable providers and legacy keys without copying secrets or calling Vercel", () => {
  const requests = buildHostedFreezeRequests({ auth: OPEN_AUTH });
  assert.ok(requests.every((request) => request.path.includes(PRODUCTION_REF)));
  assert.equal(requests.some((request) => JSON.stringify(request).includes("vercel")), false);
  const auth = requests.find((request) => request.path.endsWith("/config/auth"));
  assert.equal(auth.body.external_email_enabled, false);
  assert.equal(auth.body.smtp_pass, undefined);
  const legacy = requests.find((request) => request.path.endsWith("/api-keys/legacy"));
  assert.equal(legacy.query.enabled, "false");
  const restore = buildHostedRestoreRequests({
    dbSchema: "public,graphql_public",
    dbExtraSearchPath: "extensions,public",
    legacyKeysEnabled: true,
    auth: OPEN_AUTH,
  });
  assert.equal(restore.find((request) => request.path.endsWith("/postgrest")).body.db_schema, "public,graphql_public");
  assert.equal(restore.find((request) => request.path.endsWith("/config/auth")).body.external_email_enabled, true);
  assert.equal(restore.find((request) => request.path.endsWith("/config/auth")).body.smtp_pass, undefined);
  assert.equal(restore.find((request) => request.path.endsWith("/api-keys/legacy")).query.enabled, "true");
});

test("database freeze deletes sessions and does not delete users; restore does not recreate sessions", () => {
  assert.match(DATABASE_FREEZE_SQL, /delete from auth\.sessions/);
  assert.doesNotMatch(DATABASE_FREEZE_SQL, /delete from auth\.users/);
  assert.match(DATABASE_FREEZE_SQL, /legacy write freeze/);
  assert.match(DATABASE_FREEZE_SQL, /operator_storage_remove/);
  assert.match(DATABASE_FREEZE_SQL, /vanta_legacy_write_freeze_delete/);
  const restored = restoreApplicationSql({
    grants: [{ schema: "public", table: "legacy_probe", grantee: "authenticated", privilege: "INSERT" }],
    policies: [],
    routines: [],
    defaultPrivileges: [],
    cronJobs: [],
    hooks: [],
    rolconfig: [],
  });
  assert.match(restored, /grant INSERT on table "public"\."legacy_probe" to authenticated/);
  assert.doesNotMatch(restored, /delete from auth\.sessions/);
  assert.match(restored, /drop policy if exists vanta_legacy_write_freeze_delete on storage\.objects/);
  assert.match(schemaRestoreSql(["pgrst.db_schemas=public,graphql_public"]), /pgrst\.db_schemas = 'public,graphql_public'/);
});

test("default privileges are restored only for privileges that were present", () => {
  const rows = [{ role: "postgres", schema: "public", objtype: "r", acl: "{postgres=arwdDxtm/postgres,anon=arwd/postgres}" }];
  assert.equal(aclAllows(rows[0].acl, "anon", "a"), true);
  assert.equal(aclAllows(rows[0].acl, "service_role", "a"), false);
  const filtered = filterDefaultPrivileges([
    ...rows,
    { role: "supabase_admin", schema: "public", objtype: "r", acl: "{anon=a/supabase_admin}" },
  ], "postgres");
  assert.deepEqual(filtered.unmanaged, ["supabase_admin:r"]);
  const revoke = defaultPrivilegeStatements(filtered.applicable, "revoke").join("\n");
  assert.match(revoke, /revoke insert on tables from anon/);
  assert.doesNotMatch(revoke, /service_role/);
});

test("a still-valid access token needs a permission denial, and a generic error is not proof", () => {
  assert.equal(evaluateWriteProbe({ beforeCount: 1, afterCount: 1, status: 500, body: { message: "gateway timeout" } }).pass, false);
  assert.equal(evaluateWriteProbe({ beforeCount: 1, afterCount: 2, status: 403, body: { code: "42501" } }).reason, "count changed");
  assert.equal(evaluateWriteProbe({ beforeCount: 1, afterCount: 1, status: 401, body: { message: "invalid JWT" }, accessTokenProof: true }).reason, "token rejection is not the write control");
  const proved = evaluateWriteProbe({ beforeCount: 1, afterCount: 1, status: 403, body: { code: "42501", message: "legacy write freeze" }, accessTokenProof: true });
  assert.equal(proved.pass, true);
  const storageGeneric = evaluateWriteProbe({
    beforeCount: 1,
    afterCount: 1,
    status: 400,
    body: { statusCode: "403", error: "Unauthorized", message: "Access denied", code: "AccessDenied" },
    accessTokenProof: true,
  });
  assert.equal(storageGeneric.pass, false);
  const graphqlGrant = evaluateWriteProbe({
    beforeCount: 1,
    afterCount: 1,
    status: 200,
    body: { errors: [{ message: "Unknown type Mutation" }] },
    accessTokenProof: true,
  });
  assert.equal(graphqlGrant.pass, true);
  assert.equal(graphqlGrant.marker, "Unknown type Mutation");
  const graphql = evaluateWriteProbe({ beforeCount: 1, afterCount: 1, status: 200, body: { errors: [{ message: "permission denied for table legacy_probe" }] } });
  assert.equal(graphql.pass, true);
});

test("production readiness fails closed until every control is visible", () => {
  assert.throws(() => assertProductionFreezeReady({
    dbSchema: "public,graphql_public",
    auth: authFreezePatch(OPEN_AUTH),
    legacyKeysEnabled: false,
    freezeTriggerInstalled: true,
    serviceRoleInsertsRemain: false,
    storageWritePoliciesRemain: false,
    privilegedJobsRemain: false,
  }), /Data API freeze/);
  assert.doesNotThrow(() => assertProductionFreezeReady({
    dbSchema: "vanta_freeze",
    auth: authFreezePatch(OPEN_AUTH),
    legacyKeysEnabled: false,
    freezeTriggerInstalled: true,
    serviceRoleInsertsRemain: false,
    storageWritePoliciesRemain: false,
    storageDeleteReachesTrigger: true,
    privilegedJobsRemain: false,
  }));
});

test("local auth config can block signups without blocking the email provider", () => {
  const toml = "[auth]\nenabled = true\nenable_signup = true\nenable_anonymous_sign_ins = false\n\n[auth.email]\nenabled = true\n\n[auth.sms]\nenabled = false\n";
  const signupOnly = localAuthConfig(toml, "signup-only");
  assert.match(signupOnly, /\[auth\][\s\S]*enable_signup = false/);
  assert.match(signupOnly, /\[auth\.email\][\s\S]*enabled = true/);
  const frozen = localAuthConfig(toml, "frozen");
  assert.match(frozen, /\[auth\.email\][\s\S]*enabled = false/);
  assert.equal(replaceInSection(toml, "auth", "enable_signup", false).includes("[auth.email]\nenabled = true"), true);
});

test("storage policy restore keeps the captured command and roles", () => {
  const sql = policyRestoreStatement({
    schemaname: "storage",
    tablename: "objects",
    policyname: "probe_insert",
    permissive: "PERMISSIVE",
    roles: ["authenticated"],
    cmd: "INSERT",
    qual: null,
    with_check: "bucket_id = 'probe'",
  });
  assert.match(sql, /for insert to authenticated/);
  assert.match(sql, /with check \(bucket_id = 'probe'\)/);
});

test("hosted activation refuses the preview ref even if a caller passes the freeze phrase", async () => {
  await assert.rejects(() => applyHostedFreeze({
    ref: PREVIEW_REF,
    approval: freezeApprovalPhrase(SHA),
    sha: SHA,
    head: SHA,
    snapshot: readyInspection(),
    fetchImpl: () => { throw new Error("network"); },
    executeSql: () => { throw new Error("sql"); },
  }), /acceptance preview|project ref/);
  await assert.rejects(() => applyHostedRestore({
    ref: PREVIEW_REF,
    approval: freezeApprovalPhrase(SHA),
    sha: SHA,
    head: SHA,
    capture: { dbSchema: "public", legacyKeysEnabled: true, auth: OPEN_AUTH, grants: [], policies: [], routines: [], defaultPrivileges: [], cronJobs: [], hooks: [], rolconfig: [] },
    fetchImpl: () => { throw new Error("network"); },
    executeSql: () => { throw new Error("sql"); },
  }), /acceptance preview|project ref/);
});

test("the retired PostgREST freeze and the preview target refuse to run", () => {
  for (const [script, args, expected] of [
    ["data-api-freeze.mjs", ["--target", "production", "--action", "freeze"], "PostgREST-only freeze is retired"],
    ["legacy-write-freeze.mjs", ["--target", "preview", "--action", "freeze"], "acceptance preview is not a freeze target"],
    ["legacy-write-freeze.mjs", ["--target", "invalid", "--action", "freeze"], "unknown target"],
  ]) {
    const result = spawnSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args], {
      encoding: "utf8",
      timeout: 15000,
      env: { ...process.env, SUPABASE_ACCESS_TOKEN: "", VANTA_FREEZE_APPROVAL: "", VANTA_CUTOVER_APPROVAL: "" },
    });
    assert.equal(result.status, 2, result.stdout + result.stderr);
    assert.ok(result.stdout.includes(expected), result.stdout);
  }
});
