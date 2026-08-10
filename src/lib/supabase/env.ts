function isDemoMode(): boolean {
  const val = process.env.NEXT_PUBLIC_DEMO_MODE;
  return val === "true" || val === "1";
}

type RequiredEnvName =
  | "NEXT_PUBLIC_SUPABASE_URL"
  | "NEXT_PUBLIC_SUPABASE_ANON_KEY"
  | "SUPABASE_SERVICE_ROLE_KEY";

/**
 * Where to find each required Supabase env var in the dashboard.
 * Shown in the thrown Error so the first person to see the crash can fix it
 * without needing to look up the runbook.
 */
const ENV_VAR_HINTS: Record<RequiredEnvName, string> = {
  NEXT_PUBLIC_SUPABASE_URL:
    "Supabase dashboard → Project Settings → API → Project URL",
  NEXT_PUBLIC_SUPABASE_ANON_KEY:
    "Supabase dashboard → Project Settings → API → anon / public",
  SUPABASE_SERVICE_ROLE_KEY:
    "Supabase dashboard → Project Settings → API → service_role  " +
    "(SERVER-ONLY — never add NEXT_PUBLIC_ prefix or expose to the browser)",
};

/**
 * NEXT_PUBLIC_* variables must be referenced with static property access so
 * Next.js can replace them in browser bundles at build time. Dynamic
 * process.env[name] access works in Node but produces missing configuration in
 * the client even when Vercel has the variables configured.
 */
function readRequiredEnv(name: RequiredEnvName): string | undefined {
  switch (name) {
    case "NEXT_PUBLIC_SUPABASE_URL":
      return process.env.NEXT_PUBLIC_SUPABASE_URL;
    case "NEXT_PUBLIC_SUPABASE_ANON_KEY":
      return process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    case "SUPABASE_SERVICE_ROLE_KEY":
      return process.env.SUPABASE_SERVICE_ROLE_KEY;
  }
}

function getRequiredEnv(name: RequiredEnvName): string {
  const value = readRequiredEnv(name);
  if (!value) {
    if (isDemoMode()) {
      // In demo mode the Supabase env vars are intentionally absent.
      // Return an empty string so the SDK can be instantiated without crashing;
      // any actual network call will fail, which is expected in demo mode.
      console.warn(
        `[Vanta] Demo mode: ${name} is not set. Supabase features are unavailable.`
      );
      return "";
    }
    const hint = ENV_VAR_HINTS[name];
    throw new Error(
      `Missing required environment variable: ${name}\n` +
        `  → Find it: ${hint}\n` +
        `  → Full reference: docs/deployment/ENVIRONMENT.md\n` +
        `  → Deployment checklist: docs/deployment/CLOSED_BETA_RUNBOOK.md §1`
    );
  }

  return value;
}

export function hasSupabasePublicEnv(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function hasSupabaseServiceRoleEnv(): boolean {
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function getSupabaseUrl(): string {
  return getRequiredEnv("NEXT_PUBLIC_SUPABASE_URL");
}

export function getSupabaseAnonKey(): string {
  return getRequiredEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY");
}

export function getSupabaseServiceRoleKey(): string {
  return getRequiredEnv("SUPABASE_SERVICE_ROLE_KEY");
}

function normalizeBucketEnv(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const normalized = raw
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .replace(/\\r|\\n/g, "")
    .trim();
  return normalized.length > 0 ? normalized : fallback;
}

export function getRepVideosBucket(): string {
  return normalizeBucketEnv(process.env.SUPABASE_REP_VIDEOS_BUCKET, "rep-videos");
}

export function getRepThumbnailsBucket(): string {
  return normalizeBucketEnv(
    process.env.SUPABASE_REP_THUMBNAILS_BUCKET,
    "rep-thumbnails"
  );
}

export function getMusicTracksBucket(): string {
  return normalizeBucketEnv(process.env.SUPABASE_MUSIC_TRACKS_BUCKET, "music-tracks");
}

/**
 * Eagerly validates that required Supabase env vars are present.
 *
 * Call this once from a server-side startup point (e.g. root layout server
 * component) so misconfigured deployments surface an obvious error on the
 * first request rather than a silent broken page deep in a user flow.
 *
 * Behaviour:
 *   - Demo mode  : logs a warning; does not throw.
 *   - Production : throws immediately for each missing variable.
 *   - Browser    : only checks NEXT_PUBLIC_* vars (service role is never
 *                  available in the browser bundle).
 */
export function assertSupabaseEnv(): void {
  // NEXT_PUBLIC_* vars are available on both server and client.
  getSupabaseUrl();
  getSupabaseAnonKey();

  // SUPABASE_SERVICE_ROLE_KEY is server-only — checking it in the browser
  // would always appear "missing" because Next.js never injects server-only
  // vars into the client bundle.
  if (typeof window === "undefined") {
    getSupabaseServiceRoleKey();
  }
}
