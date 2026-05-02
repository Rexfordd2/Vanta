import { describe, expect, it } from "vitest";
import { normalizeChallengeAttempt } from "@/lib/game/challenge-attempts";

describe("normalizeChallengeAttempt", () => {
  it("normalizes a valid attempt payload", () => {
    const normalized = normalizeChallengeAttempt({
      athleteId: "ath-1",
      repAnalysisId: "ana-1",
      challengeSlug: "tempo-squat",
      challengeName: "Tempo Squat",
      exerciseType: "squat",
      targetBpm: 60,
      rhythmScore: 83.49,
      tempoAccuracy: 88.01,
      movementScore: 76.99,
      velocityAvgMps: 0.92345,
      fatigueDropPercent: 12.23456,
      source: "velocity",
      confidence: 0.82349,
      rawOutput: { sample: true },
    });

    expect(normalized).toEqual({
      athleteId: "ath-1",
      repAnalysisId: "ana-1",
      challengeSlug: "tempo-squat",
      challengeName: "Tempo Squat",
      exerciseType: "squat",
      targetBpm: 60,
      rhythmScore: 83.5,
      tempoAccuracy: 88,
      movementScore: 77,
      velocityAvgMps: 0.923,
      fatigueDropPercent: 12.235,
      source: "velocity",
      confidence: 0.823,
      rawOutput: { sample: true },
    });
  });

  it("clamps confidence and score-like values to safe ranges", () => {
    const normalized = normalizeChallengeAttempt({
      athleteId: "ath-2",
      challengeSlug: "push-up-rhythm",
      challengeName: "Push-Up Rhythm",
      exerciseType: "push_up",
      targetBpm: 0,
      rhythmScore: 140,
      tempoAccuracy: -10,
      movementScore: 150,
      source: "heuristic",
      confidence: 4,
    });

    expect(normalized.targetBpm).toBe(60);
    expect(normalized.rhythmScore).toBe(100);
    expect(normalized.tempoAccuracy).toBe(0);
    expect(normalized.movementScore).toBe(100);
    expect(normalized.confidence).toBe(1);
  });

  it("drops invalid optional numeric fields to null", () => {
    const normalized = normalizeChallengeAttempt({
      athleteId: "ath-3",
      challengeSlug: "jump-timing",
      challengeName: "Jump Timing",
      exerciseType: "jump",
      targetBpm: 70,
      rhythmScore: null,
      tempoAccuracy: null,
      movementScore: null,
      velocityAvgMps: -1,
      fatigueDropPercent: Number.NaN,
      source: "unavailable",
      confidence: -0.2,
      rawOutput: undefined,
    });

    expect(normalized.repAnalysisId).toBeNull();
    expect(normalized.rhythmScore).toBeNull();
    expect(normalized.tempoAccuracy).toBeNull();
    expect(normalized.movementScore).toBeNull();
    expect(normalized.velocityAvgMps).toBeNull();
    expect(normalized.fatigueDropPercent).toBeNull();
    expect(normalized.confidence).toBe(0);
    expect(normalized.rawOutput).toEqual({});
  });

  it("applies safe text fallbacks when required strings are blank", () => {
    const normalized = normalizeChallengeAttempt({
      athleteId: "   ",
      repAnalysisId: "   ",
      challengeSlug: "   ",
      challengeName: "   ",
      exerciseType: "   ",
      targetBpm: 35,
      rhythmScore: 55,
      tempoAccuracy: 50,
      source: "demo",
      confidence: 0.5,
    });

    expect(normalized.athleteId).toBe("unknown-athlete");
    expect(normalized.repAnalysisId).toBeNull();
    expect(normalized.challengeSlug).toBe("unknown-challenge");
    expect(normalized.challengeName).toBe("Untitled challenge");
    expect(normalized.exerciseType).toBe("custom_other");
  });
});

