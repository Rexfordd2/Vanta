import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import {
  buildCanonicalAbsoluteUrl,
  getCanonicalHost,
  isLocalDevHost,
  isTrustedPreviewOrigin,
  isVercelDeploymentHost,
  parseConfiguredAppOrigin,
  resolveAuthEmailOrigin,
  resolveRequestOrigin,
  resolveTrustedVercelDeploymentOrigin,
  shouldEnforceCanonicalHost,
  shouldUseCanonicalAbsoluteRedirects,
} from "@/lib/server/canonical-app-origin";
import {
  isSafeRelativeRedirect,
  parseSafeReturnPath,
  sanitizeInternalRedirect,
  sanitizeReturnPath,
  withSafeReturnQuery,
} from "@/lib/trust/safe-redirect";

describe("canonical app origin", () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    process.env = { ...envBackup, NODE_ENV: "test" };
    delete process.env.NEXT_PUBLIC_DEMO_MODE;
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL;
    delete process.env.VERCEL_URL;
    delete process.env.VERCEL_BRANCH_URL;
    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    delete process.env.VERCEL_PROJECT_NAME;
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

  it("detects vercel deployment hosts for this project only", () => {
    expect(isVercelDeploymentHost("vanta-7o4z6pi1c-athleteledger.vercel.app")).toBe(true);
    expect(isVercelDeploymentHost("vanta-beta.vercel.app")).toBe(true);
    expect(isVercelDeploymentHost("vanta-git-fix-x-athleteledger.vercel.app")).toBe(true);
    expect(isVercelDeploymentHost("vanta.app")).toBe(false);
    expect(isVercelDeploymentHost("vercel.app.attacker.com")).toBe(false);
    expect(isVercelDeploymentHost("vanta-beta.vercel.app.attacker.com")).toBe(false);
    expect(isVercelDeploymentHost("athlete-ledger-abc-athleteledger.vercel.app")).toBe(false);
    expect(isVercelDeploymentHost("evil.vercel.app")).toBe(false);
  });

  it("rejects http public preview origins", () => {
    expect(
      isTrustedPreviewOrigin("http://vanta-abc-athleteledger.vercel.app")
    ).toBe(false);
    expect(
      isTrustedPreviewOrigin("https://vanta-abc-athleteledger.vercel.app")
    ).toBe(true);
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

describe("trusted origin policy — resolveRequestOrigin", () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    process.env = { ...envBackup, NODE_ENV: "test" };
    delete process.env.NEXT_PUBLIC_DEMO_MODE;
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL;
    delete process.env.VERCEL_URL;
    delete process.env.VERCEL_BRANCH_URL;
    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
  });

  afterEach(() => {
    process.env = envBackup;
  });

  it("keeps Preview auth on Preview host even when APP_URL is beta", () => {
    process.env.VERCEL_ENV = "preview";
    process.env.NEXT_PUBLIC_APP_URL = "https://vanta-beta.vercel.app";
    process.env.VERCEL_URL = "vanta-preview123-athleteledger.vercel.app";
    const req = new NextRequest(
      "https://vanta-preview123-athleteledger.vercel.app/app"
    );
    expect(resolveRequestOrigin(req)).toBe(
      "https://vanta-preview123-athleteledger.vercel.app"
    );
  });

  it("falls back to VERCEL_URL when no request host metadata match", () => {
    process.env.VERCEL_ENV = "preview";
    process.env.NEXT_PUBLIC_APP_URL = "https://vanta-beta.vercel.app";
    process.env.VERCEL_URL = "vanta-fallback-athleteledger.vercel.app";
    // Spoofed Host that is not this deployment
    const req = new NextRequest("https://evil.example/app", {
      headers: { host: "evil.example" },
    });
    expect(resolveRequestOrigin(req)).toBe(
      "https://vanta-fallback-athleteledger.vercel.app"
    );
  });

  it("falls back to VERCEL_BRANCH_URL when VERCEL_URL unset", () => {
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_BRANCH_URL =
      "vanta-git-fix-x-athleteledger.vercel.app";
    const req = new NextRequest("https://attacker.example/coach");
    expect(resolveRequestOrigin(req)).toBe(
      "https://vanta-git-fix-x-athleteledger.vercel.app"
    );
  });

  it("uses canonical origin in Production and ignores Host spoof", () => {
    process.env.VERCEL_ENV = "production";
    process.env.NEXT_PUBLIC_APP_URL = "https://vanta-beta.vercel.app";
    const req = new NextRequest("https://attacker.example/app", {
      headers: {
        host: "attacker.example",
        "x-forwarded-host": "attacker.example",
      },
    });
    expect(resolveRequestOrigin(req)).toBe("https://vanta-beta.vercel.app");
  });

  it("ignores attacker-controlled forwarded host in Production", () => {
    process.env.VERCEL_ENV = "production";
    process.env.NEXT_PUBLIC_APP_URL = "https://vanta-beta.vercel.app";
    const req = new NextRequest("https://vanta-beta.vercel.app/app", {
      headers: {
        "x-forwarded-host": "evil.example",
        "x-forwarded-proto": "https",
      },
    });
    expect(resolveRequestOrigin(req)).toBe("https://vanta-beta.vercel.app");
  });

  it("allows localhost only in development/test", () => {
    const req = new NextRequest("http://localhost:3000/app");
    expect(resolveRequestOrigin(req)).toBe("http://localhost:3000");
  });

  it("denies arbitrary LAN hosts in development", () => {
    const req = new NextRequest("http://192.168.1.10:3000/app");
    expect(resolveRequestOrigin(req)).toBe("http://127.0.0.1");
  });

  it("allows the exact configured HTTPS origin in development for field tunnels", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://field-app.trycloudflare.com";
    const req = new NextRequest("https://field-app.trycloudflare.com/app/arena");
    expect(resolveRequestOrigin(req)).toBe("https://field-app.trycloudflare.com");
  });

  it("does not trust a spoofed host when a field HTTPS origin is configured", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://field-app.trycloudflare.com";
    const req = new NextRequest("https://evil.example/app", {
      headers: { host: "evil.example" },
    });
    expect(resolveRequestOrigin(req)).toBe("http://127.0.0.1");
  });

  it("resolveTrustedVercelDeploymentOrigin prefers VERCEL_URL", () => {
    process.env.VERCEL_URL = "vanta-abc-athleteledger.vercel.app";
    process.env.VERCEL_BRANCH_URL = "vanta-git-branch-athleteledger.vercel.app";
    expect(resolveTrustedVercelDeploymentOrigin()).toBe(
      "https://vanta-abc-athleteledger.vercel.app"
    );
  });

  it("resolveAuthEmailOrigin uses Preview deployment, not beta APP_URL", () => {
    process.env.VERCEL_ENV = "preview";
    process.env.NEXT_PUBLIC_APP_URL = "https://vanta-beta.vercel.app";
    process.env.VERCEL_URL = "vanta-mail-athleteledger.vercel.app";
    expect(resolveAuthEmailOrigin()).toBe(
      "https://vanta-mail-athleteledger.vercel.app"
    );
  });

  it("resolveAuthEmailOrigin uses canonical origin in Production", () => {
    process.env.VERCEL_ENV = "production";
    process.env.NEXT_PUBLIC_APP_URL = "https://vanta-beta.vercel.app";
    expect(resolveAuthEmailOrigin()).toBe("https://vanta-beta.vercel.app");
  });
});

