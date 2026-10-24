import { describe, expect, it } from "vitest";
import { getSessionRole, sessionHasAdminRole } from "@/lib/auth/session-role";
import type { User } from "@supabase/supabase-js";

function userWithRoles(appRole: unknown, userRole?: unknown): User {
  return {
    id: "u1",
    app_metadata: { role: appRole },
    user_metadata: { role: userRole },
    aud: "authenticated",
    created_at: "",
  } as User;
}

describe("session-role — trusted claims only", () => {
  it("returns null for an absent user", () => {
    expect(getSessionRole(null)).toBeNull();
    expect(sessionHasAdminRole(null)).toBe(false);
  });

  it("accepts athlete, coach and admin only from service-owned app_metadata", () => {
    for (const role of ["athlete", "coach", "admin"] as const) {
      expect(getSessionRole(userWithRoles(role))).toBe(role);
    }
  });

  it("never trusts user-editable roles when app_metadata is missing", () => {
    for (const spoofedRole of ["athlete", "coach", "admin"]) {
      expect(getSessionRole(userWithRoles(undefined, spoofedRole))).toBeNull();
      expect(sessionHasAdminRole(userWithRoles(undefined, spoofedRole))).toBe(false);
    }
  });

  it("prefers service-managed role when user_metadata disagrees", () => {
    expect(getSessionRole(userWithRoles("coach", "admin"))).toBe("coach");
    expect(sessionHasAdminRole(userWithRoles("coach", "admin"))).toBe(false);
    expect(getSessionRole(userWithRoles("athlete", "coach"))).toBe("athlete");
  });

  it("rejects unknown or empty app_metadata roles", () => {
    for (const role of [undefined, null, "", "superadmin", "administrator", false]) {
      expect(getSessionRole(userWithRoles(role, "admin"))).toBeNull();
    }
  });

  it("elevates to admin only when app_metadata explicitly contains admin", () => {
    expect(sessionHasAdminRole(userWithRoles("admin", "athlete"))).toBe(true);
    expect(sessionHasAdminRole(userWithRoles("coach", "admin"))).toBe(false);
  });
});
