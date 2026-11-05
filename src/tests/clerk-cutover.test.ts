import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { demoAuthBypassAllowed } from "@/lib/auth/demo-mode";
import { VANTA_PRODUCTION_SUPABASE_PROJECT_REF } from "@/lib/identity/nonproduction-environment-guard.mjs";

describe("demo authentication bypass", () => {
  it("requires an explicit server flag outside production", () => {
    expect(demoAuthBypassAllowed({ NEXT_PUBLIC_DEMO_MODE: "true" })).toBe(false);
    expect(
      demoAuthBypassAllowed({
        NEXT_PUBLIC_DEMO_MODE: "true",
        VANTA_ALLOW_DEMO_MODE: "true",
        NODE_ENV: "test",
        NEXT_PUBLIC_SUPABASE_URL: "https://preview.example.test",
      })
    ).toBe(true);
    expect(
      demoAuthBypassAllowed({
        NEXT_PUBLIC_DEMO_MODE: "true",
        VANTA_ALLOW_DEMO_MODE: "true",
        NODE_ENV: "production",
      })
    ).toBe(false);
    expect(
      demoAuthBypassAllowed({
        NEXT_PUBLIC_DEMO_MODE: "true",
        VANTA_ALLOW_DEMO_MODE: "true",
        NODE_ENV: "test",
        NEXT_PUBLIC_SUPABASE_URL: `https://${VANTA_PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`,
      })
    ).toBe(false);
  });
});

describe("retired password login", () => {
  it("does not call Supabase password sign-in", () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), "src/app/(auth)/actions.ts"),
      "utf8"
    );
    expect(source).not.toContain("signInWithPassword");
    expect(source).not.toContain("resetPasswordForEmail");
    expect(source).toContain("password-login-retired");
  });
});
