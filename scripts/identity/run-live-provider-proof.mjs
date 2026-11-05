/**
 * Hosted Clerk Development -> Supabase preview proof.
 *
 * Tokens must be issued by the Clerk Backend API. This file does not sign JWTs.
 * A missing preview project or Development issuer records BLOCKED and exits 2.
 * The local 17-check prototype is not acceptance evidence.
 */
import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  DENIED_SUPABASE_PROJECT_REFS,
  collectClerkPreviewViolations,
  clerkIssuerHost,
} from "../../src/lib/identity/nonproduction-environment-guard.mjs";

const root = process.cwd();
const args = process.argv.slice(2);
const env = { ...process.env };
let evidencePath = path.join(root, "docs/identity-migration/live-provider-evidence.json");

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === "--env-file") {
    Object.assign(env, readEnvFile(args[++index]));
    continue;
  }
  if (arg === "--evidence") {
    evidencePath = path.resolve(args[++index]);
    continue;
  }
  throw new Error(`Unknown argument: ${arg}`);
}

const violations = collectClerkPreviewViolations(env);
const previewRefForUrl = String(env.VANTA_PREVIEW_SUPABASE_PROJECT_REF ?? "").trim();
const previewDbUrl = String(env.PREVIEW_DB_URL ?? "");
if (!previewDbUrl) {
  violations.push({ code: "preview_database_url_missing", key: "PREVIEW_DB_URL" });
} else if (DENIED_SUPABASE_PROJECT_REFS.some((ref) => previewDbUrl.includes(ref))) {
  violations.push({ code: "live_project_selected", key: "PREVIEW_DB_URL" });
} else if (previewRefForUrl && !previewDbUrl.includes(previewRefForUrl)) {
  violations.push({ code: "preview_url_mismatch", key: "PREVIEW_DB_URL" });
}
const checkedAt = new Date().toISOString();
const commit = gitSha();

if (violations.length > 0) {
  const evidence = {
    status: "BLOCKED",
    checkedAt,
    commit,
    previewProjectRef: emptyToNull(env.VANTA_PREVIEW_SUPABASE_PROJECT_REF),
    clerkEnvironment: "development-instance-missing",
    clerkIssuerHost: clerkIssuerHost(env.CLERK_ISSUER_DOMAIN) || null,
    simulatedTokensUsed: false,
    localPrototypeAccepted: false,
    blockers: violations.map((item) => ({ code: item.code, key: item.key })),
    checks: blockedChecks(violations),
  };
  writeEvidence(evidencePath, evidence);
  console.error("live-provider proof: BLOCKED");
  for (const item of violations) console.error(`${item.code} ${item.key}`);
  process.exit(2);
}

const evidence = await runHostedProof(env, checkedAt, commit);
writeEvidence(evidencePath, evidence);
const failed = evidence.checks.some((check) => check.result === "FAIL" || check.result === "BLOCKED");
console.log(`live-provider proof: ${evidence.status}`);
for (const check of evidence.checks) {
  console.log(`${check.result}  ${check.id}  ${check.endpoint}`);
}
process.exit(failed ? 1 : 0);

