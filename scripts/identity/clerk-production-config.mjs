/**
 * Vanta production Clerk configuration on the shared Athlete Houze instance.
 *
 *   node scripts/identity/clerk-production-config.mjs --mode check-key
 *   node scripts/identity/clerk-production-config.mjs --mode claims --session-user <user_...>
 *   node scripts/identity/clerk-production-config.mjs --mode store-vercel --sha <sha>
 *   node scripts/identity/clerk-production-config.mjs --mode register-issuer --sha <sha>
 *
 * The dedicated Vanta secret is read from VANTA_CLERK_SECRET_KEY and is never printed. Only
 * fingerprints (first 10 hex characters of SHA-256) are shown. store-vercel also needs the
 * founder approval phrase for the checked-out SHA, and writes only the vanta project's Production
 * environment.
 */
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  approvalPhrase,
  approvedFrozenTarget,
  backend,
  census,
  POST_MIGRATION_HEAD,
  PRODUCTION_REF,
  stop,
} from "./clean-slate-reset.mjs";

export const CLERK_INSTANCE_ID = "ins_3HYmt6ZkQLTZKxfI33I50KzFc66";
export const CLERK_ISSUER = "https://clerk.athletehouze.com";
export const VANTA_APP_URL = "https://vanta.athletehouze.com";
export const VANTA_VERCEL_PROJECT = "prj_Qd449WdKWObCAZZlOScQgmzeIFGl";
export const ATHLETE_HOUZE_SECRET_FP = "cb156b2308";
export const PRODUCTION_PUBLISHABLE_FP = "92b58e1ab5";

export const fingerprint = (value) => createHash("sha256").update(value).digest("hex").slice(0, 10);

export function productionPublishableKey() {
  const host = new URL(CLERK_ISSUER).host;
  return `pk_live_${Buffer.from(`${host}$`).toString("base64").replace(/=+$/, "")}`;
}

export function productionClerkEnv(secret) {
  if (!String(secret).startsWith("sk_live_")) throw new Error("a live secret key is required");
  if (fingerprint(secret) === ATHLETE_HOUZE_SECRET_FP) throw new Error("the Athlete Houze key must not be reused");
  return [
    { key: "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", value: productionPublishableKey(), sensitive: false },
    { key: "CLERK_SECRET_KEY", value: secret, sensitive: true },
    { key: "CLERK_ISSUER_DOMAIN", value: new URL(CLERK_ISSUER).host, sensitive: false },
    { key: "NEXT_PUBLIC_APP_URL", value: VANTA_APP_URL, sensitive: false },
  ];
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index].startsWith("--")) args[argv[index].slice(2)] = argv[index + 1];
  }
  return args;
}

