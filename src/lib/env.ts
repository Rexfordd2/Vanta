/**
 * Env validation layer.
 *
 * Call validateEnv() once at app startup (e.g. root layout server component).
 *
 * Logs when common required vars appear missing in a non-demo context.
 *
 * Production server bootstrap (not build, not demo mode) concludes with strict
 * `assertSupabaseEnv()` from `@/lib/supabase/env.ts`, throwing if URLs/keys absent.
 */

import { assertSupabaseEnv } from "@/lib/supabase/env";

function shouldSkipHardSupabaseCheck(): boolean {
  if (typeof window !== "undefined") return true;
  if (process.env.npm_lifecycle_event === "build") return true;
  const dm = process.env.NEXT_PUBLIC_DEMO_MODE;
  if (dm === "true" || dm === "1") return true;
  return false;
}

/** Required in both browser and server bundles. */
const REQUIRED_PUBLIC_VARS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  // Required for password-reset and invite email links; defaults to localhost
  // in dev but must be the real domain in production.
  "NEXT_PUBLIC_APP_URL",
] as const;

/**
 * Required on the server only — never available in the browser bundle.
 * Only checked when running in a server context (typeof window === "undefined").
 */
const REQUIRED_SERVER_VARS = [
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;

/**
 * Human-readable descriptions for each var, used in warning messages so an
 * operator knows exactly what is broken without reading the full runbook.
 */
const VAR_IMPACT: Partial<Record<string, string>> = {
  NEXT_PUBLIC_SUPABASE_URL:
    "Auth, DB, and Storage are broken. Find it: Supabase dashboard → Project Settings → API → Project URL.",
  NEXT_PUBLIC_SUPABASE_ANON_KEY:
    "Auth and all DB queries are broken. Find it: Supabase dashboard → Project Settings → API → anon / public.",
  NEXT_PUBLIC_APP_URL:
    "Password-reset and invite email links point at localhost. Set to the exact deployed origin (e.g. https://vanta.vercel.app).",
  SUPABASE_SERVICE_ROLE_KEY:
    "POST /api/events → 503, Stripe webhook DB writes fail, invite admin calls fail. " +
    "Find it: Supabase dashboard → Project Settings → API → service_role (SERVER-ONLY).",
};

function isDemoMode(): boolean {
  const val = process.env.NEXT_PUBLIC_DEMO_MODE;
  return val === "true" || val === "1";
}

let _envLogged = false;

/**
 * Run once at server startup to surface env problems early.
 *
 * Logs when known required vars appear missing. On production server bootstrap,
 * finishes with strict `assertSupabaseEnv()` (throws if incomplete).
 *
 * - Warns when NEXT_PUBLIC_* or server-required vars appear missing (non-build).
 */
export function validateEnv(): void {
  if (_envLogged) return;
  _envLogged = true;

  // `next build` evaluates the root layout in parallel workers; skipping avoids
  // duplicate warnings and matches the fact that missing vars surface on first
  // real request via getRequiredEnv() anyway.
  if (process.env.npm_lifecycle_event === "build") {
    return;
  }

  const missingPublic = REQUIRED_PUBLIC_VARS.filter((key) => !process.env[key]);

  // Only check server-only vars when we are actually running server-side.
  const missingServer =
    typeof window === "undefined"
      ? REQUIRED_SERVER_VARS.filter((key) => !process.env[key])
      : ([] as typeof REQUIRED_SERVER_VARS[number][]);

  const missing = [...missingPublic, ...missingServer];

  if (missing.length > 0) {
    if (isDemoMode()) {
      console.warn(
        `[Vanta] Demo mode active. Missing production env vars (${missing.length}):\n` +
          missing
            .map((k) => `  • ${k} — ${VAR_IMPACT[k] ?? "required for production."}`)
            .join("\n") +
          "\nSupabase features are unavailable. Set NEXT_PUBLIC_DEMO_MODE=false and provide all vars for a real launch."
      );
    } else {
      console.warn(
        `[Vanta] Missing env vars (${missing.length}) — routes that access these features will fail at request time:\n` +
          missing
            .map((k) => `  • ${k} — ${VAR_IMPACT[k] ?? "required for production."}`)
            .join("\n") +
          "\nFull reference: docs/deployment/ENVIRONMENT.md" +
          "\nDeployment checklist: docs/deployment/CLOSED_BETA_RUNBOOK.md §1" +
          "\nSet NEXT_PUBLIC_DEMO_MODE=true to run without Supabase."
      );
    }
  }

  if (!shouldSkipHardSupabaseCheck()) {
    try {
      assertSupabaseEnv();
    } catch (error) {
      console.error(
        "[Vanta] assertSupabaseEnv failed — refusing to bootstrap without required Supabase configuration.",
        error
      );
      throw error;
    }
  }
}

/** True when all production-required public env vars are present. */
export function isProductionReady(): boolean {
  return REQUIRED_PUBLIC_VARS.every((key) => Boolean(process.env[key]));
}

/** True when the app is intentionally running in demo mode. */
export function isDemoModeActive(): boolean {
  return isDemoMode();
}
