import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { setTimeout as delay } from "node:timers/promises";

const issuer = "https://outgoing-mite-62.clerk.accounts.dev";
const api = process.env.VANTA_LOCAL_SUPABASE_URL?.trim() || "http://127.0.0.1:54321";
const evidencePath = "docs/identity-migration/local-clerk-acceptance.json";
const providerEvidencePath = "docs/identity-migration/live-provider-evidence.json";
const localEvidenceClass = "LOCAL WITH REAL CLERK JWT";

const ids = {
  athleteA: "11111111-1111-4111-8111-111111111111",
  athleteB: "22222222-2222-4222-8222-222222222222",
  coachA: "33333333-3333-4333-8333-333333333333",
  coachB: "44444444-4444-4444-8444-444444444444",
  admin: "55555555-5555-4555-8555-555555555555",
  teamNorth: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  teamSouth: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  sessionA: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  repA: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
};

const accounts = [
  ["athleteA", "vanta-accept-athlete-a+clerk_test@example.com", "athlete"],
  ["athleteB", "vanta-accept-athlete-b+clerk_test@example.com", "athlete"],
  ["coachA", "vanta-accept-coach-a+clerk_test@example.com", "coach"],
  ["coachB", "vanta-accept-coach-b+clerk_test@example.com", "coach"],
  ["admin", "vanta-accept-admin+clerk_test@example.com", "administrator"],
  ["unlinked", "vanta-preview-athlete-a+clerk_test@example.com", null],
];

function assertClean(value, label) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (/sk_(test|live)_|eyJ|sb_secret_/i.test(text)) {
    throw new Error(`${label} contained a secret and was not written`);
  }
}