async function runHostedProof(env, checkedAt, commit) {
  const issuerHost = clerkIssuerHost(env.CLERK_ISSUER_DOMAIN);
  const previewRef = env.VANTA_PREVIEW_SUPABASE_PROJECT_REF.trim();
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
  const publishableKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const checks = [];

  const accounts = await provisionSyntheticClerkUsers(env.CLERK_SECRET_KEY);
  linkSyntheticAccounts(env.PREVIEW_DB_URL, accounts);
  const athleteToken = await clerkSessionJwt(env.CLERK_SECRET_KEY, accounts.athleteA);
  const claims = inspectJwt(athleteToken.jwt);
  const accepted = claims.issHost === issuerHost && claims.role === "authenticated" && claims.alg === "RS256";
  checks.push({
    id: "genuine_clerk_token_shape",
    endpoint: "clerk-backend",
    result: accepted ? "PASS" : "FAIL",
    detail: `alg=${claims.alg}; role=${claims.role}; issHost=${claims.issHost}; expired=${claims.expired}`,
  });

  const probe = await postgrest(supabaseUrl, publishableKey, athleteToken.jwt, "rpc/preview_session_probe");
  checks.push({
    id: "genuine_clerk_token_accepted",
    endpoint: "postgrest",
    result: probe.status === 200 && probe.postgresRole === "authenticated" && probe.appRole === "athlete" ? "PASS" : "FAIL",
    detail: `http=${probe.status}; postgresRole=${probe.postgresRole ?? "absent"}; appRole=${probe.appRole ?? "absent"}`,
  });

  const missing = await postgrest(supabaseUrl, publishableKey, null, "rpc/preview_session_probe");
  checks.push({
    id: "missing_token_denied",
    endpoint: "postgrest",
    result: missing.status === 401 || missing.status === 403 ? "PASS" : "FAIL",
    detail: `http=${missing.status}`,
  });

  const flipped = athleteToken.jwt.at(-1) === "a" ? "b" : "a";
  const tampered = `${athleteToken.jwt.slice(0, -1)}${flipped}`;
  const badSignature = await postgrest(supabaseUrl, publishableKey, tampered, "rpc/preview_session_probe");
  checks.push({
    id: "invalid_signature_denied",
    endpoint: "postgrest",
    result: badSignature.status === 401 ? "PASS" : "FAIL",
    detail: `http=${badSignature.status}`,
  });

  checks.push(await wrongIssuerCheck(env, supabaseUrl, publishableKey));
  checks.push(await expiredCheck(env, supabaseUrl, publishableKey, accounts.athleteA));

  checks.push({
    id: "authenticated_role_is_not_app_privilege",
    endpoint: "postgrest",
    result: claims.role === "authenticated" && probe.postgresRole === "authenticated" ? "PASS" : "FAIL",
    detail: `jwtRole=${claims.role}; postgresRole=${probe.postgresRole ?? "absent"}; tableRole=${probe.appRole ?? "absent"}`,
  });

  const unlinkedToken = await clerkSessionJwt(env.CLERK_SECRET_KEY, accounts.unlinked);
  const unlinkedProbe = await postgrest(
    supabaseUrl,
    publishableKey,
    unlinkedToken.jwt,
    "rpc/preview_session_probe"
  );
  const unlinkedReps = await postgrest(
    supabaseUrl,
    publishableKey,
    unlinkedToken.jwt,
    "preview_reps?select=label"
  );
  checks.push({
    id: "unlinked_clerk_identity_denied",
    endpoint: "postgrest",
    result:
      unlinkedProbe.postgresRole === "authenticated" &&
      unlinkedProbe.appRole == null &&
      unlinkedReps.status === 200 &&
      Array.isArray(unlinkedReps.rows) &&
      unlinkedReps.rows.length === 0
        ? "PASS"
        : "FAIL",
    detail: `probeHttp=${unlinkedProbe.status}; repsHttp=${unlinkedReps.status}; rows=${Array.isArray(unlinkedReps.rows) ? unlinkedReps.rows.length : "unreadable"}`,
  });

  const athleteReps = await postgrest(
    supabaseUrl,
    publishableKey,
    athleteToken.jwt,
    "preview_reps?select=label"
  );
  const labels = Array.isArray(athleteReps.rows) ? athleteReps.rows.map((row) => row.label).sort() : [];
  checks.push({
    id: "unrelated_team_isolated",
    endpoint: "postgrest",
    result: athleteReps.status === 200 && labels.length === 1 && labels[0] === "north-rep" ? "PASS" : "FAIL",
    detail: `http=${athleteReps.status}; rows=${labels.length}`,
  });

  const adminToken = await clerkSessionJwt(env.CLERK_SECRET_KEY, accounts.administrator);
  const adminReps = await postgrest(supabaseUrl, publishableKey, adminToken.jwt, "preview_reps?select=label");
  checks.push({
    id: "administrator_cannot_read_athletes",
    endpoint: "postgrest",
    result: adminReps.status === 200 && Array.isArray(adminReps.rows) && adminReps.rows.length === 0 ? "PASS" : "FAIL",
    detail: `http=${adminReps.status}; rows=${Array.isArray(adminReps.rows) ? adminReps.rows.length : "unreadable"}`,
  });

  const objectPath = "11111111-1111-4111-8111-111111111111/session/rep/clip.txt";
  const uploaded = await storageWrite(supabaseUrl, publishableKey, athleteToken.jwt, objectPath);
  const storage = await storageRead(supabaseUrl, publishableKey, athleteToken.jwt, objectPath);
  checks.push({
    id: "storage_api_athlete_read",
    endpoint: "storage",
    result: (uploaded.status === 200 || uploaded.status === 201) && storage.status === 200 ? "PASS" : "FAIL",
    detail: `upload=${uploaded.status}; read=${storage.status}`,
  });

  const clientSource = fs.readFileSync(
    path.join(root, "src/lib/identity/clerk-supabase-client.ts"),
    "utf8"
  );
  checks.push({
    id: "service_role_absent_from_client",
    endpoint: "client-source",
    result: clientSource.includes("accessToken") && !clientSource.includes("SUPABASE_SERVICE_ROLE_KEY")
      ? "PASS"
      : "FAIL",
    detail: "client factory uses accessToken and does not read the service-role variable",
  });

  const failed = checks.some((check) => check.result !== "PASS");
  return {
    status: failed ? "FAIL" : "PASS",
    checkedAt,
    commit,
    previewProjectRef: previewRef,
    clerkEnvironment: "development",
    clerkIssuerHost: issuerHost,
    simulatedTokensUsed: false,
    localPrototypeAccepted: false,
    blockers: [],
    checks,
  };
}

