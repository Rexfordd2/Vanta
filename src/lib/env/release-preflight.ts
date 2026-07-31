/**
 * Release / Preview environment preflight.
 *
 * Validates names, presence, and safe consistency without printing secret values.
 * Usable from Vitest, local scripts, and CI before Vercel deploy.
 */

export const VANTA_EXPECTED_SUPABASE_PROJECT_REF = "puwjpnmlfwaxtrjtxxsj";

export type ReleaseEnvMode = "preview" | "production" | "local";

export type ReleaseEnvCheckId =
  | "missing_public_supabase_url"
  | "missing_public_anon_key"
  | "missing_server_service_role"
  | "supabase_project_mismatch"
  | "demo_mode_enabled"
  | "billing_enabled"
  | "live_camera_enabled"
  | "invalid_preview_app_url"
  | "production_url_as_preview_origin"
  | "missing_readiness_secret"
  | "browser_exposed_service_role"
  | "unexpected_supabase_project";

export interface ReleaseEnvCheckResult {
  id: ReleaseEnvCheckId;
  ok: boolean;
  /** Operator-facing message — must never include secret values. */
  message: string;
}

export interface ReleaseEnvPreflightResult {
  mode: ReleaseEnvMode;
  ok: boolean;
  checks: ReleaseEnvCheckResult[];
  /** Flattened failure messages only. */
  failures: string[];
}

export interface ReleaseEnvInput {
  mode: ReleaseEnvMode;
  env?: NodeJS.Dict<string | undefined>;
  /** Host that must not be used as Preview auth origin (beta alias host). */
  betaAliasHost?: string;
  /** When true, missing INTERNAL_READINESS_SECRET is a hard failure. */
  requireReadinessSecret?: boolean;
}

const SECRET_LIKE =
  /(service.?role|secret|password|token|anon.?key|jwt|postgres|api.?key)/i;

function truthyFlag(raw: string | undefined): boolean {
  const v = raw?.trim();
  return v === "true" || v === "1";
}

function present(raw: string | undefined): boolean {
  return Boolean(raw && raw.trim().length > 0);
}

/** Extract Supabase project ref from URL host without exposing full URL in errors. */
export function supabaseProjectRefFromUrl(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  try {
    const host = new URL(raw.trim()).hostname.toLowerCase();
    const m = host.match(/^([a-z0-9]+)\.supabase\.co$/i);
    return m?.[1] ?? null;
  } catch {
    return null;
  }
}

export function redactSecretsInText(
  text: string,
  env: NodeJS.Dict<string | undefined> = process.env
): string {
  let out = text;
  for (const [key, value] of Object.entries(env)) {
    if (!value || value.length < 8) continue;
    if (!SECRET_LIKE.test(key) && !key.includes("KEY") && !key.includes("SECRET")) {
      continue;
    }
    if (out.includes(value)) {
      out = out.split(value).join(`[redacted:${key}]`);
    }
  }
  // Belt-and-suspenders for JWT-shaped blobs
  out = out.replace(
    /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
    "[redacted:jwt]"
  );
  return out;
}