function readSecretFile(path) {
  const text = readFileSync(path, "utf8");
  const line = text
    .split(/\r?\n/)
    .find((entry) => entry.startsWith("CLERK_SECRET_KEY="));
  return line?.slice("CLERK_SECRET_KEY=".length).trim().replace(/^["']|["']$/g, "");
}

function clerkSecret() {
  const direct = process.env.CLERK_SECRET_KEY?.trim().replace(/^["']|["']$/g, "");
  const fromFile = process.env.VANTA_CLERK_DEVELOPMENT_ENV_FILE
    ? readSecretFile(process.env.VANTA_CLERK_DEVELOPMENT_ENV_FILE)
    : "";
  const value = direct || fromFile;
  if (!value?.startsWith("sk_test_")) {
    throw new Error(
      "Set CLERK_SECRET_KEY or VANTA_CLERK_DEVELOPMENT_ENV_FILE to a Development sk_test_ key.",
    );
  }
  return value;
}

function localAnonKey() {
  const output = execFileSync("supabase", ["status", "-o", "env"], {
    encoding: "utf8",
  });
  const line = output
    .split(/\r?\n/)
    .find((entry) => entry.startsWith("ANON_KEY="));
  const value = line?.slice("ANON_KEY=".length).trim();
  if (!value) throw new Error("Local anon key was not available from supabase status.");
  return value;
}

async function clerk(secret, path, init = {}) {
  const response = await fetch(`https://api.clerk.com${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${secret}`,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status: response.status, body };
}

function claimsOf(token) {
  const [encodedHeader, encodedPayload] = token.split(".");
  const header = JSON.parse(Buffer.from(encodedHeader, "base64url").toString("utf8"));
  const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  return {
    alg: header.alg ?? null,
    kidPresent: Boolean(header.kid),
    iss: payload.iss ?? null,
    subjectPrefix: String(payload.sub ?? "").startsWith("user_"),
    role: payload.role ?? null,
    expiresInSeconds:
      typeof payload.exp === "number" ? payload.exp - Math.floor(Date.now() / 1000) : null,
    exp: payload.exp ?? null,
    sub: payload.sub,
  };
}

async function reusableUsers(secret) {
  const listed = await clerk(secret, "/v1/users?limit=100");
  const users = Array.isArray(listed.body) ? listed.body : listed.body?.data ?? [];
  const byEmail = new Map();
  for (const user of users) {
    for (const entry of user.email_addresses ?? []) {
      const email = entry.email_address ?? "";
      if (email) byEmail.set(email, user.id);
    }
  }
  const missing = accounts
    .map(([, email]) => email)
    .filter((email) => !byEmail.get(email));
  if (missing.length > 0) {
    throw new Error(`Development users missing for: ${missing.join(", ")}`);
  }
  return accounts.map(([, email]) => byEmail.get(email));
}

async function sessionToken(secret, userId) {
  const session = await clerk(secret, "/v1/sessions", {
    method: "POST",
    body: JSON.stringify({ user_id: userId }),
  });
  if (!session.body?.id) {
    throw new Error(`Clerk session was not created (${session.status}).`);
  }
  const token = await clerk(secret, `/v1/sessions/${session.body.id}/tokens`, {
    method: "POST",
    body: JSON.stringify({}),
  });
  if (typeof token.body?.jwt !== "string") {
    throw new Error(`Clerk session token was not issued (${token.status}).`);
  }
  return token.body.jwt;
}

function sqlLiteral(value) {
  if (!/^user_[A-Za-z0-9]+$/.test(value)) {
    throw new Error("Clerk subject had an unexpected shape.");
  }
  return `'${value}'`;
}

function seed(subjects) {
  const sql = `
begin;
delete from public.rep_captures where id = '${ids.repA}';
delete from public.sessions where id = '${ids.sessionA}';
delete from public.team_athletes where team_id in ('${ids.teamNorth}', '${ids.teamSouth}');
delete from public.team_coaches where team_id in ('${ids.teamNorth}', '${ids.teamSouth}');
delete from public.teams where id in ('${ids.teamNorth}', '${ids.teamSouth}');
delete from public.athlete_profiles where id in ('${ids.athleteA}', '${ids.athleteB}');
delete from public.coach_profiles where id in ('${ids.coachA}', '${ids.coachB}');
delete from vanta_identity.role_grants where profile_id in ('${ids.athleteA}', '${ids.athleteB}', '${ids.coachA}', '${ids.coachB}', '${ids.admin}');
delete from vanta_identity.clerk_links where profile_id in ('${ids.athleteA}', '${ids.athleteB}', '${ids.coachA}', '${ids.coachB}', '${ids.admin}');
delete from public.profiles where id in ('${ids.athleteA}', '${ids.athleteB}', '${ids.coachA}', '${ids.coachB}', '${ids.admin}');

insert into public.profiles (id, role, email, full_name) values
  ('${ids.athleteA}', 'athlete', 'vanta-accept-athlete-a+clerk_test@example.com', 'Athlete A'),
  ('${ids.athleteB}', 'athlete', 'vanta-accept-athlete-b+clerk_test@example.com', 'Athlete B'),
  ('${ids.coachA}', 'coach', 'vanta-accept-coach-a+clerk_test@example.com', 'Coach A'),
  ('${ids.coachB}', 'coach', 'vanta-accept-coach-b+clerk_test@example.com', 'Coach B'),
  ('${ids.admin}', 'admin', 'vanta-accept-admin+clerk_test@example.com', 'Administrator');
insert into public.athlete_profiles (id, display_name) values
  ('${ids.athleteB}', 'Athlete B');
insert into public.coach_profiles (id, organization_name) values
  ('${ids.coachA}', 'North'),
  ('${ids.coachB}', 'South');
insert into public.teams (id, name, slug, sport, owner_coach_id) values
  ('${ids.teamNorth}', 'North', 'accept-north', 'track', '${ids.coachA}'),
  ('${ids.teamSouth}', 'South', 'accept-south', 'track', '${ids.coachB}');
insert into public.team_coaches (team_id, coach_id) values
  ('${ids.teamNorth}', '${ids.coachA}'),
  ('${ids.teamSouth}', '${ids.coachB}');
insert into public.team_athletes (team_id, athlete_id) values
  ('${ids.teamSouth}', '${ids.athleteB}');
insert into vanta_identity.clerk_links (issuer, clerk_sub, profile_id) values
  ('${issuer}', ${sqlLiteral(subjects.athleteA)}, '${ids.athleteA}'),
  ('${issuer}', ${sqlLiteral(subjects.athleteB)}, '${ids.athleteB}'),
  ('${issuer}', ${sqlLiteral(subjects.coachA)}, '${ids.coachA}'),
  ('${issuer}', ${sqlLiteral(subjects.coachB)}, '${ids.coachB}'),
  ('${issuer}', ${sqlLiteral(subjects.admin)}, '${ids.admin}');
insert into vanta_identity.role_grants (profile_id, role, granted_by) values
  ('${ids.athleteA}', 'athlete', 'local-acceptance-fixture'),
  ('${ids.athleteB}', 'athlete', 'local-acceptance-fixture'),
  ('${ids.coachA}', 'coach', 'local-acceptance-fixture'),
  ('${ids.coachB}', 'coach', 'local-acceptance-fixture'),
  ('${ids.admin}', 'administrator', 'local-acceptance-fixture');
commit;
`;
  execFileSync(
    "docker",
    ["exec", "-i", "supabase_db_vanta", "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    { input: sql, stdio: ["pipe", "pipe", "pipe"] },
  );
}

function seedCapture() {
  const sql = `
begin;
insert into public.team_athletes (team_id, athlete_id) values
  ('${ids.teamNorth}', '${ids.athleteA}');
insert into public.sessions (id, athlete_id, movement_id, team_id)
values ('${ids.sessionA}', '${ids.athleteA}', 'first-step-acceleration', '${ids.teamNorth}');
insert into public.rep_captures (id, session_id, athlete_id, movement_id)
values ('${ids.repA}', '${ids.sessionA}', '${ids.athleteA}', 'first-step-acceleration');
commit;
`;
  execFileSync(
    "docker",
    ["exec", "-i", "supabase_db_vanta", "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    { input: sql, stdio: ["pipe", "pipe", "pipe"] },
  );
}

function revokeCoachMembership() {
  const sql = `delete from public.team_coaches where team_id = '${ids.teamNorth}' and coach_id = '${ids.coachA}';`;
  execFileSync(
    "docker",
    ["exec", "-i", "supabase_db_vanta", "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    { input: sql, stdio: ["pipe", "pipe", "pipe"] },
  );
}

function restoreLink() {
  const sql = `update vanta_identity.clerk_links set revoked_at = null where profile_id = '${ids.athleteA}';`;
  execFileSync(
    "docker",
    ["exec", "-i", "supabase_db_vanta", "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    { input: sql, stdio: ["pipe", "pipe", "pipe"] },
  );
}

function revokeRoleGrant() {
  const sql = `delete from vanta_identity.role_grants where profile_id = '${ids.athleteA}' and role = 'athlete';`;
  execFileSync(
    "docker",
    ["exec", "-i", "supabase_db_vanta", "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    { input: sql, stdio: ["pipe", "pipe", "pipe"] },
  );
}

function revokeLink() {
  const sql = `update vanta_identity.clerk_links set revoked_at = timezone('utc', now()) where profile_id = '${ids.athleteA}';`;
  execFileSync(
    "docker",
    ["exec", "-i", "supabase_db_vanta", "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    { input: sql, stdio: ["pipe", "pipe", "pipe"] },
  );
}

async function request(anon, token, path, init = {}) {
  const headers = {
    apikey: anon,
    accept: "application/json",
    ...(init.headers ?? {}),
  };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${api}${path}`, { ...init, headers });
  const text = await response.text();
  let code = null;
  let count = null;
  try {
    const body = JSON.parse(text);
    code = body.code ?? body.error ?? body.message ?? null;
    if (Array.isArray(body)) count = body.length;
    if (typeof body === "string") code = body;
    if (typeof body.message === "string") code = body.code ?? body.message;
  } catch {
    code = text.slice(0, 120);
  }
  const safeCode = String(code ?? "").replace(/eyJ[A-Za-z0-9_-]+/g, "[redacted]");
  return { status: response.status, code: safeCode.slice(0, 180), count, bytes: text.length };
}

function record(checks, name, status, evidenceClass, detail) {
  checks.push({ name, status, evidenceClass, ...detail });
}

function browserServiceKeyScan() {
  const hits = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.(tsx|ts|jsx|js)$/.test(entry.name)) {
        const text = readFileSync(path, "utf8");
        if (!text.includes('"use client"') && !text.includes("'use client'")) continue;
        if (/SUPABASE_SERVICE_ROLE_KEY|sb_secret_|SERVICE_ROLE_KEY/.test(text)) hits.push(path);
      }
    }
  };
  walk("src");
  return hits;
}

function trySessionClaim() {
  return {
    exitCode: 2,
    unsupported: true,
    summary:
      "The runner does not change Clerk. The Development session token is read as issued; role=authenticated is the saved Supabase integration claim.",
  };
}

async function legacyToken(anon) {
  const response = await fetch(`${api}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: anon, "content-type": "application/json" },
    body: JSON.stringify({
      email: `vanta-legacy-${Date.now()}@example.com`,
      password: `Local-Accept-${Date.now()}-pw`,
    }),
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, token: body?.access_token ?? null };
}

async function main() {
  const secret = clerkSecret();
  const anon = localAnonKey();
  const checks = [];
  const claimAttempt = trySessionClaim();
  const reused = await reusableUsers(secret);
  const users = Object.fromEntries(accounts.map(([name], index) => [name, reused[index]]));
  const tokens = {};
  const observed = {};
  for (const name of Object.keys(users)) {
    tokens[name] = await sessionToken(secret, users[name]);
    observed[name] = claimsOf(tokens[name]);
  }
  const tokenShape = {
    alg: observed.athleteA.alg,
    kidPresent: observed.athleteA.kidPresent,
    issuerHost: new URL(observed.athleteA.iss ?? "http://invalid").host,
    role: observed.athleteA.role,
    expiresInSeconds: observed.athleteA.expiresInSeconds,
    simulated: false,
  };
  assertClean(tokenShape, "token shape");
  seed({
    athleteA: observed.athleteA.sub,
    athleteB: observed.athleteB.sub,
    coachA: observed.coachA.sub,
    coachB: observed.coachB.sub,
    admin: observed.admin.sub,
  });

  const roleReady = Object.values(observed).every((claims) => claims.role === "authenticated");
  const profileCreated = await request(anon, tokens.athleteA, "/rest/v1/athlete_profiles", {
    method: "POST",
    headers: { "content-type": "application/json", prefer: "return=representation" },
    body: JSON.stringify({ id: ids.athleteA, display_name: "Athlete A" }),
  });
  if (profileCreated.status === 201) seedCapture();
  if (process.argv.includes("--prepare")) {
    const videoPath = `${ids.athleteA}/${ids.sessionA}/${ids.repA}/clip.mp4`;
    const clip = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
    const uploaded = await request(anon, tokens.athleteA, `/storage/v1/object/rep-videos/${videoPath}`, {
      method: "POST",
      headers: { "content-type": "video/mp4", "x-upsert": "true" },
      body: clip,
    });
    const owned = await request(anon, tokens.athleteA, `/storage/v1/object/rep-videos/${videoPath}`);
    const fixture = {
      preparedAt: new Date().toISOString(),
      issuerHost: tokenShape.issuerHost,
      role: tokenShape.role,
      profileStatus: profileCreated.status,
      uploadStatus: uploaded.status,
      ownerReadStatus: owned.status,
      ownerByteLength: owned.bytes,
      videoPath,
      repId: ids.repA,
      athleteA: ids.athleteA,
      athleteB: ids.athleteB,
      coachA: ids.coachA,
      coachB: ids.coachB,
      admin: ids.admin,
    };
    assertClean(fixture, "browser fixture");
    writeFileSync("docs/identity-migration/local-browser-fixtures.json", `${JSON.stringify(fixture, null, 2)}\n`);
    console.log(JSON.stringify({ status: owned.status === 200 ? "READY" : "FAIL", uploadStatus: uploaded.status, ownerReadStatus: owned.status }));
    return;
  }
  const appClient = createClient(api, anon, {
    accessToken: async () => tokens.athleteA,
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const appRead = await appClient.from("rep_captures").select("id").eq("id", ids.repA);
  const created = await request(anon, tokens.athleteA, "/rest/v1/rep_captures", {
    method: "POST",
    headers: { "content-type": "application/json", prefer: "return=representation" },
    body: JSON.stringify({
      session_id: ids.sessionA,
      athlete_id: ids.athleteA,
      movement_id: "first-step-acceleration",
    }),
  });
  const retrieved = await request(
    anon,
    tokens.athleteA,
    `/rest/v1/rep_captures?id=eq.${ids.repA}&select=id`,
  );
  const videoPath = `${ids.athleteA}/${ids.sessionA}/${ids.repA}/clip.mp4`;
  const uploaded = await request(anon, tokens.athleteA, `/storage/v1/object/rep-videos/${videoPath}`, {
    method: "POST",
    headers: { "content-type": "video/mp4", "x-upsert": "true" },
    body: Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]),
  });
  const ownVideo = await request(anon, tokens.athleteA, `/storage/v1/object/rep-videos/${videoPath}`);
  const otherRep = await request(
    anon,
    tokens.athleteB,
    `/rest/v1/rep_captures?id=eq.${ids.repA}&select=id`,
  );
  const otherVideo = await request(anon, tokens.athleteB, `/storage/v1/object/rep-videos/${videoPath}`);
  const coachOwn = await request(
    anon,
    tokens.coachA,
    `/rest/v1/athlete_profiles?id=eq.${ids.athleteA}&select=id`,
  );
  const coachOther = await request(
    anon,
    tokens.coachA,
    `/rest/v1/athlete_profiles?id=eq.${ids.athleteB}&select=id`,
  );
  revokeCoachMembership();
  const coachAfterRevoke = await request(
    anon,
    tokens.coachA,
    `/rest/v1/athlete_profiles?id=eq.${ids.athleteA}&select=id`,
  );
  const coachAttach = await request(anon, tokens.coachA, "/rest/v1/team_coaches", {
    method: "POST",
    headers: { "content-type": "application/json", prefer: "return=minimal" },
    body: JSON.stringify({ team_id: ids.teamSouth, coach_id: ids.coachA, role: "head" }),
  });
  const grantElevation = await request(anon, tokens.athleteA, "/rest/v1/role_grants", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      prefer: "return=minimal",
      "content-profile": "vanta_identity",
      "accept-profile": "vanta_identity",
    },
    body: JSON.stringify({ profile_id: ids.athleteA, role: "administrator", granted_by: "self" }),
  });
  const selfAdmin = await request(anon, tokens.athleteA, `/rest/v1/profiles?id=eq.${ids.athleteA}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", prefer: "return=representation" },
    body: JSON.stringify({ role: "admin" }),
  });
  const storedRole = execFileSync(
    "docker",
    ["exec", "supabase_db_vanta", "psql", "-U", "postgres", "-d", "postgres", "-tAc", `select role from public.profiles where id = '${ids.athleteA}'`],
    { encoding: "utf8" },
  ).trim();
  const legacy = await legacyToken(anon);
  const legacyRead = legacy.token
    ? await request(anon, legacy.token, `/rest/v1/rep_captures?id=eq.${ids.repA}&select=id`)
    : null;
  const unknown = await request(anon, tokens.unlinked, `/rest/v1/rep_captures?select=id`);
  const missing = await request(anon, null, `/rest/v1/rep_captures?select=id`);
  const broken = `${tokens.athleteA.slice(0, -1)}${tokens.athleteA.endsWith("a") ? "b" : "a"}`;
  const invalid = await request(anon, broken, `/rest/v1/rep_captures?select=id`);

  const appCount = Array.isArray(appRead.data) ? appRead.data.length : 0;
  const blockedDetail = "Fresh Development session token has no role claim. PostgREST treats it as anon, so authenticated RLS was not entered.";
  const missingDenied = missing.status === 401 || (missing.status === 200 && missing.count === 0);
  const invalidDenied = invalid.status === 401;
  const serviceKeyHits = browserServiceKeyScan();

  record(
    checks,
    "1. Clerk token accepted",
    roleReady && retrieved.count === 1 ? "PASS" : roleReady ? "FAIL" : "BLOCKED",
    localEvidenceClass,
    {
      httpStatus: retrieved.status,
      count: retrieved.count,
      role: observed.athleteA.role,
      sessions: Object.fromEntries(Object.entries(observed).map(([name, claims]) => [name, claims.role])),
      detail: roleReady
        ? "Every Development session had role=authenticated, and Athlete A read the seeded rep."
        : blockedDetail,
    },
  );
  record(
    checks,
    "Athlete profile creation",
    roleReady && profileCreated.status === 201 ? "PASS" : roleReady ? "FAIL" : "BLOCKED",
    localEvidenceClass,
    { httpStatus: profileCreated.status, count: profileCreated.count, detail: profileCreated.code },
  );
  record(
    checks,
    "Coach membership revocation",
    roleReady && coachOwn.count === 1 && coachAfterRevoke.count === 0 ? "PASS" : roleReady ? "FAIL" : "BLOCKED",
    localEvidenceClass,
    {
      beforeCount: coachOwn.count,
      afterCount: coachAfterRevoke.count,
      detail: "Coach A could read the assigned athlete, then the membership row was removed.",
    },
  );
  record(
    checks,
    "2. Missing or invalid token denied",
    missingDenied && invalidDenied ? "PASS" : "FAIL",
    localEvidenceClass,
    {
      missingStatus: missing.status,
      missingCount: missing.count,
      invalidStatus: invalid.status,
      detail: missing.status === 200
        ? "A missing user token uses the anon key. RLS returned no rows. An invalid signature was rejected."
        : "Missing and invalid tokens were denied.",
    },
  );
  record(
    checks,
    "3. Athlete self-read and self-write allowed",
    roleReady && created.status === 201 && retrieved.count === 1 && appCount === 1 ? "PASS" : roleReady ? "FAIL" : "BLOCKED",
    localEvidenceClass,
    {
      writeStatus: created.status,
      readStatus: retrieved.status,
      readCount: retrieved.count,
      applicationClientCount: appCount,
      detail: roleReady ? "PostgREST and the application Supabase client were both used." : blockedDetail,
    },
  );
  record(
    checks,
    "4. Cross-athlete access denied",
    roleReady && otherRep.count === 0 ? "PASS" : roleReady ? "FAIL" : "BLOCKED",
    localEvidenceClass,
    { httpStatus: otherRep.status, count: otherRep.count, detail: roleReady ? otherRep.code : blockedDetail },
  );
  record(
    checks,
    "5. Cross-team coach access denied",
    roleReady && coachOwn.count === 1 && coachOther.count === 0 ? "PASS" : roleReady ? "FAIL" : "BLOCKED",
    localEvidenceClass,
    {
      assignedCount: coachOwn.count,
      unrelatedCount: coachOther.count,
      detail: roleReady ? "Coach A was compared across the two synthetic teams." : blockedDetail,
    },
  );
  record(checks, "6. Coach self-membership insertion denied", coachAttach.status >= 400 ? "PASS" : "FAIL", localEvidenceClass, {
    httpStatus: coachAttach.status,
    detail: coachAttach.code || "The membership insert was denied.",
  });
  record(
    checks,
    "7. Administrator self-elevation denied",
    storedRole === "athlete" && grantElevation.status >= 400 ? "PASS" : "FAIL",
    localEvidenceClass,
    {
      profileStatus: selfAdmin.status,
      storedRole,
      roleGrantStatus: grantElevation.status,
      detail: storedRole === "athlete" && grantElevation.status >= 400
        ? "The athlete profile role stayed athlete and the identity grant insert was denied."
        : "A self-elevation request changed the stored role or was accepted.",
    },
  );
  record(
    checks,
    "8. Unlinked identity denied",
    roleReady && unknown.count === 0 ? "PASS" : roleReady ? "FAIL" : "BLOCKED",
    localEvidenceClass,
    { httpStatus: unknown.status, count: unknown.count, detail: roleReady ? unknown.code : blockedDetail },
  );

  revokeLink();
  const afterRevoke = await request(
    anon,
    tokens.athleteA,
    `/rest/v1/rep_captures?id=eq.${ids.repA}&select=id`,
  );
  record(
    checks,
    "9. Revoked identity denied",
    roleReady && retrieved.count === 1 && afterRevoke.count === 0 ? "PASS" : roleReady ? "FAIL" : "BLOCKED",
    localEvidenceClass,
    {
      beforeStatus: retrieved.status,
      beforeCount: retrieved.count,
      afterStatus: afterRevoke.status,
      afterCount: afterRevoke.count,
      detail: roleReady
        ? "The Clerk link was revoked and the same session was retried."
        : "Revocation cannot be distinguished until a token with role=authenticated is accepted.",
    },
  );
  record(
    checks,
    "10. Legacy Supabase Auth token denied",
    legacyRead && legacyRead.count === 0 ? "PASS" : "FAIL",
    localEvidenceClass,
    {
      signupStatus: legacy.status,
      httpStatus: legacyRead?.status ?? null,
      count: legacyRead?.count ?? null,
      detail: legacy.token ? "A legacy Supabase Auth session saw no application rows." : "Local Supabase Auth did not return a session token.",
    },
  );
  record(
    checks,
    "11. Private video upload and retrieval work",
    roleReady && [200, 201].includes(uploaded.status) && ownVideo.status === 200 ? "PASS" : roleReady ? "FAIL" : "BLOCKED",
    localEvidenceClass,
    {
      uploadStatus: uploaded.status,
      readStatus: ownVideo.status,
      detail: roleReady ? uploaded.code : `Storage response ${uploaded.code || uploaded.status}.`,
    },
  );
  record(
    checks,
    "12. Unrelated athlete cannot download private video",
    roleReady && otherVideo.status !== 200 ? "PASS" : roleReady ? "FAIL" : "BLOCKED",
    localEvidenceClass,
    { httpStatus: otherVideo.status, detail: roleReady ? otherVideo.code : blockedDetail },
  );
  record(
    checks,
    "13. Privileged service keys never reach browser code",
    serviceKeyHits.length === 0 ? "PASS" : "FAIL",
    localEvidenceClass,
    {
      clientFilesWithServiceKey: serviceKeyHits.length,
      detail: "Client components were scanned for a service-role key or its server environment name.",
    },
  );

  restoreLink();
  const restored = await request(
    anon,
    tokens.athleteA,
    `/rest/v1/rep_captures?id=eq.${ids.repA}&select=id`,
  );
  const roleBefore = await request(anon, tokens.athleteA, "/rest/v1/rpc/current_user_role", {
    method: "POST",
  });
  const expiryToken = await sessionToken(secret, users.athleteA);
  const expiryClaims = claimsOf(expiryToken);
  const waitMs = Math.max(0, (expiryClaims.exp + 35) * 1000 - Date.now());
  await delay(waitMs);
  const expired = await request(
    anon,
    expiryToken,
    `/rest/v1/rep_captures?id=eq.${ids.repA}&select=id`,
  );
  record(
    checks,
    "Expired Clerk token denied",
    expired.status === 401 ? "PASS" : roleReady ? "FAIL" : "BLOCKED",
    localEvidenceClass,
    {
      httpStatus: expired.status,
      count: expired.count,
      restoredCount: restored.count,
      waitedSeconds: Math.round(waitMs / 1000),
      detail: roleReady
        ? expired.code || "The expired token was not rejected."
        : "An expired role-less token follows the same anon path as a fresh role-less token. Expiry enforcement for role=authenticated was not proven.",
    },
  );
  revokeRoleGrant();
  execFileSync(
    "docker",
    ["exec", "-i", "supabase_db_vanta", "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    {
      input: `delete from public.athlete_profiles where id = '${ids.athleteA}';`,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  const roleRemoved = await request(anon, tokens.athleteA, "/rest/v1/athlete_profiles", {
    method: "POST",
    headers: { "content-type": "application/json", prefer: "return=representation" },
    body: JSON.stringify({ id: ids.athleteA, display_name: "Athlete A" }),
  });
  record(
    checks,
    "Role grant revocation",
    roleBefore.code === "athlete" && profileCreated.status === 201 && roleRemoved.status >= 400 && roleRemoved.status !== 409
      ? "PASS"
      : roleReady
        ? "FAIL"
        : "BLOCKED",
    localEvidenceClass,
    {
      beforeRole: roleBefore.code,
      beforeProfileStatus: profileCreated.status,
      afterStatus: roleRemoved.status,
      detail: "Athlete A created a profile, then the athlete role grant was removed and the same insert was denied.",
    },
  );
  record(checks, "Wrong issuer denied", "NOT RUN", "NOT RUN", {
    detail: "No second real Clerk issuer was available. A locally signed wrong-issuer token was not created. Invalid signature denial is covered separately.",
  });
  record(checks, "Authorized Vanta result reaches Athlete Houze", "BLOCKED", "BLOCKED", {
    detail: "No nonproduction ATHLETE_HOUZE_REPORT_URL or HMAC secret is configured. Production athletehouze.com was not called.",
  });
  record(checks, "Cross-family delivery, replay, and unauthorized sharing are denied", "NOT RUN", "NOT RUN", {
    detail: "The signed Houze delivery endpoint was not called.",
  });
  record(checks, "Hosted preview acceptance", "NOT RUN", "HOSTED PREVIEW", {
    detail: "No hosted preview exists. Hosted acceptance was not run.",
  });
  record(checks, "Simulated token acceptance", "NOT RUN", "SIMULATED", {
    detail: "No mock, template, or locally signed token was used.",
  });

  const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const status = checks.some((check) => check.status === "FAIL")
    ? "FAIL"
    : checks.some((check) => ["BLOCKED", "NOT RUN"].includes(check.status))
      ? "BLOCKED"
      : "PASS";
  const evidence = {
    status,
    checkedAt: new Date().toISOString(),
    commit: sha,
    environment: "local-supabase",
    previewIdentifier: null,
    hostedPreview: "NOT RUN",
    simulatedTokensUsed: false,
    productionReady: false,
    clerk: {
      environment: "development",
      issuerHost: tokenShape.issuerHost,
      sessionClaimAttempt: claimAttempt.summary,
      token: tokenShape,
    },
    checks,
  };
  const providerEvidence = {
    status,
    checkedAt: evidence.checkedAt,
    commit: sha,
    hostedPreview: {
      evidenceClass: "HOSTED PREVIEW",
      result: "NOT RUN",
      detail: "No hosted preview exists. Hosted acceptance was not run.",
    },
    simulated: {
      evidenceClass: "SIMULATED",
      result: "NOT RUN",
      detail: "No mock, template, or locally signed token was used.",
    },
    localWithRealClerkJwt: {
      evidenceClass: localEvidenceClass,
      result: status,
      clerkEnvironment: "development",
      issuerHost: tokenShape.issuerHost,
      roleClaim: tokenShape.role,
      checks: checks.filter((check) => check.evidenceClass === localEvidenceClass),
    },
    blocked: checks.filter((check) => check.evidenceClass === "BLOCKED"),
    notRun: checks.filter((check) => check.evidenceClass === "NOT RUN"),
  };
  assertClean(evidence, "evidence");
  assertClean(providerEvidence, "provider evidence");
  writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
  writeFileSync(providerEvidencePath, `${JSON.stringify(providerEvidence, null, 2)}\n`);
  console.log(JSON.stringify({ status, commit: sha, role: tokenShape.role, checks: checks.map(({ name, status: checkStatus }) => ({ name, status: checkStatus })) }, null, 2));
}

main().catch((error) => {
  const message = String(error?.message ?? error).replace(/sk_(test|live)_\S+/g, "[redacted]");
  console.error(message);
  process.exit(1);
});
