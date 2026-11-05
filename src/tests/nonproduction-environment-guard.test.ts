import { describe, expect, it } from "vitest";
import {
  SIMULATED_CLERK_ISSUER_HOST,
  VANTA_PRODUCTION_SUPABASE_PROJECT_REF,
  assertNonproductionEnvironment,
  collectClerkPreviewViolations,
  collectNonproductionEnvironmentViolations,
  hostedDataBinding,
} from "@/lib/identity/nonproduction-environment-guard.mjs";

const productionRef = VANTA_PRODUCTION_SUPABASE_PROJECT_REF;

describe("nonproduction environment guard", () => {
  it("accepts an empty shell and synthetic athlete records", () => {
    expect(
      collectNonproductionEnvironmentViolations(
        {
          NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:55432",
          CLERK_SECRET_KEY: "sk_test_clerk_development",
          STRIPE_SECRET_KEY: "sk_test_billing",
          NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_billing",
        },
        {
          athleteRecords: [
            { id: "11111111-1111-4111-8111-111111111111", environment: "synthetic" },
          ],
        }
      )
    ).toEqual([]);
  });

  it("rejects the Vanta production Supabase project and database host", () => {
    const violations = collectNonproductionEnvironmentViolations({
      NEXT_PUBLIC_SUPABASE_URL: `https://${productionRef}.supabase.co`,
      POSTGRES_HOST: `db.${productionRef}.supabase.co`,
      SUPABASE_SERVICE_ROLE_KEY: jwtWithRef(productionRef),
    });

    expect(violations).toEqual([
      { code: "production_supabase_project", key: "NEXT_PUBLIC_SUPABASE_URL" },
      { code: "production_database", key: "POSTGRES_HOST" },
      { code: "production_supabase_project", key: "SUPABASE_SERVICE_ROLE_KEY" },
    ]);
  });

  it("rejects production Clerk keys and live billing credentials", () => {
    const violations = collectNonproductionEnvironmentViolations({
      CLERK_SECRET_KEY: "sk_live_clerk",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_clerk",
      STRIPE_SECRET_KEY: "sk_live_billing",
      STRIPE_RESTRICTED_KEY: "rk_live_billing",
      NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_live_billing",
    });

    expect(violations.map((violation) => violation.code)).toEqual([
      "production_clerk_key",
      "production_clerk_key",
      "live_billing_credential",
      "live_billing_credential",
      "live_billing_credential",
    ]);
    expect(JSON.stringify(violations)).not.toContain("sk_live_clerk");
  });

  it("rejects sibling live projects and a simulated Clerk issuer for the preview", () => {
    const violations = collectClerkPreviewViolations({
      VANTA_PREVIEW_SUPABASE_PROJECT_REF: "lmcngclletjzukksyszp",
      NEXT_PUBLIC_SUPABASE_URL: "https://lmcngclletjzukksyszp.supabase.co",
      CLERK_SECRET_KEY: "sk_test_placeholder",
      CLERK_ISSUER_DOMAIN: SIMULATED_CLERK_ISSUER_HOST,
      SUPABASE_JWT_SECRET: "present",
    });
    const codes = violations.map((violation) => violation.code);
    expect(codes).toContain("live_project_selected");
    expect(codes).toContain("clerk_issuer_not_development");
    expect(codes).toContain("copied_jwt_secret");
  });

  it("accepts an explicit Clerk development preview target", () => {
    expect(
      collectClerkPreviewViolations({
        VANTA_PREVIEW_SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst",
        NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
        CLERK_SECRET_KEY: "sk_test_development_placeholder",
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_development_placeholder",
        CLERK_ISSUER_DOMAIN: "vanta-clerk-preview.clerk.accounts.dev",
      })
    ).toEqual([]);
  });

  it("classifies a preview binding without returning secret values", () => {
    const isolated = hostedDataBinding({
      VANTA_PREVIEW_SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst",
      NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
      CLERK_SECRET_KEY: "sk_test_development_placeholder",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_development_placeholder",
      CLERK_ISSUER_DOMAIN: "vanta-clerk-preview.clerk.accounts.dev",
    });
    expect(isolated.binding).toBe("isolated-preview");
    expect(JSON.stringify(isolated)).not.toContain("sk_test_development_placeholder");

    const denied = hostedDataBinding({
      VANTA_PREVIEW_SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst",
      NEXT_PUBLIC_SUPABASE_URL: `https://${productionRef}.supabase.co`,
      CLERK_SECRET_KEY: "sk_test_development_placeholder",
      CLERK_ISSUER_DOMAIN: "vanta-clerk-preview.clerk.accounts.dev",
    });
    expect(denied.binding).toBe("denied");
  });

  it("rejects production athlete records without inspecting editable role metadata", () => {
    const violations = collectNonproductionEnvironmentViolations(
      {},
      {
        athleteRecords: [
          { id: "11111111-1111-4111-8111-111111111111", environment: "synthetic" },
          { environment: "production", role: "coach" },
        ],
      }
    );

    expect(violations).toEqual([{ code: "production_athlete_record", key: "athleteRecords" }]);
    expect(() =>
      assertNonproductionEnvironment(
        {},
        { containsProductionAthleteRecords: true }
      )
    ).toThrow(/Nonproduction environment guard rejected/);
  });
});

function jwtWithRef(ref: string): string {
  const payload = Buffer.from(JSON.stringify({ ref, role: "service_role" })).toString("base64url");
  return `header.${payload}.signature`;
}
