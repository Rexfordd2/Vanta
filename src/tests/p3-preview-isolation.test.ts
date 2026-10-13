import { describe, expect, it } from "vitest";
import {
  P3_HMAC_PROVENANCE,
  P3_REPORTING_APPROVAL,
  P3_SUPABASE_KEY_PROVENANCE,
  p3LaunchStatusFailures,
  p3SecretFingerprint,
  p3VantaPreviewEnvFailures,
  supabaseJwtClaims,
  supabaseRefFromUrl,
} from "../../scripts/lib/p3-preview-isolation.mjs";
import { runReleaseEnvPreflight } from "@/lib/env/release-preflight";

const P3_REF = "p3syntheticref000000";
const VANTA_PROD = "puwjpnmlfwaxtrjtxxsj";
const GAMESPEED_PROD = "juyggnkcwfwdbhguzdgn";
const APP_ORIGIN = "https://vanta-git-cursor-p3-authenticated-acceptance-b303-athleteledger.vercel.app";
const HOUZE_REPORT = "https://athlete-houze-git-cursor-p3-authenticated-ac-123abc-athleteledger.vercel.app/api/app-reports";
const HMAC = "synthetic-hmac-value-that-is-long-enough-000";

function jwt(claims: Record<string, unknown>): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode(claims)}.sentinelsignature`;
}

function p3Env(overrides: Record<string, string | undefined> = {}) {
  return {
    NEXT_PUBLIC_SUPABASE_URL: `https://${P3_REF}.supabase.co`,
    P3_SUPABASE_PROJECT_REF: P3_REF,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt({ ref: P3_REF, role: "anon" }),
    SUPABASE_SERVICE_ROLE_KEY: jwt({ ref: P3_REF, role: "service_role" }),
    NEXT_PUBLIC_APP_URL: APP_ORIGIN,
    NEXT_PUBLIC_DEMO_MODE: "false",
    NEXT_PUBLIC_BILLING_ENABLED: "false",
    NEXT_PUBLIC_ENABLE_LIVE_CAMERA: "false",
    ATHLETE_HOUZE_REPORTING_MODE: "off",
    ...overrides,
  };
}

const canary = {
  ATHLETE_HOUZE_REPORTING_MODE: "canary",
  ATHLETE_HOUZE_REPORT_URL: HOUZE_REPORT,
  ATHLETE_HOUZE_REPORT_HMAC_SECRET: HMAC,
  P3_HMAC_PROVENANCE,
  P3_HOUZE_HMAC_FINGERPRINT: p3SecretFingerprint(HMAC),
  P3_REPORTING_APPROVAL,
};

const joined = (list: string[]) => list.join("\n");

describe("existing release preflight is not a P3 isolation check", () => {
  it("passes the production Supabase project and fails an isolated one", () => {
    const base = {
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "a",
      SUPABASE_SERVICE_ROLE_KEY: "b",
      INTERNAL_READINESS_SECRET: "readiness-secret-value-32chars-min",
      NEXT_PUBLIC_DEMO_MODE: "false",
    };
    const production = runReleaseEnvPreflight({
      mode: "preview",
      env: { ...base, NEXT_PUBLIC_SUPABASE_URL: `https://${VANTA_PROD}.supabase.co` },
    });
    const isolated = runReleaseEnvPreflight({
      mode: "preview",
      env: { ...base, NEXT_PUBLIC_SUPABASE_URL: `https://${P3_REF}.supabase.co` },
    });
    expect(production.ok).toBe(true);
    expect(isolated.ok).toBe(false);
    expect(joined(p3VantaPreviewEnvFailures(p3Env({ NEXT_PUBLIC_SUPABASE_URL: `https://${VANTA_PROD}.supabase.co` })))).toContain("Vanta production");
  });
});

