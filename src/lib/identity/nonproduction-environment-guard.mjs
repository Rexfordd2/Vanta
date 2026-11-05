/**
 * Rejects targets that would let Clerk integration work touch production.
 * Violation reports name the variable and the reason. They never include values.
 */

export const VANTA_PRODUCTION_SUPABASE_PROJECT_REF = "puwjpnmlfwaxtrjtxxsj";

/** Live projects in this org. A Clerk preview must not select any of them. */
export const DENIED_SUPABASE_PROJECT_REFS = [
  "puwjpnmlfwaxtrjtxxsj",
  "lmcngclletjzukksyszp",
  "duuvyyvfqbzozuhzlbek",
  "juyggnkcwfwdbhguzdgn",
];

export const SIMULATED_CLERK_ISSUER_HOST = "proof.clerk.accounts.dev";

const LIVE_CREDENTIAL = /^(?:sk|pk|rk)_live(?:_|$)/;

/**
 * @param {Record<string, string | undefined | null>} env
 * @param {{
 *   athleteRecords?: Array<Record<string, unknown>>;
 *   containsProductionAthleteRecords?: boolean;
 * }} [options]
 * @returns {Array<{ code: string; key: string }>}
 */
export function collectNonproductionEnvironmentViolations(env = {}, options = {}) {
  const violations = [];
  const seen = new Set();

  const add = (code, key) => {
    const id = `${code}:${key}`;
    if (seen.has(id)) return;
    seen.add(id);
    violations.push({ code, key });
  };

  for (const [key, raw] of Object.entries(env ?? {})) {
    if (typeof raw !== "string") continue;
    const value = raw.trim();
    if (!value) continue;

    const matchedRef = deniedRefIn(value);
    if (matchedRef === VANTA_PRODUCTION_SUPABASE_PROJECT_REF) {
      add(databaseKey(key) ? "production_database" : "production_supabase_project", key);
    } else if (matchedRef) {
      add("live_project_selected", key);
    }

    if (LIVE_CREDENTIAL.test(value)) {
      if (/STRIPE|BILLING/i.test(key)) add("live_billing_credential", key);
      else if (/CLERK/i.test(key)) add("production_clerk_key", key);
      else add("live_credential", key);
    }
  }

  if (options.containsProductionAthleteRecords === true) {
    add("production_athlete_record", "athleteRecords");
  }

  for (const record of options.athleteRecords ?? []) {
    if (isProductionAthleteRecord(record)) {
      add("production_athlete_record", "athleteRecords");
      break;
    }
  }

  return violations;
}

/**
 * @param {Record<string, string | undefined | null>} env
 * @param {{
 *   athleteRecords?: Array<Record<string, unknown>>;
 *   containsProductionAthleteRecords?: boolean;
 * }} [options]
 */
export function assertNonproductionEnvironment(env = {}, options = {}) {
  const violations = collectNonproductionEnvironmentViolations(env, options);
  if (violations.length === 0) return;
  const error = new Error(
    `Nonproduction environment guard rejected ${violations.length} target signal(s).`
  );
  error.code = "NONPRODUCTION_GUARD";
  error.violations = violations;
  throw error;
}

export function hostedDataBinding(env = {}) {
  const violations = collectClerkPreviewViolations(env);
  const denied = violations.some((item) =>
    [
      "production_database",
      "production_supabase_project",
      "live_project_selected",
      "production_clerk_key",
      "live_credential",
    ].includes(item.code)
  );
  return {
    binding: denied ? "denied" : violations.length === 0 ? "isolated-preview" : "incomplete",
    violations: violations.map((item) => ({ code: item.code, key: item.key })),
  };
}

/**
 * Stricter gate for the hosted Clerk Development preview.
 * A missing Clerk Development instance or preview project is a blocker, not a pass.
 *
 * @param {Record<string, string | undefined | null>} env
 * @returns {Array<{ code: string; key: string }>}
 */
