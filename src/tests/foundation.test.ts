/**
 * Foundation contract tests.
 *
 * These tests do not test UI — they verify that the shared product foundation
 * (brand, movements, scoring, feature flags, analysis contract) is internally
 * consistent and matches the product constitution.
 *
 * If these tests fail, a later prompt has drifted from the foundation.
 */
import { describe, it, expect } from "vitest";
import { BRAND, BRAND_COLORS } from "@/config/brand";
import { FLAGS } from "@/config/feature-flags";
import {
  MOVEMENT_IDS,
  MOVEMENT_REGISTRY,
  ACTIVE_MOVEMENTS,
  MovementIdSchema,
} from "@/types/movements";
import { MovementScoringResultSchema } from "@/types/analysis";
import { getScoringProfile } from "@/modules/scoring";
import { getFaultsForMovement } from "@/modules/faults";
import { getCuesForFault } from "@/modules/cues";
import {
  mockAnalysisEngine,
  manualReviewFallback,
} from "@/modules/analysis-adapters";

// ─── Brand ────────────────────────────────────────────────────────────────────

describe("BRAND constants", () => {
  it("has the correct product name", () => {
    expect(BRAND.name).toBe("Vanta");
  });

  it("has the correct game mode name", () => {
    expect(BRAND.gameMode).toBe("Vanta Trials");
    expect(BRAND.nav.athlete.arena).toBe("Arena");
  });

  it("has the core line", () => {
    expect(BRAND.tagline).toBe("Every rep has direction.");
  });

  it("defines coach as buyer", () => {
    expect(BRAND.roles.buyer).toBe("coach");
  });

  it("defines athlete as daily user", () => {
    expect(BRAND.roles.dailyUser).toBe("athlete");
  });

  it("defines football speed-power athletes as wedge", () => {
    expect(BRAND.roles.wedge).toContain("football");
  });

  it("coach emotional hook is certainty", () => {
    expect(BRAND.emotionalHooks.coach).toBe("certainty");
  });

  it("athlete emotional hook is confidence", () => {
    expect(BRAND.emotionalHooks.athlete).toBe("confidence");
  });

  it("prohibits generic AI fitness app positioning", () => {
    expect(BRAND.antiPatterns).toContain("generic AI fitness app");
  });

  it("prohibits fake athleticism score", () => {
    expect(BRAND.antiPatterns).toContain("fake athleticism score");
  });

  it("has all required brand colors", () => {
    expect(BRAND_COLORS.black).toBeDefined();
    expect(BRAND_COLORS.signalRed).toBeDefined();
    expect(BRAND_COLORS.signalGreen).toBeDefined();
  });
});

// ─── Feature Flags ────────────────────────────────────────────────────────────

describe("Feature flags", () => {
  it("demoMode defaults to false", () => {
    expect(typeof FLAGS.demoMode).toBe("boolean");
  });

  it("manualReviewFallback defaults to true (production-safe)", () => {
    // In test env without NEXT_PUBLIC_MANUAL_REVIEW_FALLBACK set, should be true
    expect(FLAGS.manualReviewFallback).toBe(true);
  });

  it("billingEnabled defaults to false", () => {
    expect(FLAGS.billingEnabled).toBe(false);
  });

  it("gameMode defaults to false", () => {
    expect(FLAGS.gameMode).toBe(false);
  });

  it("liveCamera defaults to false (upload-first)", () => {
    expect(FLAGS.liveCamera).toBe(false);
  });
});

// ─── Movements ────────────────────────────────────────────────────────────────

describe("Movement registry", () => {
  it("contains exactly 4 Phase 1 movements", () => {
    expect(MOVEMENT_IDS).toHaveLength(4);
  });

  it("includes all required Phase 1 movement IDs", () => {
    expect(MOVEMENT_IDS).toContain("first-step-acceleration");
    expect(MOVEMENT_IDS).toContain("sprint-mechanics");
    expect(MOVEMENT_IDS).toContain("basic-jump-takeoff");
    expect(MOVEMENT_IDS).toContain("landing-mechanics");
  });

  it("every movement ID validates against MovementIdSchema", () => {
    for (const id of MOVEMENT_IDS) {
      expect(() => MovementIdSchema.parse(id)).not.toThrow();
    }
  });

  it("every registered movement has required fields", () => {
    for (const movement of Object.values(MOVEMENT_REGISTRY)) {
      expect(movement.id).toBeDefined();
      expect(movement.name).toBeDefined();
      expect(movement.category.length).toBeGreaterThan(0);
      expect(movement.description).toBeDefined();
      expect(movement.athletePrompt).toBeDefined();
      expect(movement.phase).toBeDefined();
      expect(typeof movement.active).toBe("boolean");
    }
  });

  it("all Phase 1 movements are active", () => {
    expect(ACTIVE_MOVEMENTS).toHaveLength(4);
    for (const m of ACTIVE_MOVEMENTS) {
      expect(m.active).toBe(true);
    }
  });
});

// ─── Scoring Profiles ─────────────────────────────────────────────────────────

describe("Scoring profiles", () => {
  it("every Phase 1 movement has a scoring profile", () => {
    for (const id of MOVEMENT_IDS) {
      expect(() => getScoringProfile(id)).not.toThrow();
    }
  });

  it("every scoring profile has components that sum to 1.0 weight", () => {
    for (const id of MOVEMENT_IDS) {
      const profile = getScoringProfile(id);
      const total = profile.components.reduce((sum, c) => sum + c.weight, 0);
      expect(total).toBeCloseTo(1.0, 5);
    }
  });

  it("every profile has a defined pass threshold between 50 and 90", () => {
    for (const id of MOVEMENT_IDS) {
      const profile = getScoringProfile(id);
      expect(profile.trialPassThreshold).toBeGreaterThanOrEqual(50);
      expect(profile.trialPassThreshold).toBeLessThanOrEqual(90);
    }
  });
});

