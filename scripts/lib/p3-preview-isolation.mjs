/**
 * P3 Vanta Preview isolation contract.
 *
 * Separate from `release-preflight`: that module pins the production
 * Supabase project, which is exactly what an isolated P3 preview must not
 * use. Used by `scripts/p3-preview-preflight.mjs` and covered by
 * `src/tests/p3-preview-isolation.test.ts`.
 *
 * Every function returns failure names only. Keys, secrets, and URLs with
 * credentials are never interpolated.
 */
import { createHash } from "node:crypto";

export const P3_SOURCE_BRANCH = "cursor/p3-authenticated-acceptance-b303";
export const P3_VERCEL_TEAM_SLUG = "athleteledger";

/** Supabase projects P3 must never read, migrate, seed, or reuse. */
export const P3_FROZEN_SUPABASE_REFS = Object.freeze({
  puwjpnmlfwaxtrjtxxsj: "Vanta production",
  juyggnkcwfwdbhguzdgn: "GameSpeed production",
});

export const P3_SUPABASE_KEY_PROVENANCE = "copied_from_named_p3_project";
export const P3_HMAC_PROVENANCE = "generated_fresh_for_p3_preview";
/** Both apps' isolation must be approved before reporting may leave `off`. */
export const P3_REPORTING_APPROVAL = "houze_and_vanta_isolation_approved";

const MIN_HMAC_LENGTH = 32;
const PRODUCTION_HOUZE_HOSTS = new Set(["athletehouze.com", "www.athletehouze.com"]);
const LEGACY_HOUZE_PREVIEW_HOSTS = new Set([
  "beta.athletehouze.com",
  "athlete-houze-football-beta-preview.athlete-houze.workers.dev",
]);
const VANTA_BETA_ALIAS_HOST = "vanta-beta.vercel.app";

function refusal(detail) {
  return `P3 refused: ${detail}`;
}

/** @param {string | undefined} raw */
export function supabaseRefFromUrl(raw) {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:") return null;
    const match = /^([a-z0-9]{20})\.supabase\.co$/.exec(url.hostname.toLowerCase());
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

/**
 * Claims of a legacy Supabase JWT key, decoded without verification.
 * Returns null for the newer opaque `sb_publishable_` / `sb_secret_` keys.
 * @param {string | undefined} key
 * @returns {{ ref?: unknown, role?: unknown } | null}
 */
export function supabaseJwtClaims(key) {
  const parts = key?.trim().split(".") ?? [];
  if (parts.length !== 3 || !parts[0].startsWith("eyJ")) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return claims && typeof claims === "object" ? claims : null;
  } catch {
    return null;
  }
}

/** @param {string} secret */
export function p3SecretFingerprint(secret) {
  return createHash("sha256").update(secret.trim()).digest("hex").slice(0, 12);
}

/** @param {string | undefined} raw */
function httpsOriginHost(raw) {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash) return null;
    return url.hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** @param {string} host @param {string} project */
function isTeamPreviewHost(host, project) {
  return host.startsWith(`${project}-`) && host.endsWith(`-${P3_VERCEL_TEAM_SLUG}.vercel.app`);
}

/**
 * @param {string} label
 * @param {string | undefined} key
 * @param {string} expectedRole
 * @param {string | null} urlRef
 * @param {Record<string, string | undefined>} env
 */
function supabaseKeyFailures(label, key, expectedRole, urlRef, env) {
  if (!key?.trim()) return [refusal(`${label} is missing.`)];
  const claims = supabaseJwtClaims(key);
  if (!claims) {
    return env.P3_SUPABASE_KEY_PROVENANCE?.trim() === P3_SUPABASE_KEY_PROVENANCE
      ? []
      : [refusal(`${label} is opaque; set P3_SUPABASE_KEY_PROVENANCE=${P3_SUPABASE_KEY_PROVENANCE} after copying it from the named P3 project.`)];
  }
  const failures = [];
  if (typeof claims.ref === "string" && claims.ref in P3_FROZEN_SUPABASE_REFS) {
    failures.push(refusal(`${label} belongs to a frozen Supabase project.`));
  }
  if (!urlRef || claims.ref !== urlRef) {
    failures.push(refusal(`${label} belongs to a different project than NEXT_PUBLIC_SUPABASE_URL.`));
  }
  if (claims.role !== expectedRole) {
    failures.push(refusal(`${label} does not carry role ${expectedRole}.`));
  }
  return failures;
}

