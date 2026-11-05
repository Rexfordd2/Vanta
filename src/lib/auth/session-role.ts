import type { User } from "@supabase/supabase-js";
import type { UserRole } from "@/lib/supabase/database.types";

/**
 * user_metadata is editable by the signed-in user and never grants a role.
 * readSupabaseUser copies vanta_identity.app_role() into app_metadata.role
 * after a verified Clerk session is accepted. A browser-supplied role is ignored.
 */
export function getSessionRole(user: User | null): UserRole | null {
  const role = user?.app_metadata?.role;
  return role === "athlete" || role === "coach" || role === "admin" ? role : null;
}

export function sessionHasAdminRole(user: User | null): boolean {
  return getSessionRole(user) === "admin";
}
