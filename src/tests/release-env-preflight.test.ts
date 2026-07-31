import { describe, expect, it } from "vitest";
import {
  VANTA_EXPECTED_SUPABASE_PROJECT_REF,
  formatReleaseEnvPreflight,
  redactSecretsInText,
  runReleaseEnvPreflight,
  supabaseProjectRefFromUrl,
} from "@/lib/env/release-preflight";

const GOOD_PREVIEW = {
  NEXT_PUBLIC_SUPABASE_URL: `https://${VANTA_EXPECTED_SUPABASE_PROJECT_REF}.supabase.co`,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.previewanon.signature",
  SUPABASE_SERVICE_ROLE_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.previewservice.signature",
  NEXT_PUBLIC_DEMO_MODE: "false",
  NEXT_PUBLIC_BILLING_ENABLED: "false",
  NEXT_PUBLIC_ENABLE_LIVE_CAMERA: "false",
  INTERNAL_READINESS_SECRET: "readiness-secret-value-32chars-min",
  NEXT_PUBLIC_APP_URL: "https://vanta-abc123-athleteledger.vercel.app",
};

describe("release environment preflight", () => {
  it("fails when Preview anon key is missing", () => {
    const { NEXT_PUBLIC_SUPABASE_ANON_KEY: _, ...rest } = GOOD_PREVIEW;
    const result = runReleaseEnvPreflight({ mode: "preview", env: rest });
    expect(result.ok).toBe(false);
    expect(
      result.checks.find((c) => c.id === "missing_public_anon_key")?.ok
    ).toBe(false);
  });

  it("fails when server service role key is missing", () => {
    const { SUPABASE_SERVICE_ROLE_KEY: _, ...rest } = GOOD_PREVIEW;
    const result = runReleaseEnvPreflight({ mode: "preview", env: rest });
    expect(result.ok).toBe(false);
    expect(
      result.checks.find((c) => c.id === "missing_server_service_role")?.ok
    ).toBe(false);
  });

  it("fails when demo mode is enabled in release mode", () => {
    const result = runReleaseEnvPreflight({
      mode: "preview",
      env: { ...GOOD_PREVIEW, NEXT_PUBLIC_DEMO_MODE: "true" },
    });
    expect(result.ok).toBe(false);
    expect(result.checks.find((c) => c.id === "demo_mode_enabled")?.ok).toBe(
      false
    );
  });

  it("fails when billing is enabled unexpectedly", () => {
    const result = runReleaseEnvPreflight({
      mode: "production",
      env: {
        ...GOOD_PREVIEW,
        NEXT_PUBLIC_APP_URL: "https://vanta-beta.vercel.app",
        NEXT_PUBLIC_BILLING_ENABLED: "true",
      },
    });
    expect(result.ok).toBe(false);
    expect(result.checks.find((c) => c.id === "billing_enabled")?.ok).toBe(
      false
    );
  });

  it("fails when live camera is enabled unexpectedly", () => {
    const result = runReleaseEnvPreflight({
      mode: "preview",
      env: { ...GOOD_PREVIEW, NEXT_PUBLIC_ENABLE_LIVE_CAMERA: "1" },
    });
    expect(result.ok).toBe(false);
    expect(
      result.checks.find((c) => c.id === "live_camera_enabled")?.ok
    ).toBe(false);
  });

  it("fails on incorrect Supabase project", () => {
    const result = runReleaseEnvPreflight({
      mode: "preview",
      env: {
        ...GOOD_PREVIEW,
        NEXT_PUBLIC_SUPABASE_URL: "https://otherproject123.supabase.co",
      },
    });
    expect(result.ok).toBe(false);
    expect(
      result.checks.find((c) => c.id === "supabase_project_mismatch")?.ok
    ).toBe(false);
  });

  it("fails when service-role is exposed through a public prefix", () => {
    const publicPrefix = "NEXT_PUBLIC_";
    const result = runReleaseEnvPreflight({
      mode: "preview",
      env: {
        ...GOOD_PREVIEW,
        [`${publicPrefix}SUPABASE_SERVICE_ROLE_KEY`]: "should-never-be-public",
      },
    });
    expect(result.ok).toBe(false);
    expect(
      result.checks.find((c) => c.id === "browser_exposed_service_role")?.ok
    ).toBe(false);
  });

  it("passes valid Preview configuration", () => {
    const result = runReleaseEnvPreflight({
      mode: "preview",
      env: GOOD_PREVIEW,
    });
    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);
  });

  it("passes valid Production configuration", () => {
    const result = runReleaseEnvPreflight({
      mode: "production",
      env: {
        ...GOOD_PREVIEW,
        NEXT_PUBLIC_APP_URL: "https://vanta-beta.vercel.app",
      },
    });
    expect(result.ok).toBe(true);
  });

  it("validates Preview app URL and documents beta-alias compensating control", () => {
    const betaApp = runReleaseEnvPreflight({
      mode: "preview",
      env: {
        ...GOOD_PREVIEW,
        NEXT_PUBLIC_APP_URL: "https://vanta-beta.vercel.app",
      },
    });
    expect(betaApp.ok).toBe(true);
    expect(
      betaApp.checks.find((c) => c.id === "production_url_as_preview_origin")
        ?.message
    ).toMatch(/Preview auth redirects use trusted deployment origin/);

    const invalid = runReleaseEnvPreflight({
      mode: "preview",
      env: { ...GOOD_PREVIEW, NEXT_PUBLIC_APP_URL: "not-a-url" },
    });
    expect(invalid.ok).toBe(false);
    expect(
      invalid.checks.find((c) => c.id === "invalid_preview_app_url")?.ok
    ).toBe(false);
  });

  it("error output contains no secret values", () => {
    const secret =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.supersecretvaluehere.signature";
    const result = runReleaseEnvPreflight({
      mode: "preview",
      env: {
        ...GOOD_PREVIEW,
        SUPABASE_SERVICE_ROLE_KEY: secret,
        NEXT_PUBLIC_DEMO_MODE: "true",
      },
    });
    const formatted = formatReleaseEnvPreflight(result);
    expect(formatted).not.toContain(secret);
    expect(formatted).not.toContain("supersecretvaluehere");
    expect(
      redactSecretsInText(`leak ${secret}`, {
        SUPABASE_SERVICE_ROLE_KEY: secret,
      })
    ).not.toContain(secret);
  });

  it("parses expected Supabase project ref", () => {
    expect(
      supabaseProjectRefFromUrl(
        `https://${VANTA_EXPECTED_SUPABASE_PROJECT_REF}.supabase.co`
      )
    ).toBe(VANTA_EXPECTED_SUPABASE_PROJECT_REF);
  });
});