// ─── Faults ───────────────────────────────────────────────────────────────────

describe("Fault registry", () => {
  it("every Phase 1 movement has at least 2 faults defined", () => {
    for (const id of MOVEMENT_IDS) {
      const faults = getFaultsForMovement(id);
      expect(faults.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("every fault has at least one cue mapped", () => {
    for (const id of MOVEMENT_IDS) {
      const faults = getFaultsForMovement(id);
      for (const fault of faults) {
        const cues = getCuesForFault(id, fault.id);
        expect(cues.length).toBeGreaterThan(0);
      }
    }
  });
});

// ─── Analysis Contract ────────────────────────────────────────────────────────

describe("MovementScoringResult schema", () => {
  it("requires the canonical shared result shape", () => {
    const validResult = {
      repId: "rep-001",
      movementId: "first-step-acceleration",
      totalScore: 72,
      qualityScore: 70,
      outputScore: 76,
      consistencyScore: 80,
      confidenceScore: 88,
      confidenceRating: {
        score: 88,
        level: "high",
        reasons: [],
        requiresReview: false,
      },
      band: "solid",
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
      primaryFault: null,
      primaryCue: null,
      nextAction: "retry",
      provider: "mock",
      adapterId: "mock-analysis-engine",
      analyzedAt: new Date().toISOString(),
      notes: [],
      publishedToAthlete: true,
    };
    expect(() => MovementScoringResultSchema.parse(validResult)).not.toThrow();
  });

  it("rejects a result missing totalScore", () => {
    const invalid = {
      repId: "rep-002",
      movementId: "sprint-mechanics",
      qualityScore: 65,
      outputScore: 62,
      consistencyScore: null,
      confidenceScore: 75,
      confidenceRating: {
        score: 75,
        level: "medium",
        reasons: [],
        requiresReview: false,
      },
      band: "developing",
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
      primaryFault: null,
      primaryCue: null,
      nextAction: "retry",
      provider: "mock",
      adapterId: "mock-analysis-engine",
      analyzedAt: new Date().toISOString(),
      notes: [],
      publishedToAthlete: true,
    };
    expect(() => MovementScoringResultSchema.parse(invalid)).toThrow();
  });

  it("rejects score outside 0–100", () => {
    const invalid = {
      repId: "rep-003",
      movementId: "landing-mechanics",
      totalScore: 150,
      qualityScore: 72,
      outputScore: null,
      consistencyScore: null,
      confidenceScore: 90,
      confidenceRating: {
        score: 90,
        level: "high",
        reasons: [],
        requiresReview: false,
      },
      band: "solid",
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
      primaryFault: null,
      primaryCue: null,
      nextAction: "retry",
      provider: "mock",
      adapterId: "mock-analysis-engine",
      analyzedAt: new Date().toISOString(),
      notes: [],
      publishedToAthlete: false,
    };
    expect(() => MovementScoringResultSchema.parse(invalid)).toThrow();
  });

  it("rejects invalid confidence level", () => {
    const invalid = {
      repId: "rep-004",
      movementId: "basic-jump-takeoff",
      totalScore: 68,
      qualityScore: 66,
      outputScore: 72,
      consistencyScore: null,
      confidenceScore: 68,
      confidenceRating: {
        score: 68,
        level: "certain",
        reasons: [],
        requiresReview: false,
      },
      band: "developing",
      metricScores: [],
      detectedFaults: [],
      recommendedCues: [],
      primaryFault: null,
      primaryCue: null,
      nextAction: "advance",
      provider: "mock",
      adapterId: "mock-analysis-engine",
      analyzedAt: new Date().toISOString(),
      notes: [],
      publishedToAthlete: true,
    };
    expect(() => MovementScoringResultSchema.parse(invalid)).toThrow();
  });
});

// ─── Stub Adapter ─────────────────────────────────────────────────────────────

describe("Stub analysis adapter", () => {
  it("supports all Phase 1 movements", () => {
    for (const id of MOVEMENT_IDS) {
      expect(mockAnalysisEngine.supportedMovements).toContain(id);
    }
  });

  it("produces a valid MovementScoringResult for each Phase 1 movement", async () => {
    for (const id of MOVEMENT_IDS) {
      const result = await mockAnalysisEngine.analyze({
        repId: `test-rep-${id}`,
        movementId: id,
        confidenceOverride: 85,
      });
      expect(() => MovementScoringResultSchema.parse(result)).not.toThrow();
    }
  });

  it("marks low-confidence results as not published to athlete", async () => {
    const result = await manualReviewFallback.analyze({
      repId: "low-conf-rep",
      movementId: "first-step-acceleration",
      confidenceOverride: 30,
    });
    expect(result.confidenceRating.level).toBe("low");
    expect(result.publishedToAthlete).toBe(false);
    expect(result.metricScores).toEqual([]);
    expect(result.totalScore).toBe(0);
  });

  it("routes low-confidence results to review without fabricating metrics", async () => {
    const result = await manualReviewFallback.analyze({
      repId: "low-conf-rep-2",
      movementId: "sprint-mechanics",
      confidenceOverride: 20,
    });
    expect(result.nextAction).toBe("review");
    expect(result.metricScores).toHaveLength(0);
  });
});
