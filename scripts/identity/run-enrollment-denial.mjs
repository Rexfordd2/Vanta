import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const api = process.env.VANTA_LOCAL_SUPABASE_URL?.trim() || "http://127.0.0.1:54321";

function clerkSecret() {
  const file = process.env.VANTA_CLERK_DEVELOPMENT_ENV_FILE;
  const line = readFileSync(file, "utf8").split(/\r?\n/).find((entry) => entry.startsWith("CLERK_SECRET_KEY="));
  const value = line?.slice("CLERK_SECRET_KEY=".length).trim().replace(/^["']|["']$/g, "");
  if (!value?.startsWith("sk_test_")) throw new Error("Development sk_test_ key required.");
  return value;
}

async function tokenForAthlete() {
  const secret = clerkSecret();
  const listed = await fetch("https://api.clerk.com/v1/users?limit=100", {
    headers: { authorization: `Bearer ${secret}` },
  });
  const body = await listed.json();
  const users = Array.isArray(body) ? body : body.data ?? [];
  const user = users.find((entry) => entry.email_addresses?.[0]?.email_address === "vanta-accept-athlete-a+clerk_test@example.com");
  const session = await fetch("https://api.clerk.com/v1/sessions", {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify({ user_id: user.id }),
  });
  const created = await session.json();
  const issued = await fetch(`https://api.clerk.com/v1/sessions/${created.id}/tokens`, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: "{}",
  });
  const tokenBody = await issued.json();
  if (typeof tokenBody.jwt !== "string") throw new Error("No athlete session token.");
  return tokenBody.jwt;
}

async function main() {
  const status = execFileSync("supabase", ["status", "-o", "env"], { encoding: "utf8" });
  const anon = status.split(/\r?\n/).find((entry) => entry.startsWith("ANON_KEY="))?.slice("ANON_KEY=".length).replace(/^["']|["']$/g, "");
  const token = await tokenForAthlete();
  const response = await fetch(`${api}/rest/v1/rpc/consume_enrollment_invitation`, {
    method: "POST",
    headers: {
      apikey: anon,
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      p_invitation_id: "11111111-1111-4111-8111-111111111111",
      p_auth_user_id: "11111111-1111-4111-8111-111111111111",
      p_email: "vanta-accept-athlete-a+clerk_test@example.com",
    }),
  });
  const text = await response.text();
  const denied = response.status === 401 || response.status === 403 || response.status === 404;
  const evidence = {
    evidenceClass: "LOCAL AUTHENTICATION",
    enrollmentRpc: "consume_enrollment_invitation",
    browserRoleStatus: response.status,
    denied,
    liveCharge: false,
  };
  if (/eyJ|sk_test_/.test(JSON.stringify(evidence))) throw new Error("Enrollment evidence contained a secret.");
  writeFileSync("docs/identity-migration/local-enrollment-denial.json", `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify(evidence));
  if (!denied) {
    console.error(text.slice(0, 180));
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "enrollment check failed");
  process.exit(1);
});
