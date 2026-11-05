import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { clerkProvisionPayload, verifiedProfileWrite } from "@/lib/identity/clerk-profile-provision";
import { verifiedClerkPrimaryEmail } from "@/lib/identity/clerk-verified-email";

const issuer = "https://outgoing-mite-62.clerk.accounts.dev";
const profileId = "8d5f6c2a-1b2c-4d3e-8f90-123456789abc";

describe("clerk profile email provisioning", () => {
  it("builds a new sign-in payload from the verified email and no role", () => {
    const payload = clerkProvisionPayload({
      issuer,
      clerkSub: "user_athlete_a",
      email: "Athlete.A+clerk_test@example.com",
      fullName: "Athlete A",
    });
    expect(payload).toEqual({
      p_issuer: issuer,
      p_clerk_sub: "user_athlete_a",
      p_email: "athlete.a+clerk_test@example.com",
      p_full_name: "Athlete A",
    });
    expect(payload).not.toHaveProperty("p_role");
    expect(payload).not.toHaveProperty("role");
  });

  it("accepts a returning sign-in when readback matches the verified email", () => {
    expect(
      verifiedProfileWrite({
        profileId,
        storedEmail: "athlete.a+clerk_test@example.com",
        expectedEmail: "athlete.a+clerk_test@example.com",
      }),
    ).toEqual({ ok: true, profileId });
  });

  it("accepts a verified email change only after the stored row matches the new address", () => {
    expect(
      verifiedProfileWrite({
        profileId,
        storedEmail: "athlete.a.renamed+clerk_test@example.com",
        expectedEmail: "Athlete.A.Renamed+clerk_test@example.com",
      }).ok,
    ).toBe(true);
    expect(
      verifiedProfileWrite({
        profileId,
        storedEmail: "athlete.a+clerk_test@example.com",
        expectedEmail: "athlete.a.renamed+clerk_test@example.com",
      }),
    ).toEqual({ ok: false, error: "profile-provision-failed" });
  });

  it("rejects an absent or unverified email before any database write", () => {
    expect(verifiedClerkPrimaryEmail({ primaryEmailAddressId: null, emailAddresses: [] })).toBeNull();
    expect(() =>
      clerkProvisionPayload({
        issuer,
        clerkSub: "user_athlete_a",
        email: "",
        fullName: "Athlete A",
      }),
    ).toThrow(/verified email missing/);
    expect(() =>
      clerkProvisionPayload({
        issuer,
        clerkSub: "user_athlete_a",
        email: "clerk-user_athlete_a@users.vanta.invalid",
        fullName: "Athlete A",
      }),
    ).toThrow(/verified email missing/);
  });

  it("refuses a browser-supplied subject that looks like an email or role claim", () => {
    expect(() =>
      clerkProvisionPayload({
        issuer,
        clerkSub: "athlete.a+clerk_test@example.com",
        email: "athlete.a+clerk_test@example.com",
        fullName: "Athlete A",
      }),
    ).toThrow(/clerk subject refused/);
  });

  it("treats a successful response without a matching stored email as a write failure", () => {
    expect(
      verifiedProfileWrite({
        profileId,
        storedEmail: "clerk-user_athlete_a@users.vanta.invalid",
        expectedEmail: "athlete.a+clerk_test@example.com",
      }),
    ).toEqual({ ok: false, error: "profile-provision-failed" });
    expect(
      verifiedProfileWrite({
        profileId: null,
        storedEmail: "athlete.a+clerk_test@example.com",
        expectedEmail: "athlete.a+clerk_test@example.com",
      }),
    ).toEqual({ ok: false, error: "profile-provision-failed" });
    expect(
      verifiedProfileWrite({
        profileId,
        storedEmail: null,
        expectedEmail: "athlete.a+clerk_test@example.com",
      }),
    ).toEqual({ ok: false, error: "profile-provision-failed" });
  });

  it("does not treat a minimal patch response as proof of the stored email", () => {
    const route = fs.readFileSync(
      path.join(process.cwd(), "src/app/auth/clerk/continue/route.ts"),
      "utf8",
    );
    const migration = fs.readFileSync(
      path.join(process.cwd(), "supabase/migrations/20261105192723_clerk_profile_email_sync.sql"),
      "utf8",
    );
    expect(route).not.toContain("users.vanta.invalid");
    expect(route).not.toContain("return=minimal");
    expect(route).toContain("verifiedProfileWrite");
    expect(migration).toContain("set email = v_email");
    expect(migration).not.toContain("set role");
  });
});
