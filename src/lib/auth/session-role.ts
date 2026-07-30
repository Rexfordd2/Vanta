import type { User } from "@supabase/supabase-js";
import type { UserRole } from "@/lib/supabase/database.types";

/**
 * Vanta role from the Supabase session JWT.
 *
 * Prefer **`app_metadata.role`** (service-role–managed, not user-editable) when
 * present, then fall back to **`user_metadata.role`** so route guards, login
 * redirects, and `/api/invite` stay aligned after sign-up.
 *
 * Operational note: grant admin by setting either metadata's `role` to `"admin"`
 * (Supabase Dashboard → Authentication → Users, or Admin API). Keeping
 * `profiles.role` in sync is optional for UX/queries but does **not** gate `/internal/*`.
 */
export function getSessionRole(user: User | null): UserRole | null {
  const app = user?.app_metadata?.role;
  if (app === "athlete" || app === "coach" || app === "admin") return app;
  const um = user?.user_metadata?.role;
  if (um === "athlete" || um === "coach" || um === "admin") return um;
  return null;
}

/** True when the JWT carries admin role (`app_metadata` preferred). */
export function sessionHasAdminRole(user: User | null): boolean {
  return getSessionRole(user) === "admin";
}