describe("P3 Vanta Preview variables", () => {
  it("accepts an isolated configuration with reporting off", () => {
    expect(p3VantaPreviewEnvFailures(p3Env())).toEqual([]);
  });

  it("accepts approved canary reporting to the P3 Houze preview", () => {
    expect(p3VantaPreviewEnvFailures(p3Env(canary))).toEqual([]);
  });

  it.each([
    ["Vanta production URL", { NEXT_PUBLIC_SUPABASE_URL: `https://${VANTA_PROD}.supabase.co` }, "Vanta production"],
    ["GameSpeed production URL", { NEXT_PUBLIC_SUPABASE_URL: `https://${GAMESPEED_PROD}.supabase.co` }, "GameSpeed production"],
    ["frozen ref named as P3", { P3_SUPABASE_PROJECT_REF: VANTA_PROD }, "names a frozen project"],
    ["missing P3 ref", { P3_SUPABASE_PROJECT_REF: undefined }, "P3_SUPABASE_PROJECT_REF is missing"],
    ["URL for another project", { NEXT_PUBLIC_SUPABASE_URL: "https://otherprojectref00000.supabase.co" }, "does not match P3_SUPABASE_PROJECT_REF"],
    ["http Supabase URL", { NEXT_PUBLIC_SUPABASE_URL: `http://${P3_REF}.supabase.co` }, "is not https://<ref>.supabase.co"],
    ["anon key from production", { NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt({ ref: VANTA_PROD, role: "anon" }) }, "frozen Supabase project"],
    ["anon key from another project", { NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt({ ref: "otherprojectref00000", role: "anon" }) }, "different project"],
    ["service role pasted as anon", { NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt({ ref: P3_REF, role: "service_role" }) }, "does not carry role anon"],
    ["service role from GameSpeed", { SUPABASE_SERVICE_ROLE_KEY: jwt({ ref: GAMESPEED_PROD, role: "service_role" }) }, "frozen Supabase project"],
    ["opaque key without provenance", { NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_sentinel" }, "is opaque"],
    ["browser-exposed service role", { NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY: "sentinel" }, "exposes a server credential"],
    ["missing app URL", { NEXT_PUBLIC_APP_URL: undefined }, "https origin"],
    ["beta alias app URL", { NEXT_PUBLIC_APP_URL: "https://vanta-beta.vercel.app" }, "beta alias"],
    ["other team app URL", { NEXT_PUBLIC_APP_URL: "https://vanta-git-x-someoneelse.vercel.app" }, "not a vanta Vercel preview"],
    ["Houze origin as app URL", { NEXT_PUBLIC_APP_URL: "https://athlete-houze-git-x-athleteledger.vercel.app" }, "not a vanta Vercel preview"],
    ["demo mode unset", { NEXT_PUBLIC_DEMO_MODE: undefined }, "NEXT_PUBLIC_DEMO_MODE must be exactly false"],
    ["demo mode on", { NEXT_PUBLIC_DEMO_MODE: "true" }, "NEXT_PUBLIC_DEMO_MODE must be exactly false"],
    ["billing on", { NEXT_PUBLIC_BILLING_ENABLED: "true" }, "NEXT_PUBLIC_BILLING_ENABLED must be exactly false"],
    ["live camera on", { NEXT_PUBLIC_ENABLE_LIVE_CAMERA: "1" }, "NEXT_PUBLIC_ENABLE_LIVE_CAMERA must be exactly false"],
    ["reporting mode unset", { ATHLETE_HOUZE_REPORTING_MODE: undefined }, "must be off until both previews are approved"],
    ["report URL at production Houze, even while off", { ATHLETE_HOUZE_REPORT_URL: "https://athletehouze.com/api/app-reports" }, "production Athlete Houze"],
    ["report URL at legacy beta", { ATHLETE_HOUZE_REPORT_URL: "https://beta.athletehouze.com/api/app-reports" }, "legacy football-beta preview"],
    ["canary without approval", { ...canary, P3_REPORTING_APPROVAL: undefined }, "without P3_REPORTING_APPROVAL"],
    ["canary to production", { ...canary, ATHLETE_HOUZE_REPORT_URL: "https://www.athletehouze.com/api/app-reports" }, "production Athlete Houze"],
    ["canary to the wrong path", { ...canary, ATHLETE_HOUZE_REPORT_URL: HOUZE_REPORT.replace("/api/app-reports", "/api/other") }, "exactly /api/app-reports"],
    ["canary without URL", { ...canary, ATHLETE_HOUZE_REPORT_URL: undefined }, "requires ATHLETE_HOUZE_REPORT_URL"],
    ["canary with short HMAC", { ...canary, ATHLETE_HOUZE_REPORT_HMAC_SECRET: "short" }, "at least 32 characters"],
    ["canary HMAC not fresh", { ...canary, P3_HMAC_PROVENANCE: undefined }, "P3_HMAC_PROVENANCE"],
    ["canary HMAC differs from Houze", { ...canary, P3_HOUZE_HMAC_FINGERPRINT: "000000000000" }, "does not match the Houze preview fingerprint"],
  ])("refuses %s", (_label, overrides, expected) => {
    const text = joined(p3VantaPreviewEnvFailures(p3Env(overrides)));
    expect(text).toContain(expected);
    expect(text).not.toContain("sentinel");
    expect(text).not.toContain(HMAC);
  });

  it("accepts opaque keys only with the provenance attestation", () => {
    expect(
      p3VantaPreviewEnvFailures(
        p3Env({
          NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_x",
          SUPABASE_SERVICE_ROLE_KEY: "sb_secret_x",
          P3_SUPABASE_KEY_PROVENANCE,
        }),
      ),
    ).toEqual([]);
  });

  it("parses refs and JWT claims without verification", () => {
    expect(supabaseRefFromUrl(`https://${P3_REF}.supabase.co`)).toBe(P3_REF);
    expect(supabaseRefFromUrl("https://example.com")).toBeNull();
    expect(supabaseJwtClaims(jwt({ ref: P3_REF, role: "anon" }))).toMatchObject({ ref: P3_REF, role: "anon" });
    expect(supabaseJwtClaims("sb_publishable_x")).toBeNull();
  });
});

describe("P3 hosted launch status", () => {
  const good = {
    deployment: {
      demoMode: false,
      demoModeSetting: "false",
      supabaseProjectHost: `${P3_REF}.supabase.co`,
      supabaseAnonKeyConfigured: true,
      configuredAppOrigin: APP_ORIGIN,
      appVersion: "synthetic",
    },
    billing: { status: "disabled" },
  };
  const expected = { supabaseRef: P3_REF, appOrigin: APP_ORIGIN };

  it("accepts the isolated preview", () => {
    expect(p3LaunchStatusFailures(good, expected)).toEqual([]);
  });

  it("refuses the last observed preview state on the production project", () => {
    const text = joined(
      p3LaunchStatusFailures(
        { ...good, deployment: { ...good.deployment, supabaseProjectHost: `${VANTA_PROD}.supabase.co`, demoModeSetting: "unset" } },
        expected,
      ),
    );
    expect(text).toContain("supabaseProjectHost is Vanta production");
    expect(text).toContain("not the named P3 project");
    expect(text).toContain("demo mode is not explicitly false");
  });

  it("refuses staged billing, a different origin, and an SSO body", () => {
    expect(joined(p3LaunchStatusFailures({ ...good, billing: { status: "staged" } }, expected))).toContain("billing.status");
    expect(joined(p3LaunchStatusFailures(good, { ...expected, appOrigin: "https://vanta-beta.vercel.app" }))).toContain("configuredAppOrigin");
    expect(joined(p3LaunchStatusFailures("<html>Vercel Authentication</html>", expected))).toContain("not a JSON object");
  });
});