/**
 * @param {string | undefined} raw
 * @returns {string[]}
 */
function houzeReportUrlFailures(raw) {
  if (!raw?.trim()) return [];
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    return [refusal("ATHLETE_HOUZE_REPORT_URL is not a URL.")];
  }
  const host = url.hostname.toLowerCase();
  if (PRODUCTION_HOUZE_HOSTS.has(host)) return [refusal("ATHLETE_HOUZE_REPORT_URL points at production Athlete Houze.")];
  if (LEGACY_HOUZE_PREVIEW_HOSTS.has(host)) return [refusal("ATHLETE_HOUZE_REPORT_URL points at the legacy football-beta preview.")];
  const failures = [];
  if (url.protocol !== "https:") failures.push(refusal("ATHLETE_HOUZE_REPORT_URL must be https."));
  if (!isTeamPreviewHost(host, "athlete-houze")) {
    failures.push(refusal("ATHLETE_HOUZE_REPORT_URL is not an athlete-houze Vercel preview."));
  }
  if (url.pathname !== "/api/app-reports" || url.search) {
    failures.push(refusal("ATHLETE_HOUZE_REPORT_URL must be exactly /api/app-reports."));
  }
  return failures;
}

/**
 * Branch-scoped Preview variables for the Vanta P3 deployment.
 * @param {Record<string, string | undefined>} env
 * @returns {string[]}
 */