describe("safe internal redirects", () => {
  it("allows safe relative paths and query strings", () => {
    expect(isSafeRelativeRedirect("/app")).toBe(true);
    expect(isSafeRelativeRedirect("/app/session?id=1")).toBe(true);
    expect(sanitizeInternalRedirect("/coach/review", "/")).toBe("/coach/review");
    expect(sanitizeInternalRedirect("/app?tab=history", "/")).toBe(
      "/app?tab=history"
    );
  });

  it("denies external absolute, protocol-relative, encoded, and backslash targets", () => {
    expect(isSafeRelativeRedirect("https://evil.com")).toBe(false);
    expect(isSafeRelativeRedirect("//evil.com")).toBe(false);
    expect(isSafeRelativeRedirect("/\\evil.com")).toBe(false);
    expect(isSafeRelativeRedirect("\\\\evil.com")).toBe(false);
    expect(sanitizeInternalRedirect("https://evil.com", "/")).toBe("/");
    expect(sanitizeInternalRedirect("//evil.com", "/app")).toBe("/app");
    expect(
      sanitizeInternalRedirect("/%09/evil.com", "/")
    ).toBe("/");
    expect(
      sanitizeInternalRedirect(encodeURIComponent("https://evil.com"), "/")
    ).toBe("/");
  });

  it("denies javascript: and data: schemes", () => {
    expect(isSafeRelativeRedirect("/javascript:alert(1)")).toBe(false);
    expect(isSafeRelativeRedirect("/data:text/html,hi")).toBe(false);
    expect(sanitizeInternalRedirect("javascript:alert(1)", "/")).toBe("/");
  });

  it("denies malformed URLs and prevents login loops", () => {
    expect(sanitizeInternalRedirect("/login", "/app")).toBe("/app");
    expect(sanitizeInternalRedirect("/login?next=/login", "/")).toBe("/");
    expect(sanitizeInternalRedirect("/signup", "/")).toBe("/");
    expect(sanitizeInternalRedirect("not a url", "/app")).toBe("/app");
  });

  it("preserves challenge return paths and rejects open redirects", () => {
    expect(parseSafeReturnPath("/challenge/abc123")).toBe("/challenge/abc123");
    expect(sanitizeReturnPath("/challenge/abc123", "/app")).toBe("/challenge/abc123");
    expect(parseSafeReturnPath("/party/K7M4Q")).toBe("/party/K7M4Q");
    expect(sanitizeReturnPath("/party/K7M4Q", "/app")).toBe("/party/K7M4Q");
    expect(withSafeReturnQuery("/login", "/party/K7M4Q")).toBe(
      "/login?next=%2Fparty%2FK7M4Q"
    );
    expect(parseSafeReturnPath("/app/arena")).toBe("/app/arena");
    expect(parseSafeReturnPath("https://evil.example")).toBeNull();
    expect(parseSafeReturnPath("//evil.example")).toBeNull();
    expect(parseSafeReturnPath("/javascript:alert(1)")).toBeNull();
    expect(parseSafeReturnPath("/data:text/html,hi")).toBeNull();
    expect(parseSafeReturnPath("")).toBeNull();
    expect(sanitizeReturnPath("https://evil.example", "/app")).toBe("/app");
    expect(withSafeReturnQuery("/invite", "/challenge/abc123")).toBe(
      "/invite?next=%2Fchallenge%2Fabc123"
    );
    expect(withSafeReturnQuery("/invite?error=session-expired", "https://evil.example")).toBe(
      "/invite?error=session-expired"
    );
  });
});
