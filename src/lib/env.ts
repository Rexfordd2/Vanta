/**
 * Env validation layer (server bootstrap).
 *
 * Call validateEnv() once at app startup (e.g. root layout server component).
 */
import "server-only";

import { assertSupabaseEnv } from "@/lib/supabase/env";
import { assertSupabaseServiceRoleEnv } from "@/lib/supabase/env-server";

function shouldSkipHardSupabaseCheck(): boolean {
  if (process.env.npm_lifecycle_event === "build") return true;
  const dm = process.env.NEXT_PUBLIC_DEMO_MODE;
  if (dm === "true" || dm === "1") return true;
  return false;
}

const REQUIRED_PUBLIC_VARS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_APP_URL",
] as const;

const VAR_IMPACT: Partial<Record<string, string>> = {
  NEXT_PUBLIC_SUPABASE_URL:
    "Auth, DB, and Storage are broken. Find it: Supabase dashboard → Project Settings → API → Project URL.",
  NEXT_PUBLIC_SUPABASE_ANON_KEY:
    "Auth and all DB queries are broken. Find it: Supabase dashboard → Project Settings → API → anon / public.",
  NEXT_PUBLIC_APP_URL:
    "Password-reset and invite email links point at localhost. Set to the exact deployed origin.",
};

function isDemoMode(): boolean {
  const val = process.env.NEXT_PUBLIC_DEMO_MODE;
  return val === "true" || val === "1";
}

let _envLogged = false;

export function validateEnv(): void {
  if (_envLogged) return;
  _envLogged = true;

  if (process.env.npm_lifecycle_event === "build") {
    return;
  }

  const missingPublic = REQUIRED_PUBLIC_VARS.filter((key) => !process.env[key]);
  const missingPrivileged = process.env.SUPABASE_SERVICE_ROLE_KEY
    ? []
    : ["privileged Supabase server credentials"];

  if (missingPublic.length > 0 || missingPrivileged.length > 0) {
    const lines = [
      ...missingPublic.map((k) => `  • ${k} — ${VAR_IMPACT[k] ?? "required for production."}`),
      ...missingPrivileged.map(
        (k) =>
          `  • ${k} — analytics ingest, webhooks, and invite admin paths fail. Set the server-only service role key (never NEXT_PUBLIC_).`
      ),
    ];
    if (isDemoMode()) {
      console.warn(
        `[Vanta] Demo mode active. Missing production env vars:\n${lines.join("\n")}`
      );
    } else {
      console.warn(
        `[Vanta] Missing env vars — routes that access these features will fail at request time:\n${lines.join("\n")}\nFull reference: docs/deployment/ENVIRONMENT.md`
      );
    }
  }

  if (!shouldSkipHardSupabaseCheck()) {
    try {
      assertSupabaseEnv();
      assertSupabaseServiceRoleEnv();
    } catch (error) {
      console.error(
        "[Vanta] Env assertion failed — refusing to bootstrap without required Supabase configuration.",
        error
      );
      throw error;
    }
  }
}

export function isProductionReady(): boolean {
  return REQUIRED_PUBLIC_VARS.every((key) => Boolean(process.env[key]));
}

export function isDemoModeActive(): boolean {
  return isDemoMode();
}
