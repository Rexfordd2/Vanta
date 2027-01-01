import type { User } from "@supabase/supabase-js";
import type { UserRole } from "@/lib/supabase/database.types";

/**
 * Supabase user_metadata is editable by the signed-in user and is NEVER
 * sufficient authorization for athlete/coach/admin routes or actions.
 * Role must be asserted by the trusted Auth Admin API in app_metadata.
 *
 * Existing accounts that only have user_metadata.role need an operator-
 * reviewed, separately tested migration before this is released. Do not
 * copy user-supplied roles blindly into app_metadata.
 */
export function getSessionRole(user: User | null): UserRole | null {
  const role = user?.app_metadata?.role;
  return role === "athlete" || role === "coach" || role === "admin" ? role : null;
}

export function sessionHasAdminRole(user: User | null): boolean {
  return getSessionRole(user) === "admin";
}
