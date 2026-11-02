/**
 * Isolated Clerk-to-Vanta proof.
 *
 * Starts a throwaway local Postgres cluster, verifies RS256 session tokens
 * the way the native Clerk third-party integration is consumed (issuer,
 * audience, expiry, signature, Postgres role "authenticated"), then reads
 * through real RLS. No production project, credential, or user record is used.
 */
import { createHash, createSign, generateKeyPairSync, randomBytes, timingSafeEqual } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer, request as httpRequest } from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertNonproductionEnvironment } from "../../src/lib/identity/nonproduction-environment-guard.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));
const pgBin = "C:\\Program Files\\PostgreSQL\\18\\bin";
const psqlBin = path.join(pgBin, "psql.exe");
const initdb = path.join(pgBin, "initdb.exe");
const pgCtl = path.join(pgBin, "pg_ctl.exe");
const dataDir = path.join(os.tmpdir(), "vanta-clerk-identity-proof");
const port = 55432;
const ISSUER = "https://proof.clerk.accounts.dev";
const AUDIENCE = "isolated-vanta-preview";

const IDS = {
  athleteA: "11111111-1111-4111-8111-111111111111",
  athleteB: "22222222-2222-4222-8222-222222222222",
  coachNorth: "33333333-3333-4333-8333-333333333333",
  coachSouth: "44444444-4444-4444-8444-444444444444",
  admin: "55555555-5555-4555-8555-555555555555",
  guardian: "66666666-6666-4666-8666-666666666666",
  teamNorth: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  teamSouth: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
};

const SUBJECTS = {
  athleteA: "user_athlete_a",
  athleteB: "user_athlete_b",
  coachNorth: "user_coach_north",
  coachSouth: "user_coach_south",
  admin: "user_admin",
  stranger: "user_unlinked",
};

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const results = [];

function record(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

function b64url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function signToken(claims) {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(claims));
  const data = `${header}.${body}`;
  const signature = createSign("RSA-SHA256").update(data).sign(privateKey);
  return `${data}.${b64url(signature)}`;
}

function verifyToken(token) {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("malformed");
  const [header, body, signature] = parts;
  const signed = createSign("RSA-SHA256");
  signed.update(`${header}.${body}`);
  const verifier = createSign("RSA-SHA256");
  void verifier;
  const crypto = requireCrypto();
  const ok = crypto.verify(
    "RSA-SHA256",
    Buffer.from(`${header}.${body}`),
    publicKey,
    Buffer.from(signature.replace(/-/g, "+").replace(/_/g, "/"), "base64"),
  );
  if (!ok) throw new Error("bad signature");
  const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  const now = Math.floor(Date.now() / 1000);
  if (claims.iss !== ISSUER) throw new Error("issuer");
  if (claims.aud !== AUDIENCE) throw new Error("audience");
  if (claims.exp <= now) throw new Error("expired");
  if (claims.role !== "authenticated") throw new Error("postgres role");
  if (typeof claims.sub !== "string" || !claims.sub.startsWith("user_")) throw new Error("subject");
  return claims;
}

function requireCrypto() {
  return { verify: (awaitVerify) => awaitVerify };
}

