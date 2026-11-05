import { describe, expect, it } from "vitest";
import {
  SHARED_CLERK_DEVELOPMENT_ISSUER,
  allowedClerkIssuer,
} from "@/lib/identity/clerk-issuer";
import { VANTA_PRODUCTION_SUPABASE_PROJECT_REF } from "@/lib/identity/nonproduction-environment-guard.mjs";

const productionIssuer = "https://clerk.athletehouze.com";

describe("Clerk issuer separation", () => {
  it("allows the shared Development issuer only outside production", () => {
    expect(
      allowedClerkIssuer({
        claimsIssuer: SHARED_CLERK_DEVELOPMENT_ISSUER,
        configuredDomain: "outgoing-mite-62.clerk.accounts.dev",
        nodeEnv: "development",
      })
    ).toBe(SHARED_CLERK_DEVELOPMENT_ISSUER);
  });

  it("allows the shared Development issuer on a Vercel preview", () => {
    expect(
      allowedClerkIssuer({
        claimsIssuer: SHARED_CLERK_DEVELOPMENT_ISSUER,
        configuredDomain: "outgoing-mite-62.clerk.accounts.dev",
        vercelEnv: "preview",
        nodeEnv: "production",
      })
    ).toBe(SHARED_CLERK_DEVELOPMENT_ISSUER);
  });

  it("rejects the Development issuer for production runtime and the production database", () => {
    expect(
      allowedClerkIssuer({
        claimsIssuer: SHARED_CLERK_DEVELOPMENT_ISSUER,
        configuredDomain: "clerk.athletehouze.com",
        vercelEnv: "production",
      })
    ).toBeNull();
    expect(
      allowedClerkIssuer({
        claimsIssuer: SHARED_CLERK_DEVELOPMENT_ISSUER,
        configuredDomain: SHARED_CLERK_DEVELOPMENT_ISSUER,
        nodeEnv: "production",
      })
    ).toBeNull();
    expect(
      allowedClerkIssuer({
        claimsIssuer: SHARED_CLERK_DEVELOPMENT_ISSUER,
        configuredDomain: "clerk.athletehouze.com",
        nodeEnv: "development",
        supabaseUrl: `https://${VANTA_PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`,
        productionProjectRef: VANTA_PRODUCTION_SUPABASE_PROJECT_REF,
      })
    ).toBeNull();
  });

  it("rejects a production issuer while the app is outside production", () => {
    expect(
      allowedClerkIssuer({
        claimsIssuer: productionIssuer,
        configuredDomain: "clerk.athletehouze.com",
        nodeEnv: "development",
      })
    ).toBeNull();
  });

  it("accepts a configured production issuer only when the token matches", () => {
    expect(
      allowedClerkIssuer({
        claimsIssuer: productionIssuer,
        configuredDomain: "clerk.athletehouze.com",
        vercelEnv: "production",
      })
    ).toBe(productionIssuer);
    expect(
      allowedClerkIssuer({
        claimsIssuer: "https://other.example.com",
        configuredDomain: "clerk.athletehouze.com",
        vercelEnv: "production",
      })
    ).toBeNull();
  });
});
