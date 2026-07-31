import { describe, expect, it } from "vitest";
import {
  scrubProps,
  sanitizeAnalyticsEvents,
} from "@/lib/server/analytics-sanitize";
import {
  YouthSignupSchema,
  buildAthleteTrustSettings,
  isUnder13,
} from "@/lib/trust/age-band";
import { isSafeRelativeRedirect } from "@/lib/trust/safe-redirect";
import { isTrustedMutatingOrigin } from "@/lib/server/request-origin";
import { checkRateLimit, RATE_LIMITS, resetRateLimitState } from "@/lib/server/rate-limit";
import { PRODUCT_CLAIM_GUARDS } from "@/lib/trust/product-claims";

describe("analytics sanitize", () => {
  it("strips emails, URLs, and blocked keys", () => {
    const scrubbed = scrubProps({
      movementId: "sprint-mechanics",
      email: "a@b.com",
      coachEmail: "c@d.com",
      videoUrl: "https://example.com/video.mp4",
      note: "see https://signed.example/token",
      score: 88,
    });
    expect(scrubbed.movementId).toBe("sprint-mechanics");
    expect(scrubbed.score).toBe(88);
    expect(scrubbed.email).toBeUndefined();
    expect(scrubbed.coachEmail).toBeUndefined();
    expect(scrubbed.videoUrl).toBeUndefined();
    expect(scrubbed.note).toBe("[redacted]");
  });

  it("sanitizes event batches", () => {
    const [event] = sanitizeAnalyticsEvents([
      {
        name: "clip_upload",
        props: { email: "x@y.com", movementId: "sprint-mechanics" },
      },
    ]);
    expect(event?.props).toEqual({ movementId: "sprint-mechanics" });
  });
});

describe("youth age-band gates", () => {
  it("blocks under_13", () => {
    expect(isUnder13("under_13")).toBe(true);
    const parsed = YouthSignupSchema.safeParse({
      ageBand: "under_13",
      videoDataConsent: true,
      termsAccepted: true,
    });
    expect(parsed.success).toBe(false);
  });

  it("requires guardian for minors 13–17", () => {
    const parsed = YouthSignupSchema.safeParse({
      ageBand: "16_to_17",
      videoDataConsent: true,
      termsAccepted: true,
    });
    expect(parsed.success).toBe(false);
  });

  it("builds private-by-default trust settings", () => {
    const trust = buildAthleteTrustSettings({
      ageBand: "18_plus",
      videoDataConsent: true,
      termsAccepted: true,
    });
    expect(trust.profile_sharing_enabled).toBe(false);
    expect(trust.video_sharing_enabled).toBe(false);
    expect(trust.age_band).toBe("18_plus");
  });
});

describe("safe redirect + origin", () => {
  it("allows only relative safe paths", () => {
    expect(isSafeRelativeRedirect("/app")).toBe(true);
    expect(isSafeRelativeRedirect("//evil.com")).toBe(false);
    expect(isSafeRelativeRedirect("https://evil.com")).toBe(false);
    expect(isSafeRelativeRedirect("/\\evil.com")).toBe(false);
  });

  it("rejects mismatched Origin when app origin configured", () => {
    const prev = process.env.NEXT_PUBLIC_APP_URL;
    const prevEnv = process.env.VERCEL_ENV;
    process.env.NEXT_PUBLIC_APP_URL = "https://app.vanta.test";
    delete process.env.VERCEL_ENV;
    const req = new Request("https://app.vanta.test/api/invite", {
      headers: { Origin: "https://evil.test" },
    });
    expect(isTrustedMutatingOrigin(req)).toBe(false);
    process.env.NEXT_PUBLIC_APP_URL = prev;
    if (prevEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prevEnv;
  });

  it("allows Preview deployment Origin when APP_URL is beta", () => {
    const prevUrl = process.env.NEXT_PUBLIC_APP_URL;
    const prevEnv = process.env.VERCEL_ENV;
    const prevVercelUrl = process.env.VERCEL_URL;
    process.env.NEXT_PUBLIC_APP_URL = "https://vanta-beta.vercel.app";
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_URL = "vanta-prev-athleteledger.vercel.app";
    const req = new Request(
      "https://vanta-prev-athleteledger.vercel.app/api/invite",
      {
        headers: {
          Origin: "https://vanta-prev-athleteledger.vercel.app",
        },
      }
    );
    expect(isTrustedMutatingOrigin(req)).toBe(true);
    process.env.NEXT_PUBLIC_APP_URL = prevUrl;
    if (prevEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prevEnv;
    if (prevVercelUrl === undefined) delete process.env.VERCEL_URL;
    else process.env.VERCEL_URL = prevVercelUrl;
  });
});

describe("shared rate limits", () => {
  it("limits upload-init namespace independently", () => {
    resetRateLimitState();
    for (let i = 0; i < RATE_LIMITS.uploadInit.maxRequests; i++) {
      expect(checkRateLimit("u1", RATE_LIMITS.uploadInit).allowed).toBe(true);
    }
    expect(checkRateLimit("u1", RATE_LIMITS.uploadInit).allowed).toBe(false);
    expect(checkRateLimit("u1", RATE_LIMITS.invite).allowed).toBe(true);
  });
});

describe("product claim guards", () => {
  it("includes conservative claim language", () => {
    expect(PRODUCT_CLAIM_GUARDS.noDiagnosis.toLowerCase()).toContain("does not diagnose");
    expect(PRODUCT_CLAIM_GUARDS.noCoachReplacement.toLowerCase()).toContain(
      "does not replace"
    );
  });
});
