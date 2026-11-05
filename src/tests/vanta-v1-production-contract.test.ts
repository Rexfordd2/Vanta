/**
 * Vanta V1 production-contract guards.
 *
 * Prevents product-copy and navigation drift away from docs/VANTA_V1_SCOPE.md.
 * These are intentional string/source contracts — if they fail, update the
 * product claim deliberately (and the scope docs), do not weaken silently.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { BRAND, COPY } from "@/config/brand";
import { FLAGS } from "@/config/feature-flags";
import { MARKETING_COPY } from "@/modules/marketing/content";
import { BILLING_PLANS } from "@/modules/billing/plans";
import { MOVEMENT_IDS } from "@/types/movements";

const root = process.cwd();

function readSrc(relativePath: string): string {
  return readFileSync(resolve(root, relativePath), "utf8");
}

/** Phrases that must not appear as affirmative product claims. */
const FORBIDDEN_CLAIM_PATTERNS = [
  /\bathleticism score\b/i,
  /\buniversal athleticism\b/i,
  /\bglobal leaderboard\b/i,
  /\bsocial feed\b/i,
  /\bconsumer wellness\b/i,
  /\bwellness tracker\b/i,
  /\bautomatic AI video analysis\b/i,
  /\bAI automatically analyzes\b/i,
  /\btrack readiness\b/i,
  /\breadiness signals\b/i,
  /\brecovery day\b/i,
] as const;

const AFFIRMATIVE_COPY_SURFACES = [
  "src/modules/marketing/content.ts",
  "src/modules/billing/plans.ts",
  "src/app/layout.tsx",
  "src/app/(marketing)/page.tsx",
  "src/app/(marketing)/beta/page.tsx",
  "README.md",
] as const;

describe("Vanta V1 production contract", () => {
  it("names the skill loop Vanta Trials", () => {
    expect(BRAND.gameMode).toBe("Vanta Trials");
    expect(COPY.trials.title).toBe("Vanta Trials");
  });

  it("keeps the core promise line", () => {
    expect(BRAND.tagline).toBe("Every rep has direction.");
  });

  it("keeps coach buyer / athlete daily-user roles", () => {
    expect(BRAND.roles.buyer).toBe("coach");
    expect(BRAND.roles.dailyUser).toBe("athlete");
  });

  it("limits V1 movements to the four Phase-1 IDs", () => {
    expect([...MOVEMENT_IDS].sort()).toEqual(
      [
        "basic-jump-takeoff",
        "first-step-acceleration",
        "landing-mechanics",
        "sprint-mechanics",
      ].sort()
    );
  });

  it("lists fake athleticism and wellness as anti-patterns, not promises", () => {
    expect(BRAND.antiPatterns).toContain("fake athleticism score");
    expect(BRAND.antiPatterns).toContain("consumer wellness tracker");
    expect(BRAND.promise).not.toMatch(/athleticism/i);
    expect(BRAND.promise).not.toMatch(/wellness/i);
    expect(BRAND.promise).not.toMatch(/track readiness/i);
  });

  it("rejects conflicting affirmative product claims on public surfaces", () => {
    for (const path of AFFIRMATIVE_COPY_SURFACES) {
      const source = readSrc(path);
      for (const pattern of FORBIDDEN_CLAIM_PATTERNS) {
        expect(source, `${path} must not claim ${pattern}`).not.toMatch(pattern);
      }
    }

    const marketingBlob = JSON.stringify(MARKETING_COPY);
    for (const pattern of FORBIDDEN_CLAIM_PATTERNS) {
      expect(marketingBlob, `MARKETING_COPY must not claim ${pattern}`).not.toMatch(
        pattern
      );
    }
    expect(BILLING_PLANS[0].description).not.toMatch(/readiness signals/i);
    expect(BILLING_PLANS[0].features.join(" ")).not.toMatch(/athleticism/i);
  });

  it("frames marketing around upload-first correction", () => {
    expect(MARKETING_COPY.howItWorks[0].title.toLowerCase()).toContain("upload");
    expect(MARKETING_COPY.hero.subheadline.toLowerCase()).toContain("upload");
    expect(MARKETING_COPY.proof.stats.some((s) => /upload/i.test(s.value))).toBe(
      true
    );
  });

  it("keeps demo mode and game mode off by default", () => {
    expect(FLAGS.demoMode).toBe(false);
    expect(FLAGS.gameMode).toBe(false);
  });

  it("does not expose a global leaderboard in athlete primary nav", () => {
    const navSource = readSrc("src/components/nav/athlete-nav.tsx");
    expect(navSource).not.toMatch(/href:\s*["'`][^"'`]*leaderboard/i);
    expect(navSource).not.toMatch(/label:\s*["'`][^"'`]*Leaderboard/i);
    expect(navSource).toContain('href: "/app"');
    expect(navSource).toContain('href: "/app/grade"');
    expect(navSource).toContain('href: "/app/progress"');
  });

  it("does not add global leaderboard or athleticism-score copy on primary app pages", () => {
    const appPages = [
      "src/app/app/page.tsx",
      "src/app/app/grade/page.tsx",
      "src/app/app/progress/page.tsx",
      "src/app/app/trials/page.tsx",
      "src/app/app/arena/page.tsx",
    ];
    for (const page of appPages) {
      const source = readSrc(page);
      expect(source, page).not.toMatch(/Global Leaderboard/i);
      expect(source, page).not.toMatch(/athleticism score/i);
      expect(source, page).not.toMatch(/href=["'`][^"'`]*\/leaderboard/i);
    }
  });
});

describe("Vanta V1 demo isolation (middleware)", () => {
  const originalDemo = process.env.NEXT_PUBLIC_DEMO_MODE;

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    if (originalDemo === undefined) {
      delete process.env.NEXT_PUBLIC_DEMO_MODE;
    } else {
      process.env.NEXT_PUBLIC_DEMO_MODE = originalDemo;
    }
  });

  it("redirects /demo away when demo mode is not explicitly true", async () => {
    process.env.NEXT_PUBLIC_DEMO_MODE = "false";
    const { middleware } = await import("@/middleware");
    const { NextRequest } = await import("next/server");
    const nextReq = new NextRequest("http://localhost:3000/demo");
    const res = await middleware(nextReq);
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
    expect(res.headers.get("location")).toMatch(/\/$/);
  }, 30_000);
});
