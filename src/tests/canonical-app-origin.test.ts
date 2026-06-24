import { describe, expect, it, beforeEach, afterEach } from "vitest";
import {
  buildCanonicalAbsoluteUrl,
  getCanonicalHost,
  isLocalDevHost,
  isVercelDeploymentHost,
  parseConfiguredAppOrigin,
  shouldEnforceCanonicalHost,
  shouldUseCanonicalAbsoluteRedirects,
} from "@/lib/server/canonical-app-origin";

describe("canonical app origin", () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    process.env = { ...envBackup, NODE_ENV: "test" };
    delete process.env.NEXT_PUBLIC_DEMO_MODE;
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL;
    delete process.env.NEXT_PUBLIC_APP_URL;
  });

  afterEach(() => {
    process.env = envBackup;
  });

  it("parses NEXT_PUBLIC_APP_URL origin", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://vanta-beta.vercel.app/";
    expect(parseConfiguredAppOrigin()).toBe("https://vanta-beta.vercel.app");
    expect(getCanonicalHost()).toBe("vanta-beta.vercel.app");
  });

  it("detects vercel deployment hosts", () => {
    expect(isVercelDeploymentHost("vanta-7o4z6pi1c-athleteledger.vercel.app")).toBe(true);
    expect(isVercelDeploymentHost("vanta-beta.vercel.app")).toBe(true);
    expect(isVercelDeploymentHost("vanta.app")).toBe(false);
  });

  it("enforces canonical host for stale production deployment URLs", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://vanta-beta.vercel.app";
    process.env.VERCEL_ENV = "production";
    expect(
      shouldEnforceCanonicalHost("vanta-7o4z6pi1c-athleteledger.vercel.app")
    ).toBe(true);
    expect(shouldEnforceCanonicalHost("vanta-beta.vercel.app")).toBe(false);
  });

  it("does not enforce on preview or localhost", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://vanta-beta.vercel.app";
    process.env.VERCEL_ENV = "preview";
    expect(
      shouldEnforceCanonicalHost("vanta-preview-abc-athleteledger.vercel.app")
    ).toBe(false);
    expect(shouldEnforceCanonicalHost("localhost")).toBe(false);
    expect(isLocalDevHost("127.0.0.1")).toBe(true);
  });

  it("does not enforce in demo mode", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://vanta-beta.vercel.app";
    process.env.VERCEL_ENV = "production";
    process.env.NEXT_PUBLIC_DEMO_MODE = "true";
    expect(
      shouldEnforceCanonicalHost("vanta-7o4z6pi1c-athleteledger.vercel.app")
    ).toBe(false);
  });

  it("builds canonical absolute URLs for auth redirects", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://vanta-beta.vercel.app";
    expect(buildCanonicalAbsoluteUrl("/app")).toBe("https://vanta-beta.vercel.app/app");
    expect(buildCanonicalAbsoluteUrl("/login?next=/app")).toBe(
      "https://vanta-beta.vercel.app/login?next=/app"
    );
  });

  it("enables absolute redirects in production when canonical origin is set", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://vanta-beta.vercel.app";
    process.env.VERCEL_ENV = "production";
    expect(shouldUseCanonicalAbsoluteRedirects()).toBe(true);
    process.env.VERCEL_ENV = "preview";
    expect(shouldUseCanonicalAbsoluteRedirects()).toBe(false);
  });
});
