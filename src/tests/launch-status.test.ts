import { describe, it, expect, afterEach } from "vitest";
import {
  configuredAppOriginFromEnv,
  demoModeSettingFromEnv,
  getLaunchStatusPayload,
  supabaseProjectHostFromEnv,
} from "@/lib/server/launch-status";

describe("launch status payload", () => {
  afterEach(() => {
    delete process.env.NEXT_PUBLIC_DEMO_MODE;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_PRICE_FOUNDING_COACH_MONTHLY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
    delete process.env.NEXT_PUBLIC_ANALYTICS_ENDPOINT;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  });

  it("reports demoMode true only when NEXT_PUBLIC_DEMO_MODE is exactly true", () => {
    process.env.NEXT_PUBLIC_DEMO_MODE = "true";
    expect(getLaunchStatusPayload().deployment.demoMode).toBe(true);
    expect(getLaunchStatusPayload().deployment.demoModeSetting).toBe("true");
    process.env.NEXT_PUBLIC_DEMO_MODE = "false";
    expect(getLaunchStatusPayload().deployment.demoMode).toBe(false);
    expect(getLaunchStatusPayload().deployment.demoModeSetting).toBe("false");
  });

  it("reports demoModeSetting unset when NEXT_PUBLIC_DEMO_MODE is absent", () => {
    expect(demoModeSettingFromEnv()).toBe("unset");
    expect(getLaunchStatusPayload().deployment.demoModeSetting).toBe("unset");
  });

  it("reports supabaseAnonKeyConfigured from NEXT_PUBLIC_SUPABASE_ANON_KEY", () => {
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon";
    expect(getLaunchStatusPayload().deployment.supabaseAnonKeyConfigured).toBe(
      true
    );
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    expect(getLaunchStatusPayload().deployment.supabaseAnonKeyConfigured).toBe(
      false
    );
  });

  it("parses supabase host from NEXT_PUBLIC_SUPABASE_URL", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abc123.supabase.co";
    expect(supabaseProjectHostFromEnv()).toBe("abc123.supabase.co");
    expect(getLaunchStatusPayload().deployment.supabaseProjectHost).toBe(
      "abc123.supabase.co"
    );
  });

  it("parses configured app origin without path noise", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com/trailing/junk";
    expect(configuredAppOriginFromEnv()).toBe("https://app.example.com");
    expect(getLaunchStatusPayload().deployment.configuredAppOrigin).toBe(
      "https://app.example.com"
    );
  });
});
