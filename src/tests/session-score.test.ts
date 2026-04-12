/**
 * Session Score Tests
 *
 * Unit tests for calculateSessionScore — the pure function that
 * aggregates rep results into a single session-level score.
 */

import { describe, expect, it } from "vitest";
import { calculateSessionScore } from "@/modules/session-trends";
import type { MovementScoringResult } from "@/types/analysis";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeRep(
  totalScore: number,
  movementId = "first-step-acceleration",
  opts: Partial<MovementScoringResult> = {}
): MovementScoringResult {
  return {
    repId: `test-rep-${Math.random().toString(36).slice(2)}`,
    movementId: movementId as MovementScoringResult["movementId"],
    totalScore,
    qualityScore: totalScore,
    outputScore: null,
    consistencyScore: null,
    confidenceScore: 80,
    confidenceRating: {
      score: 80,
      level: "high",
      requiresReview: false,
      reasons: [],
    },
    band: "developing",
    metricScores: [],
    detectedFaults: [],
    recommendedCues: [],
    primaryFault: null,
    primaryCue: null,
    nextAction: "retry",
    provider: "test",
    adapterId: "test-v1",
    analyzedAt: new Date().toISOString(),
    notes: [],
    publishedToAthlete: true,
    ...opts,
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("calculateSessionScore — basic", () => {
  it("throws on empty rep list", () => {
    expect(() =>
      calculateSessionScore("s1", "first-step-acceleration", [])
    ).toThrow();
  });

  it("returns the single rep score for a one-rep session", () => {
    const rep = makeRep(72);
    const score = calculateSessionScore("s1", "first-step-acceleration", [rep]);
    expect(score.totalScore).toBe(72);
    expect(score.repCount).toBe(1);
    expect(score.bestScore).toBe(72);
    expect(score.latestScore).toBe(72);
  });

  it("averages scores across multiple reps", () => {
    const reps = [makeRep(60), makeRep(80), makeRep(70)];
    const score = calculateSessionScore("s1", "first-step-acceleration", reps);
    expect(score.totalScore).toBe(70);
    expect(score.repCount).toBe(3);
  });

  it("bestScore is the highest rep score", () => {
    const reps = [makeRep(55), makeRep(82), makeRep(68)];
    const score = calculateSessionScore("s1", "sprint-mechanics", reps);
    expect(score.bestScore).toBe(82);
  });

  it("latestScore is the last rep's score", () => {
    const reps = [makeRep(55), makeRep(82), makeRep(68)];
    const score = calculateSessionScore("s1", "sprint-mechanics", reps);
    expect(score.latestScore).toBe(68);
  });

  it("totalScore is clamped to 0–100", () => {
    const reps = [makeRep(0), makeRep(100)];
    const score = calculateSessionScore("s1", "first-step-acceleration", reps);
    expect(score.totalScore).toBeGreaterThanOrEqual(0);
    expect(score.totalScore).toBeLessThanOrEqual(100);
  });

  it("movementId is preserved from input", () => {
    const reps = [makeRep(70, "landing-mechanics")];
    const score = calculateSessionScore("s1", "landing-mechanics", reps);
    expect(score.movementId).toBe("landing-mechanics");
  });

  it("sessionId is preserved from input", () => {
    const reps = [makeRep(70)];
    const score = calculateSessionScore("my-session-123", "first-step-acceleration", reps);
    expect(score.sessionId).toBe("my-session-123");
  });
});

describe("calculateSessionScore — consistency", () => {
  it("returns null consistencyScore for fewer than 3 reps", () => {
    const reps = [makeRep(70), makeRep(75)];
    const score = calculateSessionScore("s1", "first-step-acceleration", reps);
    expect(score.consistencyScore).toBeNull();
  });

  it("returns a consistencyScore for 3+ reps", () => {
    const reps = [makeRep(70), makeRep(72), makeRep(68)];
    const score = calculateSessionScore("s1", "first-step-acceleration", reps);
    expect(score.consistencyScore).not.toBeNull();
    expect(score.consistencyScore).toBeGreaterThanOrEqual(0);
    expect(score.consistencyScore).toBeLessThanOrEqual(100);
  });

  it("identical scores yield high consistency", () => {
    const reps = [makeRep(70), makeRep(70), makeRep(70), makeRep(70)];
    const score = calculateSessionScore("s1", "first-step-acceleration", reps);
    expect(score.consistencyScore).toBeGreaterThan(95);
  });

  it("wildly varying scores yield low consistency", () => {
    const reps = [makeRep(20), makeRep(90), makeRep(30), makeRep(85)];
    const score = calculateSessionScore("s1", "first-step-acceleration", reps);
    expect(score.consistencyScore).not.toBeNull();
    expect(score.consistencyScore!).toBeLessThan(50);
  });
});

describe("calculateSessionScore — confidence", () => {
  it("averages confidence scores across reps", () => {
    const reps = [
      makeRep(70, "first-step-acceleration", { confidenceScore: 60 }),
      makeRep(72, "first-step-acceleration", { confidenceScore: 80 }),
    ];
    const score = calculateSessionScore("s1", "first-step-acceleration", reps);
    expect(score.confidenceScore).toBe(70);
  });
});

describe("calculateSessionScore — band", () => {
  it("assigns a valid band", () => {
    const reps = [makeRep(75)];
    const score = calculateSessionScore("s1", "first-step-acceleration", reps);
    expect(["elite", "solid", "developing", "needs-work", "critical"]).toContain(
      score.band
    );
  });
});