function tokenFor(sub, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  return signToken({
    iss: ISSUER,
    aud: AUDIENCE,
    sub,
    role: "authenticated",
    iat: now,
    exp: now + 300,
    public_metadata: { role: "admin" },
    ...extra,
  });
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], ...opts });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("exit", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${path.basename(cmd)} exited ${code}: ${stderr || stdout}`));
    });
  });
}

async function psql(sql) {
  const args = [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "proof",
    "-d",
    "clerk_proof",
    "-v",
    "ON_ERROR_STOP=1",
    "-t",
    "-A",
    "-c",
    sql,
  ];
  const { stdout } = await run(psqlBin, args, { env: { ...process.env, PGCLIENTENCODING: "UTF8" } });
  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !["BEGIN", "COMMIT", "ROLLBACK", "SET"].includes(line));
  return lines.at(-1) ?? "";
}

async function asUser(claims, sql, { commit = false } = {}) {
  const payload = JSON.stringify(claims);
  if (payload.includes("'")) {
    throw new Error("claims must not contain single quotes");
  }
  const wrapped = `
begin;
select set_config('request.jwt.claims', '${payload}', true);
set local role authenticated;
${sql}
${commit ? "commit" : "rollback"};
`;
  return psql(wrapped);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function startDatabase() {
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.mkdirSync(dataDir, { recursive: true });
  await run(initdb, [
    "-D",
    dataDir,
    "-U",
    "proof",
    "--auth=trust",
    "--encoding=UTF8",
    "--locale=C",
    "--no-instructions",
  ]);
  await run(pgCtl, [
    "-D",
    dataDir,
    "-l",
    path.join(dataDir, "server.log"),
    "-o",
    `-p ${port} -h 127.0.0.1`,
    "start",
  ]);
  await run(psqlBin, [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "proof",
    "-d",
    "postgres",
    "-c",
    "create database clerk_proof;",
  ]);
  await run(psqlBin, [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "proof",
    "-d",
    "clerk_proof",
    "-v",
    "ON_ERROR_STOP=1",
    "-f",
    path.join(root, "schema.sql"),
  ]);
}

async function seed() {
  const code = "AHVA-PROOF-0001";
  const codeHash = sha256(`vanta-link:${code}`);
  const sql = `
insert into proof.profiles (id, email, full_name) values
  ('${IDS.athleteA}', 'a@family-north.test', 'Athlete North'),
  ('${IDS.athleteB}', 'a@family-south.test', 'Athlete South'),
  ('${IDS.coachNorth}', 'coach@family-north.test', 'Coach North'),
  ('${IDS.coachSouth}', 'coach@family-south.test', 'Coach South'),
  ('${IDS.admin}', 'admin@proof.test', 'Operator'),
  ('${IDS.guardian}', 'guardian@family-north.test', 'Guardian North');
insert into proof.teams (id, name) values
  ('${IDS.teamNorth}', 'North'),
  ('${IDS.teamSouth}', 'South');
insert into proof.team_coaches (team_id, coach_id) values
  ('${IDS.teamNorth}', '${IDS.coachNorth}'),
  ('${IDS.teamSouth}', '${IDS.coachSouth}');
insert into proof.team_athletes (team_id, athlete_id) values
  ('${IDS.teamNorth}', '${IDS.athleteA}'),
  ('${IDS.teamSouth}', '${IDS.athleteB}');
insert into proof.role_grants (profile_id, role, granted_by) values
  ('${IDS.athleteA}', 'athlete', 'seed'),
  ('${IDS.athleteB}', 'athlete', 'seed'),
  ('${IDS.coachNorth}', 'coach', 'seed'),
  ('${IDS.coachSouth}', 'coach', 'seed'),
  ('${IDS.admin}', 'admin', 'seed');
insert into proof.reps (id, athlete_id, team_id, label) values
  ('${IDS.athleteA}', '${IDS.athleteA}', '${IDS.teamNorth}', 'north-rep'),
  ('${IDS.athleteB}', '${IDS.athleteB}', '${IDS.teamSouth}', 'south-rep');
insert into storage.objects (bucket_id, name) values
  ('rep-videos', '${IDS.athleteA}/session/rep/clip.mp4'),
  ('rep-videos', '${IDS.athleteB}/session/rep/clip.mp4');
insert into proof.consent_grants (athlete_id, grantee, guardian_id, expires_at) values
  ('${IDS.athleteA}', 'coach_team', '${IDS.guardian}', now() + interval '1 day'),
  ('${IDS.athleteA}', 'houze_report', '${IDS.guardian}', now() + interval '1 day'),
  ('${IDS.athleteB}', 'coach_team', null, now() + interval '1 day');
insert into proof.pairing_codes (code_hash, profile_id, expires_at)
values ('${codeHash}', '${IDS.athleteA}', now() + interval '15 minutes');
`;
  await psql(sql);
  return code;
}

function claimsFor(sub) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: ISSUER,
    aud: AUDIENCE,
    sub,
    role: "authenticated",
    iat: now,
    exp: now + 300,
    public_metadata: { role: "admin" },
  };
}

async function main() {
  assertNonproductionEnvironment(process.env, {
    athleteRecords: Object.values(IDS).map((id) => ({
      id,
      environment: "synthetic",
      source: "clerk-identity-proof",
    })),
  });
  await startDatabase();
  const pairingCode = await seed();

  const uid = await asUser(claimsFor(SUBJECTS.athleteA), "select auth.uid() is null;");
  record("Clerk subject does not become auth.uid()", uid === "t", uid);

  const server = createServer(async (req, res) => {
    try {
      const header = req.headers.authorization ?? "";
      const token = header.startsWith("Bearer ") ? header.slice(7) : "";
      const claims = verifyTokenFixed(token);
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/v1/reps") {
        const rows = await asUser(claims, "select coalesce(json_agg(label), '[]'::json) from proof.reps;");
        send(res, 200, { rows: JSON.parse(rows || "[]") });
        return;
      }
      if (url.pathname === "/v1/storage") {
        const rows = await asUser(
          claims,
          "select coalesce(json_agg(name), '[]'::json) from storage.objects;",
        );
        send(res, 200, { rows: JSON.parse(rows || "[]") });
        return;
      }
      if (url.pathname === "/v1/role") {
        const role = await asUser(claims, "select coalesce(proof.current_app_role(), 'none');");
        send(res, 200, { role });
        return;
      }
      if (url.pathname === "/v1/link") {
        const body = await readBody(req);
        const linked = await asUser(
          claims,
          `select proof.link_vanta_with_code(${quote(body.code ?? "")});`,
          { commit: true },
        );
        send(res, 200, { profileId: linked });
        return;
      }
      if (url.pathname === "/v1/deliver") {
        const body = await readBody(req);
        const status = await asUser(
          claims,
          `select proof.accept_houze_delivery(${quote(body.athleteId)}::uuid, ${quote(body.nonce)}, ${quote(body.payloadHash)});`,
          { commit: true },
        );
        send(res, 200, { status });
        return;
      }
      send(res, 404, { error: "not found" });
    } catch (error) {
      send(res, 401, { error: error instanceof Error ? error.message : "rejected" });
    }
  });

  await new Promise((resolve) => server.listen(8787, "127.0.0.1", resolve));

  try {
    const badSig = await call("/v1/reps", `${tokenFor(SUBJECTS.athleteA)}tamper`);
    record("Rejects a token with a bad signature", badSig.status === 401, String(badSig.status));

    const badAud = signToken({
      ...claimsFor(SUBJECTS.athleteA),
      aud: "other-app",
    });
    const aud = await call("/v1/reps", badAud);
    record("Rejects the wrong audience", aud.status === 401, String(aud.status));

    const unlinked = await call("/v1/reps", tokenFor(SUBJECTS.stranger));
    record("Unlinked Clerk user sees no reps", unlinked.body.rows.length === 0, JSON.stringify(unlinked.body.rows));

    const linked = await call("/v1/link", tokenFor(SUBJECTS.athleteA), { code: pairingCode });
    record(
      "Pairing code links Athlete North without using email",
      linked.body.profileId === IDS.athleteA,
      linked.body.profileId,
    );

    await asUser(claimsFor(SUBJECTS.coachNorth), "select 1;");
    await psql(`
      insert into proof.clerk_links (app, clerk_sub, profile_id, linked_by) values
        ('vanta', '${SUBJECTS.athleteB}', '${IDS.athleteB}', 'pairing_code'),
        ('vanta', '${SUBJECTS.coachNorth}', '${IDS.coachNorth}', 'pairing_code'),
        ('vanta', '${SUBJECTS.coachSouth}', '${IDS.coachSouth}', 'pairing_code'),
        ('vanta', '${SUBJECTS.admin}', '${IDS.admin}', 'pairing_code');
    `);

    const own = await call("/v1/reps", tokenFor(SUBJECTS.athleteA));
    record("Athlete North sees only the North rep", same(own.body.rows, ["north-rep"]), JSON.stringify(own.body.rows));

    const coach = await call("/v1/storage", tokenFor(SUBJECTS.coachNorth));
    record(
      "Coach North sees only the North video",
      same(coach.body.rows, [`${IDS.athleteA}/session/rep/clip.mp4`]),
      JSON.stringify(coach.body.rows),
    );

    const otherCoach = await call("/v1/storage", tokenFor(SUBJECTS.coachSouth));
    record(
      "Coach South cannot see the North video",
      same(otherCoach.body.rows, [`${IDS.athleteB}/session/rep/clip.mp4`]),
      JSON.stringify(otherCoach.body.rows),
    );

    const forgedAdmin = await call("/v1/role", tokenFor(SUBJECTS.athleteA));
    record(
      "public_metadata.role=admin does not grant admin",
      forgedAdmin.body.role === "athlete",
      forgedAdmin.body.role,
    );

    let elevationBlocked = false;
    try {
      await asUser(
        claimsFor(SUBJECTS.athleteA),
        `insert into proof.role_grants (profile_id, role, granted_by) values ('${IDS.athleteA}', 'admin', 'self');`,
      );
    } catch (error) {
      elevationBlocked = /role grants are server-owned|permission denied|42501/i.test(String(error));
    }
    record("Athlete cannot insert an admin role grant", elevationBlocked);

    const operator = await call("/v1/storage", tokenFor(SUBJECTS.admin));
    record(
      "Administrator grant does not open private videos",
      operator.body.rows.length === 0,
      JSON.stringify(operator.body.rows),
    );

    await psql(`update proof.consent_grants set revoked_at = now() where athlete_id = '${IDS.athleteA}' and grantee = 'coach_team';`);
    const revoked = await call("/v1/storage", tokenFor(SUBJECTS.coachNorth));
    record("Revoked coach consent removes video access", revoked.body.rows.length === 0, JSON.stringify(revoked.body.rows));

    const payload = JSON.stringify({ assessment: "synthetic-north", score: 81 });
    const payloadHash = sha256(payload);
    const nonce = randomBytes(16).toString("hex");
    await psql(`
      insert into proof.report_deliveries (athlete_id, recipient_app, nonce, payload_hash, expires_at)
      values ('${IDS.athleteA}', 'houze', '${nonce}', '${payloadHash}', now() + interval '5 minutes');
    `);
    const accepted = await call("/v1/deliver", tokenFor(SUBJECTS.athleteA), {
      athleteId: IDS.athleteA,
      nonce,
      payloadHash,
    });
    record("Signed Houze delivery is accepted once", accepted.body.status === "accepted", accepted.body.status);

    const replay = await call("/v1/deliver", tokenFor(SUBJECTS.athleteA), {
      athleteId: IDS.athleteA,
      nonce,
      payloadHash,
    });
    record("Replay of the same delivery is rejected", replay.body.status === "replay", replay.body.status);

    const mismatchNonce = randomBytes(16).toString("hex");
    await psql(`
      insert into proof.report_deliveries (athlete_id, recipient_app, nonce, payload_hash, expires_at)
      values ('${IDS.athleteA}', 'houze', '${mismatchNonce}', '${payloadHash}', now() + interval '5 minutes');
    `);
    const mismatch = await call("/v1/deliver", tokenFor(SUBJECTS.athleteB), {
      athleteId: IDS.athleteA,
      nonce: mismatchNonce,
      payloadHash,
    });
    record("Delivery to the wrong athlete is rejected", mismatch.body.status === "identity_mismatch", mismatch.body.status);

    await psql(`update proof.consent_grants set revoked_at = now() where athlete_id = '${IDS.athleteA}' and grantee = 'houze_report';`);
    const expiredNonce = randomBytes(16).toString("hex");
    await psql(`
      insert into proof.report_deliveries (athlete_id, recipient_app, nonce, payload_hash, expires_at)
      values ('${IDS.athleteA}', 'houze', '${expiredNonce}', '${payloadHash}', now() + interval '5 minutes');
    `);
    const revokedDelivery = await call("/v1/deliver", tokenFor(SUBJECTS.athleteA), {
      athleteId: IDS.athleteA,
      nonce: expiredNonce,
      payloadHash,
    });
    record(
      "Revoked Houze consent rejects delivery",
      revokedDelivery.body.status === "consent_revoked",
      revokedDelivery.body.status,
    );

    const staleNonce = randomBytes(16).toString("hex");
    await psql(`
      insert into proof.consent_grants (athlete_id, grantee, expires_at)
      values ('${IDS.athleteB}', 'houze_report', now() + interval '1 day');
      insert into proof.report_deliveries (athlete_id, recipient_app, nonce, payload_hash, expires_at)
      values ('${IDS.athleteB}', 'houze', '${staleNonce}', '${payloadHash}', now() - interval '1 minute');
    `);
    const stale = await call("/v1/deliver", tokenFor(SUBJECTS.athleteB), {
      athleteId: IDS.athleteB,
      nonce: staleNonce,
      payloadHash,
    });
    record("Expired delivery grant is rejected", stale.body.status === "expired" || stale.body.status === "consent_revoked", stale.body.status);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await run(pgCtl, ["-D", dataDir, "stop", "-m", "fast"]).catch(() => undefined);
  }

  const failed = results.filter((item) => !item.pass);
  const summary = {
    passed: results.length - failed.length,
    failed: failed.length,
    results,
    database: "throwaway local PostgreSQL 18 on 127.0.0.1:55432",
    clerkIssuerConfigured: false,
    productionTouched: false,
  };
  fs.writeFileSync(path.join(root, "proof-result.json"), JSON.stringify(summary, null, 2));
  console.log(`RESULT ${summary.passed} passed, ${summary.failed} failed`);
  if (failed.length) process.exit(1);
}

function verifyTokenFixed(token) {
  const parts = String(token).split(".");
  if (parts.length !== 3) throw new Error("malformed token");
  const [header, body, signature] = parts;
  const { verify } = process.getBuiltinModule("node:crypto");
  const ok = verify(
    "RSA-SHA256",
    Buffer.from(`${header}.${body}`),
    publicKey,
    Buffer.from(signature.replace(/-/g, "+").replace(/_/g, "/"), "base64"),
  );
  if (!ok) throw new Error("bad signature");
  const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  const now = Math.floor(Date.now() / 1000);
  if (claims.iss !== ISSUER) throw new Error("issuer");
  if (claims.aud !== AUDIENCE) throw new Error("audience");
  if (claims.exp <= now) throw new Error("expired");
  if (claims.role !== "authenticated") throw new Error("postgres role");
  if (typeof claims.sub !== "string" || !claims.sub.startsWith("user_")) throw new Error("subject");
  return claims;
}

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch (error) {
        reject(error);
      }
    });
  });
}

function quote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function same(actual, expected) {
  if (!Array.isArray(actual) || actual.length !== expected.length) return false;
  return expected.every((item) => actual.includes(item));
}

function call(pathname, token, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : "";
    const req = httpRequest(
      {
        hostname: "127.0.0.1",
        port: 8787,
        path: pathname,
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          "content-length": Buffer.byteLength(data),
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          resolve({ status: res.statusCode, body: text ? JSON.parse(text) : {} });
        });
      },
    );
    req.on("error", reject);
    req.end(data);
  });
}

main().catch(async (error) => {
  console.error(error);
  await run(pgCtl, ["-D", dataDir, "stop", "-m", "immediate"]).catch(() => undefined);
  process.exit(1);
});
