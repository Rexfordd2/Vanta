import { describe, expect, it } from "vitest";
import { getSessionRole, sessionHasAdminRole } from "@/lib/auth/session-role";
import type { User } from "@supabase/supabase-js";

function userWithRole(role: unknown): User {
  return {
    id: "u1",
    app_metadata: {},
    user_metadata: { role },
    aud: "authenticated",
    created_at: "",
  } as User;
}

describe("session-role", () => {
  it("getSessionRole returns null when user is null", () => {
    expect(getSessionRole(null)).toBeNull();
  });

  it("getSessionRole accepts athlete, coach, admin", () => {
    expect(getSessionRole(userWithRole("athlete"))).toBe("athlete");
    expect(getSessionRole(userWithRole("coach"))).toBe("coach");
    expect(getSessionRole(userWithRole("admin"))).toBe("admin");
  });

  it("prefers app_metadata.role when both are set", () => {
    const user = {
      id: "u1",
      app_metadata: { role: "coach" },
      user_metadata: { role: "athlete" },
      aud: "authenticated",
      created_at: "",
    } as User;
    expect(getSessionRole(user)).toBe("coach");
  });

  it("falls back to user_metadata when app_metadata.role is absent", () => {
    const user = {
      id: "u1",
      app_metadata: {},
      user_metadata: { role: "coach" },
      aud: "authenticated",
      created_at: "",
    } as User;
    expect(getSessionRole(user)).toBe("coach");
  });

  it("getSessionRole rejects unknown role strings", () => {
    expect(getSessionRole(userWithRole("superadmin"))).toBeNull();
    expect(getSessionRole(userWithRole(""))).toBeNull();
    expect(getSessionRole(userWithRole(undefined))).toBeNull();
  });

  it("sessionHasAdminRole is true only for admin JWT", () => {
    expect(sessionHasAdminRole(null)).toBe(false);
    expect(sessionHasAdminRole(userWithRole("coach"))).toBe(false);
    expect(sessionHasAdminRole(userWithRole("athlete"))).toBe(false);
    expect(sessionHasAdminRole(userWithRole("admin"))).toBe(true);
  });
});