export function p3VantaPreviewEnvFailures(env) {
  const failures = [];

  const urlRef = supabaseRefFromUrl(env.NEXT_PUBLIC_SUPABASE_URL);
  const expectedRef = env.P3_SUPABASE_PROJECT_REF?.trim().toLowerCase();
  if (!urlRef) {
    failures.push(refusal("NEXT_PUBLIC_SUPABASE_URL is not https://<ref>.supabase.co."));
  } else if (urlRef in P3_FROZEN_SUPABASE_REFS) {
    failures.push(refusal(`NEXT_PUBLIC_SUPABASE_URL is ${P3_FROZEN_SUPABASE_REFS[urlRef]}.`));
  }
  if (!expectedRef) {
    failures.push(refusal("P3_SUPABASE_PROJECT_REF is missing."));
  } else if (expectedRef in P3_FROZEN_SUPABASE_REFS) {
    failures.push(refusal("P3_SUPABASE_PROJECT_REF names a frozen project."));
  } else if (urlRef && urlRef !== expectedRef) {
    failures.push(refusal("NEXT_PUBLIC_SUPABASE_URL does not match P3_SUPABASE_PROJECT_REF."));
  }
  failures.push(...supabaseKeyFailures("NEXT_PUBLIC_SUPABASE_ANON_KEY", env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "anon", urlRef, env));
  failures.push(...supabaseKeyFailures("SUPABASE_SERVICE_ROLE_KEY", env.SUPABASE_SERVICE_ROLE_KEY, "service_role", urlRef, env));
  for (const name of Object.keys(env)) {
    if (name.startsWith("NEXT_PUBLIC_") && /SERVICE_ROLE|SECRET/.test(name) && env[name]?.trim()) {
      failures.push(refusal(`${name} exposes a server credential to the browser.`));
    }
  }

  const appHost = httpsOriginHost(env.NEXT_PUBLIC_APP_URL);
  if (!appHost) {
    failures.push(refusal("NEXT_PUBLIC_APP_URL must be an https origin with no path."));
  } else if (appHost === VANTA_BETA_ALIAS_HOST) {
    failures.push(refusal("NEXT_PUBLIC_APP_URL is the Vanta beta alias."));
  } else if (!isTeamPreviewHost(appHost, "vanta")) {
    failures.push(refusal(`NEXT_PUBLIC_APP_URL is not a vanta Vercel preview for team ${P3_VERCEL_TEAM_SLUG}.`));
  }

  for (const flag of ["NEXT_PUBLIC_DEMO_MODE", "NEXT_PUBLIC_BILLING_ENABLED", "NEXT_PUBLIC_ENABLE_LIVE_CAMERA"]) {
    if (env[flag]?.trim() !== "false") failures.push(refusal(`${flag} must be exactly false.`));
  }

  const mode = env.ATHLETE_HOUZE_REPORTING_MODE?.trim().toLowerCase();
  const approved = env.P3_REPORTING_APPROVAL?.trim() === P3_REPORTING_APPROVAL;
  failures.push(...houzeReportUrlFailures(env.ATHLETE_HOUZE_REPORT_URL));
  if (mode === "canary") {
    if (!approved) failures.push(refusal(`ATHLETE_HOUZE_REPORTING_MODE=canary without P3_REPORTING_APPROVAL=${P3_REPORTING_APPROVAL}.`));
    if (!env.ATHLETE_HOUZE_REPORT_URL?.trim()) failures.push(refusal("canary reporting requires ATHLETE_HOUZE_REPORT_URL."));
    const hmac = env.ATHLETE_HOUZE_REPORT_HMAC_SECRET?.trim() ?? "";
    if (hmac.length < MIN_HMAC_LENGTH) {
      failures.push(refusal(`ATHLETE_HOUZE_REPORT_HMAC_SECRET must be at least ${MIN_HMAC_LENGTH} characters.`));
    }
    if (env.P3_HMAC_PROVENANCE?.trim() !== P3_HMAC_PROVENANCE) {
      failures.push(refusal(`P3_HMAC_PROVENANCE is not ${P3_HMAC_PROVENANCE}.`));
    }
    const houzeFingerprint = env.P3_HOUZE_HMAC_FINGERPRINT?.trim().toLowerCase();
    if (!houzeFingerprint) {
      failures.push(refusal("P3_HOUZE_HMAC_FINGERPRINT is missing."));
    } else if (hmac && p3SecretFingerprint(hmac) !== houzeFingerprint) {
      failures.push(refusal("ATHLETE_HOUZE_REPORT_HMAC_SECRET does not match the Houze preview fingerprint."));
    }
  } else if (mode !== "off") {
    failures.push(refusal("ATHLETE_HOUZE_REPORTING_MODE must be off until both previews are approved."));
  }

  return failures;
}

/**
 * Unauthenticated `GET /api/launch/status` from the isolated Vanta preview.
 * @param {unknown} payload
 * @param {{ supabaseRef: string, appOrigin: string }} expected
 * @returns {string[]}
 */
export function p3LaunchStatusFailures(payload, expected) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return [refusal("launch status payload is not a JSON object.")];
  }
  const status = /** @type {Record<string, any>} */ (payload);
  const deployment = status.deployment ?? {};
  const failures = [];
  const host = typeof deployment.supabaseProjectHost === "string" ? deployment.supabaseProjectHost.toLowerCase() : "";
  const ref = host.replace(/\.supabase\.co$/, "");
  if (ref in P3_FROZEN_SUPABASE_REFS) failures.push(refusal(`supabaseProjectHost is ${P3_FROZEN_SUPABASE_REFS[ref]}.`));
  if (!expected.supabaseRef || host !== `${expected.supabaseRef.toLowerCase()}.supabase.co`) {
    failures.push(refusal("supabaseProjectHost is not the named P3 project."));
  }
  if (deployment.supabaseAnonKeyConfigured !== true) failures.push(refusal("supabaseAnonKeyConfigured is not true."));
  if (deployment.demoMode !== false || deployment.demoModeSetting !== "false") {
    failures.push(refusal("demo mode is not explicitly false."));
  }
  if (status.billing?.status !== "disabled") failures.push(refusal("billing.status is not disabled."));
  if (!expected.appOrigin || deployment.configuredAppOrigin !== expected.appOrigin) {
    failures.push(refusal("configuredAppOrigin is not the P3 preview origin."));
  }
  return failures;
}