export function collectClerkPreviewViolations(env = {}) {
  const violations = collectNonproductionEnvironmentViolations(env);
  const seen = new Set(violations.map((item) => `${item.code}:${item.key}`));
  const add = (code, key) => {
    const id = `${code}:${key}`;
    if (seen.has(id)) return;
    seen.add(id);
    violations.push({ code, key });
  };

  const ref = String(env.VANTA_PREVIEW_SUPABASE_PROJECT_REF ?? "").trim();
  if (!ref) add("preview_project_missing", "VANTA_PREVIEW_SUPABASE_PROJECT_REF");
  else if (DENIED_SUPABASE_PROJECT_REFS.includes(ref)) {
    add("live_project_selected", "VANTA_PREVIEW_SUPABASE_PROJECT_REF");
  } else if (!/^[a-z]{20}$/.test(ref)) {
    add("preview_project_invalid", "VANTA_PREVIEW_SUPABASE_PROJECT_REF");
  }

  const supabaseUrl = String(env.NEXT_PUBLIC_SUPABASE_URL ?? env.SUPABASE_URL ?? "").trim();
  if (ref && supabaseUrl && !supabaseUrl.includes(`://${ref}.supabase.co`)) {
    add("preview_url_mismatch", "NEXT_PUBLIC_SUPABASE_URL");
  }

  const clerkSecret = String(env.CLERK_SECRET_KEY ?? "").trim();
  if (!clerkSecret.startsWith("sk_test_")) {
    add("clerk_development_instance_missing", "CLERK_SECRET_KEY");
  }

  const clerkPublishable = String(env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "").trim();
  if (clerkPublishable && !clerkPublishable.startsWith("pk_test_")) {
    add("production_clerk_key", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY");
  }

  const issuerHost = clerkIssuerHost(env.CLERK_ISSUER_DOMAIN);
  if (!issuerHost) add("clerk_issuer_missing", "CLERK_ISSUER_DOMAIN");
  else if (!isClerkDevelopmentHost(issuerHost)) {
    add("clerk_issuer_not_development", "CLERK_ISSUER_DOMAIN");
  }

  if (String(env.SUPABASE_JWT_SECRET ?? "").trim()) {
    add("copied_jwt_secret", "SUPABASE_JWT_SECRET");
  }

  return violations;
}

/**
 * @param {Record<string, string | undefined | null>} env
 */
export function assertClerkPreviewTarget(env = {}) {
  const violations = collectClerkPreviewViolations(env);
  if (violations.length === 0) return;
  const error = new Error(
    `Clerk preview guard rejected ${violations.length} target signal(s).`
  );
  error.code = "CLERK_PREVIEW_GUARD";
  error.violations = violations;
  throw error;
}

/**
 * @param {string | undefined | null} value
 */
export function clerkIssuerHost(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  try {
    const withScheme = raw.includes("://") ? raw : `https://${raw}`;
    return new URL(withScheme).host.toLowerCase();
  } catch {
    return raw.toLowerCase();
  }
}

/**
 * @param {string} host
 */
export function isClerkDevelopmentHost(host) {
  const labels = host.split(".");
  return (
    labels.length >= 4 &&
    host.endsWith(".clerk.accounts.dev") &&
    host !== SIMULATED_CLERK_ISSUER_HOST
  );
}

function databaseKey(key) {
  return /DATABASE|POSTGRES|DIRECT_URL|DB_URL/i.test(key);
}

function deniedRefIn(value) {
  const payload = jwtPayloadText(value);
  return (
    DENIED_SUPABASE_PROJECT_REFS.find(
      (ref) => value.includes(ref) || payload.includes(ref)
    ) ?? ""
  );
}

function jwtPayloadText(value) {
  const parts = value.split(".");
  if (parts.length < 2 || parts.length > 3) return "";
  try {
    const body = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    return Buffer.from(body, "base64").toString("utf8");
  } catch {
    return "";
  }
}

function isProductionAthleteRecord(record) {
  if (!record || typeof record !== "object") return false;
  const markers = [record.environment, record.source, record.dataset, record.projectRef];
  if (
    markers.some(
      (value) =>
        value === "production" ||
        value === "vanta-production" ||
        value === VANTA_PRODUCTION_SUPABASE_PROJECT_REF
    )
  ) {
    return true;
  }
  if (record.production === true) return true;
  const serialized = JSON.stringify(record);
  return DENIED_SUPABASE_PROJECT_REFS.some((ref) => serialized.includes(ref));
}
