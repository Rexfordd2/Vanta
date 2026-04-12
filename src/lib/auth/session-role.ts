import type { User } from "@supabase/supabase-js";
import type { UserRole } from "@/lib/supabase/database.types";

/**
 * Vanta role from the Supabase session JWT (`user_metadata.role`).
 *
 * Single source of truth for route middleware and internal server actions:
 * we intentionally do **not** read `profiles.role` here — no DB round-trip,
 * and the same claim the edge sees is what server actions enforce.
 *
 * Operational note: grant admin by setting `user_metadata.role` to `"admin"`
 * (Supabase Dashboard → Authentication → Users, or Admin API). Keeping
 * `profiles.role` in sync is optional for UX/queries but does **not** gate `/internal/*`.
 */
export function getSessionRole(user: User | null): UserRole | null {
  const r = user?.user_metadata?.role;
  if (r === "athlete" || r === "coach" || r === "admin") return r;
  return null;
}

/** True when the JWT carries `user_metadata.role === "admin"`. */
export function sessionHasAdminRole(user: User | null): boolean {
  return getSessionRole(user) === "admin";
}