async function wrongIssuerCheck(env, supabaseUrl, publishableKey) {
  const foreign = env.CLERK_FOREIGN_DEVELOPMENT_JWT;
  if (!foreign) {
    return {
      id: "wrong_issuer_denied",
      endpoint: "postgrest",
      result: "BLOCKED",
      detail: "No second Clerk Development token was supplied. A locally signed token is not accepted as evidence.",
    };
  }
  const claims = inspectJwt(foreign);
  if (!claims.kid || claims.alg !== "RS256" || !String(claims.issHost).endsWith(".clerk.accounts.dev")) {
    return {
      id: "wrong_issuer_denied",
      endpoint: "postgrest",
      result: "BLOCKED",
      detail: "Foreign token is not a Clerk Development RS256 session token.",
    };
  }
  if (claims.issHost === clerkIssuerHost(env.CLERK_ISSUER_DOMAIN)) {
    return {
      id: "wrong_issuer_denied",
      endpoint: "postgrest",
      result: "BLOCKED",
      detail: "Foreign token issuer matches the preview issuer.",
    };
  }
  const response = await postgrest(supabaseUrl, publishableKey, foreign, "rpc/preview_session_probe");
  return {
    id: "wrong_issuer_denied",
    endpoint: "postgrest",
    result: response.status === 401 ? "PASS" : "FAIL",
    detail: `http=${response.status}; issHost=${claims.issHost}`,
  };
}

async function expiredCheck(env, supabaseUrl, publishableKey, userId) {
  const issued = await clerkSessionJwt(env.CLERK_SECRET_KEY, userId);
  const claims = inspectJwt(issued.jwt);
  const waitMs = claims.exp * 1000 - Date.now() + 2000;
  if (!claims.exp || waitMs < 0 || waitMs > 90_000) {
    return {
      id: "expired_token_denied",
      endpoint: "postgrest",
      result: "BLOCKED",
      detail: "Clerk token lifetime was outside the 90 second wait budget.",
    };
  }
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  const response = await postgrest(supabaseUrl, publishableKey, issued.jwt, "rpc/preview_session_probe");
  return {
    id: "expired_token_denied",
    endpoint: "postgrest",
    result: response.status === 401 ? "PASS" : "FAIL",
    detail: `http=${response.status}`,
  };
}

async function provisionSyntheticClerkUsers(secret) {
  const specs = [
    ["athleteA", "vanta-preview-athlete-a+clerk_test@example.com"],
    ["athleteB", "vanta-preview-athlete-b+clerk_test@example.com"],
    ["coachA", "vanta-preview-coach-a+clerk_test@example.com"],
    ["coachB", "vanta-preview-coach-b+clerk_test@example.com"],
    ["administrator", "vanta-preview-admin+clerk_test@example.com"],
    ["unlinked", "vanta-preview-unlinked+clerk_test@example.com"],
    ["guardianA", "vanta-preview-guardian-a+clerk_test@example.com"],
    ["guardianB", "vanta-preview-guardian-b+clerk_test@example.com"],
  ];
  const accounts = {};
  for (const [name, email] of specs) {
    accounts[name] = await provisionClerkUser(secret, email, name);
  }
  return accounts;
}

async function clerkSessionJwt(secret, userId) {
  const session = await clerkJson(secret, "/v1/sessions", { user_id: userId });
  const token = await clerkJson(secret, `/v1/sessions/${session.id}/tokens`, {});
  if (typeof token.jwt !== "string") throw new Error("Clerk did not return a session token.");
  return { jwt: token.jwt };
}

async function provisionClerkUser(secret, email, name) {
  const created = await clerkRequest(secret, "POST", "/v1/users", {
    email_address: [email],
    skip_password_requirement: true,
    first_name: name,
  });
  if ((created.status === 200 || created.status === 201) && created.body?.id) return created.body.id;
  if (created.status === 422) {
    const listed = await clerkRequest(
      secret,
      "GET",
      `/v1/users?email_address=${encodeURIComponent(email)}`
    );
    const rows = Array.isArray(listed.body) ? listed.body : listed.body?.data ?? [];
    if (rows[0]?.id) return rows[0].id;
  }
  throw new Error(`Clerk /v1/users returned HTTP ${created.status}`);
}