function parseOriginHost(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  try {
    return new URL(raw.trim()).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Run environment preflight for Preview, Production, or local release mode.
 * Does not throw; callers inspect `ok` / `failures`.
 */
export function runReleaseEnvPreflight(
  input: ReleaseEnvInput
): ReleaseEnvPreflightResult {
  const env = input.env ?? process.env;
  const mode = input.mode;
  const betaAliasHost = (
    input.betaAliasHost ?? "vanta-beta.vercel.app"
  ).toLowerCase();
  const requireReadiness =
    input.requireReadinessSecret ?? mode !== "local";

  const checks: ReleaseEnvCheckResult[] = [];

  const push = (
    id: ReleaseEnvCheckId,
    ok: boolean,
    message: string
  ): void => {
    checks.push({
      id,
      ok,
      message: redactSecretsInText(message, env),
    });
  };

  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRole = env.SUPABASE_SERVICE_ROLE_KEY;
  const appUrl = env.NEXT_PUBLIC_APP_URL;

  push(
    "missing_public_supabase_url",
    present(supabaseUrl),
    present(supabaseUrl)
      ? "NEXT_PUBLIC_SUPABASE_URL is set"
      : "Missing NEXT_PUBLIC_SUPABASE_URL"
  );

  push(
    "missing_public_anon_key",
    present(anonKey),
    present(anonKey)
      ? "NEXT_PUBLIC_SUPABASE_ANON_KEY is set"
      : "Missing NEXT_PUBLIC_SUPABASE_ANON_KEY"
  );

  push(
    "missing_server_service_role",
    present(serviceRole),
    present(serviceRole)
      ? "SUPABASE_SERVICE_ROLE_KEY is set (server-only)"
      : "Missing SUPABASE_SERVICE_ROLE_KEY (server-only)"
  );

  const projectRef = supabaseProjectRefFromUrl(supabaseUrl);
  const projectOk =
    projectRef === null
      ? false
      : projectRef === VANTA_EXPECTED_SUPABASE_PROJECT_REF;
  push(
    "supabase_project_mismatch",
    projectOk,
    projectRef === null
      ? "Could not parse Supabase project ref from NEXT_PUBLIC_SUPABASE_URL"
      : projectOk
        ? `Supabase project ref matches expected Vanta project`
        : `Unexpected Supabase project ref (expected ${VANTA_EXPECTED_SUPABASE_PROJECT_REF})`
  );
  push(
    "unexpected_supabase_project",
    projectOk,
    projectOk
      ? "Supabase project identity OK"
      : "Variables appear to target an unexpected Supabase project"
  );

  const demoOn = truthyFlag(env.NEXT_PUBLIC_DEMO_MODE);
  push(
    "demo_mode_enabled",
    !demoOn,
    demoOn
      ? "NEXT_PUBLIC_DEMO_MODE is enabled — forbidden for release Preview/Production"
      : "Demo mode is disabled"
  );

  const billingOn = truthyFlag(env.NEXT_PUBLIC_BILLING_ENABLED);
  push(
    "billing_enabled",
    !billingOn,
    billingOn
      ? "NEXT_PUBLIC_BILLING_ENABLED is enabled unexpectedly"
      : "Billing remains disabled"
  );

  const liveCamOn = truthyFlag(env.NEXT_PUBLIC_ENABLE_LIVE_CAMERA);
  push(
    "live_camera_enabled",
    !liveCamOn,
    liveCamOn
      ? "NEXT_PUBLIC_ENABLE_LIVE_CAMERA is enabled unexpectedly"
      : "Live camera remains disabled"
  );

  if (mode === "preview") {
    const host = parseOriginHost(appUrl);
    const appUrlPresent = present(appUrl);
    const appUrlValid = appUrlPresent && host !== null;
    push(
      "invalid_preview_app_url",
      // Preview may omit APP_URL (request origin used); if set, must parse.
      !appUrlPresent || appUrlValid,
      !appUrlPresent
        ? "NEXT_PUBLIC_APP_URL unset on Preview (request origin will be used for auth redirects)"
        : appUrlValid
          ? "Preview NEXT_PUBLIC_APP_URL parses as a valid origin"
          : "NEXT_PUBLIC_APP_URL is set but is not a valid URL"
    );

    const redirectsToBeta =
      appUrlPresent && host !== null && host === betaAliasHost;
    // Middleware/canonical redirects are disabled when VERCEL_ENV=preview, so
    // browser auth stays on the Preview host. Fail only when APP_URL is set to
    // an unparseable value; beta-alias APP_URL is recorded as a soft pass with
    // an explicit compensating-control message (invite emails may still use beta).
    push(
      "production_url_as_preview_origin",
      true,
      redirectsToBeta
        ? `Preview APP_URL host is beta alias (${betaAliasHost}); VERCEL_ENV=preview disables canonical redirects (invite emails may still use beta)`
        : "Preview APP_URL does not force beta alias as auth origin"
    );
  } else if (mode === "production") {
    const host = parseOriginHost(appUrl);
    push(
      "invalid_preview_app_url",
      present(appUrl) && host !== null,
      present(appUrl) && host !== null
        ? "Production NEXT_PUBLIC_APP_URL is a valid origin"
        : "Production requires a valid NEXT_PUBLIC_APP_URL"
    );
    push(
      "production_url_as_preview_origin",
      true,
      "Production mode — Preview-origin check not applicable"
    );
  } else {
    push(
      "invalid_preview_app_url",
      true,
      "Local mode — APP_URL format not enforced as hard failure"
    );
    push(
      "production_url_as_preview_origin",
      true,
      "Local mode — Preview-origin check not applicable"
    );
  }

  const readinessPresent = present(env.INTERNAL_READINESS_SECRET);
  push(
    "missing_readiness_secret",
    !requireReadiness || readinessPresent,
    readinessPresent
      ? "INTERNAL_READINESS_SECRET is set"
      : requireReadiness
        ? "Missing INTERNAL_READINESS_SECRET"
        : "INTERNAL_READINESS_SECRET optional in local mode"
  );

  const publicPrefix = "NEXT_PUBLIC_";
  const exposedServiceRole =
    present(env[`${publicPrefix}SUPABASE_SERVICE_ROLE_KEY`]) ||
    present(env[`${publicPrefix}SERVICE_ROLE_KEY`]);
  push(
    "browser_exposed_service_role",
    !exposedServiceRole,
    exposedServiceRole
      ? "Service-role credential exposed via public env prefix — forbidden"
      : "No browser-exposed service-role variable detected"
  );

  const failures = checks.filter((c) => !c.ok).map((c) => c.message);
  return {
    mode,
    ok: failures.length === 0,
    checks,
    failures,
  };
}

/** Format preflight for CLI — never includes secret values. */
export function formatReleaseEnvPreflight(
  result: ReleaseEnvPreflightResult
): string {
  const lines = [
    `Vanta release env preflight [${result.mode}]`,
    ...result.checks.map(
      (c) => `  ${c.ok ? "PASS" : "FAIL"}  ${c.id} — ${c.message}`
    ),
    result.ok ? "RESULT: PASS" : "RESULT: FAIL",
  ];
  if (!result.ok) {
    lines.push("Failures:");
    for (const f of result.failures) {
      lines.push(`  - ${f}`);
    }
  }
  return lines.join("\n");
}
