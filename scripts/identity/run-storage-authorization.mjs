import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const api = process.env.VANTA_LOCAL_SUPABASE_URL?.trim() || "http://127.0.0.1:54321";
const issuer = "https://outgoing-mite-62.clerk.accounts.dev";
const accounts = {
  athleteA: "vanta-accept-athlete-a+clerk_test@example.com",
  athleteB: "vanta-accept-athlete-b+clerk_test@example.com",
  coachA: "vanta-accept-coach-a+clerk_test@example.com",
  coachB: "vanta-accept-coach-b+clerk_test@example.com",
  admin: "vanta-accept-admin+clerk_test@example.com",
};

function clerkSecret() {
  const file = process.env.VANTA_CLERK_DEVELOPMENT_ENV_FILE;
  if (!file) throw new Error("Set VANTA_CLERK_DEVELOPMENT_ENV_FILE.");
  const line = readFileSync(file, "utf8").split(/\r?\n/).find((entry) => entry.startsWith("CLERK_SECRET_KEY="));
  const value = line?.slice("CLERK_SECRET_KEY=".length).trim().replace(/^["']|["']$/g, "");
  if (!value?.startsWith("sk_test_")) throw new Error("Development sk_test_ key required.");
  return value;
}

function anonKey() {
  const status = execFileSync("supabase", ["status", "-o", "env"], { encoding: "utf8" });
  const line = status.split(/\r?\n/).find((entry) => entry.startsWith("ANON_KEY="));
  const value = line?.slice("ANON_KEY=".length).trim().replace(/^["']|["']$/g, "");
  if (!value) throw new Error("Local anon key missing.");
  return value;
}

async function clerk(secret, path, init = {}) {
  const response = await fetch(`https://api.clerk.com${path}`, {
    ...init,
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json", ...(init.headers ?? {}) },
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}

async function userId(secret, email) {
  const listed = await clerk(secret, "/v1/users?limit=100");
  const users = Array.isArray(listed.body) ? listed.body : listed.body?.data ?? [];
  const match = users.find((user) => user.email_addresses?.[0]?.email_address === email);
  if (!match?.id) throw new Error(`Synthetic user was not found for ${email.split("@")[0]}.`);
  return match.id;
}

async function sessionToken(secret, id) {
  const session = await clerk(secret, "/v1/sessions", { method: "POST", body: JSON.stringify({ user_id: id }) });
  const token = await clerk(secret, `/v1/sessions/${session.body.id}/tokens`, { method: "POST", body: JSON.stringify({}) });
  if (typeof token.body?.jwt !== "string") throw new Error("Clerk did not issue a session token.");
  return token.body.jwt;
}

async function objectRequest(anon, token, path, init = {}) {
  const headers = { apikey: anon, ...(init.headers ?? {}) };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${api}${path}`, { ...init, headers });
  const bytes = Buffer.from(await response.arrayBuffer());
  return { status: response.status, bytes: bytes.length, code: response.headers.get("x-error-code") ?? bytes.subarray(0, 80).toString("utf8") };
}

async function main() {
  const fixture = JSON.parse(readFileSync("docs/identity-migration/local-browser-fixtures.json", "utf8"));
  const path = `/storage/v1/object/rep-videos/${fixture.videoPath}`;
  const secret = clerkSecret();
  const anon = anonKey();
  const tokens = {};
  for (const [name, email] of Object.entries(accounts)) {
    tokens[name] = await sessionToken(secret, await userId(secret, email));
  }
  const owner = await objectRequest(anon, tokens.athleteA, path);
  if (owner.status !== 200 || owner.bytes < 8) {
    throw new Error(`Owner could not read the known object (${owner.status}, ${owner.bytes} bytes).`);
  }
  const athleteB = await objectRequest(anon, tokens.athleteB, path);
  const coachB = await objectRequest(anon, tokens.coachB, path);
  const coachA = await objectRequest(anon, tokens.coachA, path);
  const admin = await objectRequest(anon, tokens.admin, path);
  const signed = await fetch(`${api}/storage/v1/object/sign/rep-videos/${fixture.videoPath}`, {
    method: "POST",
    headers: { apikey: anon, authorization: `Bearer ${tokens.athleteA}`, "content-type": "application/json" },
    body: JSON.stringify({ expiresIn: 120 }),
  });
  const signedBody = await signed.json().catch(() => null);
  const signedUrl = signedBody?.signedURL ? `${api}/storage/v1${signedBody.signedURL}` : null;
  const signedRead = signedUrl ? await fetch(signedUrl) : null;
  execFileSync("docker", ["exec", "-i", "supabase_db_vanta", "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"], {
    input: `update vanta_identity.clerk_links set revoked_at = timezone('utc', now()) where profile_id = '${fixture.athleteA}';`,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const revoked = await objectRequest(anon, tokens.athleteA, path);
  const signedAfter = signedUrl ? await fetch(signedUrl) : null;
  const evidence = {
    evidenceClass: "LOCAL STORAGE",
    objectExisted: true,
    ownerStatus: owner.status,
    ownerBytes: owner.bytes,
    athleteBStatus: athleteB.status,
    coachBStatus: coachB.status,
    coachAStatus: coachA.status,
    administratorStatus: admin.status,
    administratorPolicy: "Private rep-videos are readable by the owning profile or an assigned coach. Administrator is not a storage reader.",
    signedUrlStatus: signed.status,
    signedReadStatus: signedRead?.status ?? null,
    revokedAuthenticatedStatus: revoked.status,
    signedUrlAfterRevokeStatus: signedAfter?.status ?? null,
    signedUrlLimitation: "A signed URL is an independent bearer. Revoking the Clerk link blocks new authenticated reads. It does not by itself invalidate a URL that was already minted until that URL expires.",
    issuer: issuer,
  };
  const serialized = JSON.stringify(evidence);
  if (/eyJ|sk_test_|sk_live_/.test(serialized)) throw new Error("Storage evidence contained a secret.");
  writeFileSync("docs/identity-migration/local-storage-authorization.json", `${JSON.stringify(evidence, null, 2)}\n`);
  const denied = athleteB.status !== 200 && coachB.status !== 200 && admin.status !== 200 && revoked.status !== 200;
  const coachAllowed = coachA.status === 200;
  console.log(JSON.stringify({ status: denied && coachAllowed ? "PASS" : "FAIL", ...evidence }));
  if (!denied || !coachAllowed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "storage authorization failed");
  process.exit(1);
});
