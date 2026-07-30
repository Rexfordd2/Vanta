function isDemoMode(): boolean {
  const val = process.env.NEXT_PUBLIC_DEMO_MODE;
  return val === "true" || val === "1";
}

/**
 * Where to find each required Supabase env var in the dashboard.
 * Shown in the thrown Error so the first person to see the crash can fix it
 * without needing to look up the runbook.
 */
const ENV_VAR_HINTS: Partial<Record<string, string>> = {
  NEXT_PUBLIC_SUPABASE_URL:
    "Supabase dashboard → Project Settings → API → Project URL",
  NEXT_PUBLIC_SUPABASE_ANON_KEY:
    "Supabase dashboard → Project Settings → API → anon / public",
};

function getRequiredEnv(name: string): string {
  // In Next.js client bundles, dynamic env access (`process.env[name]`) does not
  // reliably expose NEXT_PUBLIC_* vars. Read known public keys explicitly so
  // browser-side upload code can resolve runtime config.
  const value =
    name === "NEXT_PUBLIC_SUPABASE_URL"
      ? process.env.NEXT_PUBLIC_SUPABASE_URL
      : name === "NEXT_PUBLIC_SUPABASE_ANON_KEY"
        ? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
        : process.env[name];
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
        (hint
          ? `  → Find it: ${hint}\n`
          : "") +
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

export function getSupabaseUrl(): string {
  return getRequiredEnv("NEXT_PUBLIC_SUPABASE_URL");
}

export function getSupabaseAnonKey(): string {
  return getRequiredEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY");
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
 * Eagerly validates that required public Supabase env vars are present.
 * Privileged server key checks live in `@/lib/supabase/env-server`.
 */
export function assertSupabaseEnv(): void {
  getSupabaseUrl();
  getSupabaseAnonKey();
}
