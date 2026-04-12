/**
 * Trend Score Tests
 *
 * Unit tests for calculateTrendScore — the pure function that derives
 * cross-session trend data from a sequence of session scores.
 */

import { describe, expect, it } from "vitest";
import { calculateTrendScore } from "@/modules/session-trends";
import type { SessionScore } from "@/types/scoring";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeSessionScore(
  totalScore: number,
  movementId = "first-step-acceleration",
  opts: Partial<SessionScore> = {}
): SessionScore {
  return {
    sessionId: `session-${Math.random().toString(36).slice(2)}`,
    movementId: movementId as SessionScore["movementId"],
    repCount: 2,
    totalScore,
    qualityScore: totalScore,
    outputScore: null,
    consistencyScore: null,
    confidenceScore: 80,
    band: "developing",
    bestScore: totalScore + 3,
    latestScore: totalScore,
    primaryFault: null,
    primaryCue: null,
    ...opts,
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("calculateTrendScore — basic", () => {
  it("throws on empty session list", () => {
    expect(() =>
      calculateTrendScore("first-step-acceleration", [])
    ).toThrow();
  });

  it("returns insufficient-data direction for a single session", () => {
    const sessions = [makeSessionScore(65)];
    const trend = calculateTrendScore("first-step-acceleration", sessions);
    expect(trend.direction).toBe("insufficient-data");
    expect(trend.sessionCount).toBe(1);
  });

  it("preserves movementId from input", () => {
    const sessions = [makeSessionScore(65, "sprint-mechanics")];
    const trend = calculateTrendScore("sprint-mechanics", sessions);
    expect(trend.movementId).toBe("sprint-mechanics");
  });

  it("baselineScore is the first session score", () => {
    const sessions = [makeSessionScore(60), makeSessionScore(70), makeSessionScore(75)];
    const trend = calculateTrendScore("first-step-acceleration", sessions);
    expect(trend.baselineScore).toBe(60);
  });

  it("latestScore is the last session score", () => {
    const sessions = [makeSessionScore(60), makeSessionScore(70), makeSessionScore(75)];
    const trend = calculateTrendScore("first-step-acceleration", sessions);
    expect(trend.latestScore).toBe(75);
  });

  it("deltaScore is latestScore minus baselineScore", () => {
    const sessions = [makeSessionScore(60), makeSessionScore(70), makeSessionScore(75)];
    const trend = calculateTrendScore("first-step-acceleration", sessions);
    expect(trend.deltaScore).toBe(15);
  });

  it("averageScore is the mean of all session scores", () => {
    const sessions = [makeSessionScore(60), makeSessionScore(80)];
    const trend = calculateTrendScore("first-step-acceleration", sessions);
    expect(trend.averageScore).toBe(70);
  });
});

describe("calculateTrendScore — direction", () => {
  it("reports 'improving' when delta >= +5", () => {
    const sessions = [makeSessionScore(60), makeSessionScore(66)];
    const trend = calculateTrendScore("first-step-acceleration", sessions);
    expect(trend.direction).toBe("improving");
  });

  it("reports 'declining' when delta <= -5", () => {
    const sessions = [makeSessionScore(70), makeSessionScore(64)];
    const trend = calculateTrendScore("first-step-acceleration", sessions);
    expect(trend.direction).toBe("declining");
  });

  it("reports 'steady' when change is between -4 and +4", () => {
    const sessions = [makeSessionScore(70), makeSessionScore(72)];
    const trend = calculateTrendScore("first-step-acceleration", sessions);
    expect(trend.direction).toBe("steady");
  });

  it("reports 'steady' when delta is 0", () => {
    const sessions = [makeSessionScore(70), makeSessionScore(70)];
    const trend = calculateTrendScore("first-step-acceleration", sessions);
    expect(trend.direction).toBe("steady");
  });

  it("reports 'steady' for negative delta within 4 points", () => {
    const sessions = [makeSessionScore(70), makeSessionScore(66)];
    const trend = calculateTrendScore("first-step-acceleration", sessions);
    expect(trend.direction).toBe("steady");
  });
});

describe("calculateTrendScore — multi-session", () => {
  it("sessionCount matches input array length", () => {
    const sessions = Array.from({ length: 5 }, (_, i) =>
      makeSessionScore(60 + i * 3)
    );
    const trend = calculateTrendScore("first-step-acceleration", sessions);
    expect(trend.sessionCount).toBe(5);
  });

  it("all scores are clamped to 0–100", () => {
    const sessions = [makeSessionScore(0), makeSessionScore(100)];
    const trend = calculateTrendScore("first-step-acceleration", sessions);
    expect(trend.averageScore).toBe(50);
    expect(trend.baselineScore).toBe(0);
    expect(trend.latestScore).toBe(100);
  });

  it("confidence score averages session confidence", () => {
    const sessions = [
      makeSessionScore(65, "first-step-acceleration", { confidenceScore: 60 }),
      makeSessionScore(70, "first-step-acceleration", { confidenceScore: 80 }),
    ];
    const trend = calculateTrendScore("first-step-acceleration", sessions);
    expect(trend.confidenceScore).toBe(70);
  });
});
