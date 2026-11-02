/**
 * Rejects targets that would let Clerk integration work touch production.
 * Violation reports name the variable and the reason. They never include values.
 */

export const VANTA_PRODUCTION_SUPABASE_PROJECT_REF = "puwjpnmlfwaxtrjtxxsj";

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

    if (value.includes(VANTA_PRODUCTION_SUPABASE_PROJECT_REF) || jwtPayloadContainsProject(value)) {
      add(databaseKey(key) ? "production_database" : "production_supabase_project", key);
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

function databaseKey(key) {
  return /DATABASE|POSTGRES|DIRECT_URL|DB_URL/i.test(key);
}

function jwtPayloadContainsProject(value) {
  const parts = value.split(".");
  if (parts.length < 2 || parts.length > 3) return false;
  try {
    const body = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = Buffer.from(body, "base64").toString("utf8");
    return payload.includes(VANTA_PRODUCTION_SUPABASE_PROJECT_REF);
  } catch {
    return false;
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
  return JSON.stringify(record).includes(VANTA_PRODUCTION_SUPABASE_PROJECT_REF);
}
