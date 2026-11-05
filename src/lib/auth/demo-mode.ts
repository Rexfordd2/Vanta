import { VANTA_PRODUCTION_SUPABASE_PROJECT_REF } from "@/lib/identity/nonproduction-environment-guard.mjs";

/**
 * NEXT_PUBLIC_DEMO_MODE alone must not skip authentication.
 * A bypass also requires an explicit server flag, a non-production process,
 * and a Supabase URL that is not the Vanta production project.
 */
export function demoAuthBypassAllowed(
  env: Record<string, string | undefined> = process.env
): boolean {
  if (env.NEXT_PUBLIC_DEMO_MODE !== "true") return false;
  if (env.VANTA_ALLOW_DEMO_MODE !== "true") return false;
  if (env.NODE_ENV === "production") return false;
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL ?? env.SUPABASE_URL ?? "";
  if (supabaseUrl.includes(VANTA_PRODUCTION_SUPABASE_PROJECT_REF)) return false;
  return true;
}