async function clerk(secret, path, init = {}) {
  const response = await fetch(`https://api.clerk.com${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

async function checkKey(secret) {
  if (!secret.startsWith("sk_live_")) stop("VANTA_CLERK_SECRET_KEY is not a live secret key");
  const instance = await clerk(secret, "/v1/instance");
  const result = {
    instance: instance.body?.id ?? null,
    environment: instance.body?.environment_type ?? null,
    secret_fp: fingerprint(secret),
    dedicated: fingerprint(secret) !== ATHLETE_HOUZE_SECRET_FP,
    publishable_fp: fingerprint(productionPublishableKey()),
  };
  console.log(JSON.stringify(result));
  if (result.instance !== CLERK_INSTANCE_ID || result.environment !== "production") stop("key is not for the shared production instance");
  if (!result.dedicated) stop("this is the Athlete Houze key, not a dedicated Vanta key");
  if (result.publishable_fp !== PRODUCTION_PUBLISHABLE_FP) stop("publishable key does not match the production instance");
}

async function checkClaims(secret, userId) {
  if (!/^user_[A-Za-z0-9]+$/.test(userId ?? "")) stop("--session-user must be a Clerk user ID");
  const sessions = await clerk(secret, `/v1/sessions?user_id=${userId}&status=active`);
  const active = Array.isArray(sessions.body) ? sessions.body : sessions.body?.data ?? [];
  if (active.length === 0) stop("that user has no active session; sign it in once first");
  const minted = await clerk(secret, `/v1/sessions/${active[0].id}/tokens`, { method: "POST", body: "{}" });
  if (!minted.body?.jwt) stop(`token mint returned ${minted.status}`);
  const claims = JSON.parse(Buffer.from(minted.body.jwt.split(".")[1], "base64url").toString("utf8"));
  console.log(JSON.stringify({ claim_names: Object.keys(claims).sort(), role: claims.role ?? null, iss: claims.iss }));
  if (claims.iss !== CLERK_ISSUER) stop("issuer differs");
  if (claims.role !== "authenticated") stop("session tokens do not carry role=authenticated");
  console.log("VERIFIED role claim");
}

function vercel(args, input) {
  const result = spawnSync("npx", ["vercel", ...args], { input, encoding: "utf8", shell: process.platform === "win32" });
  return result.status === 0;
}

async function storeVercel(secret, args) {
  const sha = args.sha ?? "";
  const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  if (!/^[0-9a-f]{40}$/.test(sha) || head !== sha) stop("approved SHA is not checked out");
  if (process.env.VANTA_CUTOVER_APPROVAL !== approvalPhrase(sha)) stop("founder approval phrase missing or different");
  const link = JSON.parse(readFileSync(".vercel/project.json", "utf8"));
  if (link.projectId !== VANTA_VERCEL_PROJECT) stop("checkout is not linked to the vanta Vercel project");
  await checkKey(secret);
  for (const item of productionClerkEnv(secret)) {
    const flags = ["env", "add", item.key, "production", "--force", ...(item.sensitive ? ["--sensitive"] : [])];
    if (!vercel(flags, item.value)) stop(`could not store ${item.key}`);
    console.log(`stored ${item.key}${item.sensitive ? " (sensitive)" : ""}`);
  }
  vercel(["env", "rm", "SUPABASE_JWT_SECRET", "production", "--yes"], "");
  console.log("removed SUPABASE_JWT_SECRET from Production if present");
}

async function supabaseThirdPartyAuth(token, init = {}) {
  const response = await fetch(`https://api.supabase.com/v1/projects/${PRODUCTION_REF}/config/auth/third-party-auth`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  });
  if (!response.ok) stop(`third-party auth ${init.method ?? "GET"} returned ${response.status}`);
  return response.json();
}

async function registerIssuer(args) {
  const db = backend("production");
  await approvedFrozenTarget(db, args);
  const state = await census(db);
  if (state.migration_head !== POST_MIGRATION_HEAD || !state.identity_schema) stop("Clerk schema is not applied");
  const issuers = await db.query("select issuer, environment from vanta_identity.allowed_issuers");
  if (issuers.some((row) => row.issuer !== CLERK_ISSUER || row.environment !== "production")) stop("an unexpected issuer is allowed");
  const providers = await supabaseThirdPartyAuth(db.token);
  if (providers.some((item) => item.oidc_issuer_url !== CLERK_ISSUER)) stop("an unexpected third-party auth provider is registered");

  if (issuers.length === 0) {
    const insert = await db.run(
      `insert into vanta_identity.allowed_issuers (issuer, environment) values ('${CLERK_ISSUER}', 'production') on conflict (issuer) do nothing`,
    );
    if (!insert.ok) stop("issuer insert failed");
  }
  if (providers.length === 0) {
    await supabaseThirdPartyAuth(db.token, { method: "POST", body: JSON.stringify({ oidc_issuer_url: CLERK_ISSUER }) });
  }

  const finalIssuers = await db.query("select issuer, environment from vanta_identity.allowed_issuers");
  const finalProviders = await supabaseThirdPartyAuth(db.token);
  const summary = {
    allowed_issuers: finalIssuers.map((row) => `${row.issuer}:${row.environment}`),
    providers: finalProviders.map((item) => ({ type: item.type, issuer: item.oidc_issuer_url, resolved_jwks: Boolean(item.resolved_jwks) })),
  };
  console.log(JSON.stringify(summary));
  if (finalIssuers.length !== 1 || finalProviders.length !== 1 || !finalProviders[0].resolved_jwks) stop("issuer registration is incomplete");
  console.log("VERIFIED production issuer");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const secret = (process.env.VANTA_CLERK_SECRET_KEY ?? "").trim();
  if (args.mode === "check-key") return checkKey(secret);
  if (args.mode === "claims") return checkClaims(secret, args["session-user"]);
  if (args.mode === "store-vercel") return storeVercel(secret, args);
  if (args.mode === "register-issuer") return registerIssuer(args);
  stop("mode must be check-key, claims, store-vercel, or register-issuer");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.log(`STOP ${error.message}`);
    process.exit(2);
  });
}