async function clerkRequest(secret, method, pathname, body) {
  const response = await fetch(`https://api.clerk.com${pathname}`, {
    method,
    headers: {
      Authorization: `Bearer ${secret}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  return { status: response.status, body: parsed };
}

async function clerkJson(secret, pathname, body) {
  const response = await fetch(`https://api.clerk.com${pathname}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Clerk ${pathname} returned HTTP ${response.status}`);
  return response.json();
}

async function postgrest(supabaseUrl, publishableKey, token, resource) {
  const headers = { apikey: publishableKey, accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${supabaseUrl}/rest/v1/${resource}`, { headers });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  const row = Array.isArray(body) ? body[0] : body;
  return {
    status: response.status,
    rows: Array.isArray(body) ? body : null,
    postgresRole: row?.postgres_role ?? null,
    appRole: row?.app_role ?? null,
  };
}

function linkSyntheticAccounts(dbUrl, accounts) {
  const pairs = [
    [accounts.athleteA, "11111111-1111-4111-8111-111111111111"],
    [accounts.athleteB, "22222222-2222-4222-8222-222222222222"],
    [accounts.coachA, "33333333-3333-4333-8333-333333333333"],
    [accounts.coachB, "44444444-4444-4444-8444-444444444444"],
    [accounts.administrator, "55555555-5555-4555-8555-555555555555"],
    [accounts.guardianA, "66666666-6666-4666-8666-666666666666"],
    [accounts.guardianB, "77777777-7777-4777-8777-777777777777"],
  ];
  const values = pairs
    .map(([clerkId, profileId]) => {
      if (!/^user_[A-Za-z0-9]+$/.test(clerkId)) throw new Error("Unexpected Clerk user id shape.");
      return `('${clerkId}', '${profileId}'::uuid, 'operator')`;
    })
    .join(",\n");
  const sql = `
    insert into public.preview_clerk_links (clerk_sub, profile_id, linked_by)
    values ${values}
    on conflict (clerk_sub) where revoked_at is null do nothing;
  `;
  const result = spawnSync("psql", [dbUrl, "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
  if (result.status !== 0) throw new Error("Preview identity link failed.");
}

async function storageWrite(supabaseUrl, publishableKey, token, objectPath) {
  const response = await fetch(`${supabaseUrl}/storage/v1/object/rep-videos/${objectPath}`, {
    method: "POST",
    headers: {
      apikey: publishableKey,
      Authorization: `Bearer ${token}`,
      "content-type": "text/plain",
      "x-upsert": "true",
    },
    body: "synthetic-preview-clip",
  });
  return { status: response.status };
}

async function storageRead(supabaseUrl, publishableKey, token, objectPath) {
  const response = await fetch(`${supabaseUrl}/storage/v1/object/authenticated/rep-videos/${objectPath}`, {
    headers: { apikey: publishableKey, Authorization: `Bearer ${token}` },
  });
  return { status: response.status };
}

function inspectJwt(token) {
  const [headerPart, payloadPart] = token.split(".");
  const header = JSON.parse(Buffer.from(headerPart, "base64url").toString("utf8"));
  const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
  return {
    alg: header.alg ?? "absent",
    kid: header.kid ?? "",
    role: payload.role ?? "absent",
    issHost: payload.iss ? new URL(payload.iss).host : "absent",
    exp: typeof payload.exp === "number" ? payload.exp : 0,
    expired: typeof payload.exp === "number" ? payload.exp * 1000 <= Date.now() : true,
  };
}

function blockedChecks() {
  const ids = [
    ["genuine_clerk_token_accepted", "postgrest"],
    ["missing_token_denied", "postgrest"],
    ["invalid_signature_denied", "postgrest"],
    ["wrong_issuer_denied", "postgrest"],
    ["expired_token_denied", "postgrest"],
    ["authenticated_role_is_not_app_privilege", "postgrest"],
    ["unlinked_clerk_identity_denied", "postgrest"],
    ["unrelated_team_isolated", "postgrest"],
    ["administrator_cannot_read_athletes", "postgrest"],
    ["storage_api_athlete_read", "storage"],
    ["service_role_absent_from_client", "client-source"],
  ];
  return ids.map(([id, endpoint]) => ({
    id,
    endpoint,
    result: "BLOCKED",
    detail: "Clerk Development issuer is not registered on an isolated Supabase preview.",
  }));
}

function writeEvidence(file, evidence) {
  const serialized = JSON.stringify(evidence, null, 2);
  if (serialized.includes("sk_test_") || serialized.includes("sk_live_") || serialized.includes("eyJ")) {
    throw new Error("Evidence contained credential material and was not written.");
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${serialized}\n`);
}

function readEnvFile(file) {
  const parsed = {};
  const text = fs.readFileSync(path.resolve(file), "utf8");
  for (const line of text.split(/\r?\n/)) {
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

function gitSha() {
  try {
    return execSync("git rev-parse HEAD", { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function emptyToNull(value) {
  const trimmed = String(value ?? "").trim();
  return trimmed || null;
}
