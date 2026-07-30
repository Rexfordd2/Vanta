import "server-only";

import { getSupabaseUrl } from "./env";

/**
 * Server-only Supabase env accessors. Never import from Client Components.
 */

function isDemoMode(): boolean {
  const val = process.env.NEXT_PUBLIC_DEMO_MODE;
  return val === "true" || val === "1";
}

export function hasSupabaseServiceRoleEnv(): boolean {
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function getSupabaseServiceRoleKey(): string {
  const value = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!value) {
    if (isDemoMode()) {
      console.warn(
        "[Vanta] Demo mode: server privileged key is not set. Admin features unavailable."
      );
      return "";
    }
    throw new Error(
      "Missing required server environment variable for privileged Supabase access.\n" +
        "  → Find it: Supabase dashboard → Project Settings → API → service_role (SERVER-ONLY)\n" +
        "  → Full reference: docs/deployment/ENVIRONMENT.md\n" +
        "  → Never expose this value via NEXT_PUBLIC_ variables"
    );
  }
  return value;
}

export function assertSupabaseServiceRoleEnv(): void {
  getSupabaseUrl();
  getSupabaseServiceRoleKey();
}

export { getSupabaseUrl };
