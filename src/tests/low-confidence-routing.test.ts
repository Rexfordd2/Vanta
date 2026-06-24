import { describe, expect, it } from "vitest";
import {
  adaptRepResultToTrainingGameScore,
  isTrainingGameRepReliablyGradable,
  type TrainingGameScoreRepResult,
} from "@/lib/scoring/training-game-score-adapter";
import { adaptToGradeResult } from "@/lib/scoring/mode-result-adapters";
import { adaptRepResultToGenericAnalysis } from "@/lib/scoring/analysis-result-adapter";

function lowConfidenceRep(): TrainingGameScoreRepResult {
  return {
    repId: "rep-low",
    sessionId: "session-1",
    movementId: "basic-jump-takeoff",
    capturedAt: "2026-06-01T10:00:00.000Z",
    analyzedAt: "2026-06-01T10:00:10.000Z",
    totalScore: 72,
    primaryFaultName: null,
    primaryCueText: null,
    metricScores: [{ label: "Form", score: 72 }],
    detectedFaults: [],
    recommendedCues: [],
    confidenceKnown: false,
    confidenceScore: 72,
    confidenceLevel: "medium",
    requiresReview: false,
    videoGrading: {
      sufficient: true,
      velocityScore: 70,
      repConsistencyScore: 70,
      tempoSyncScore: 70,
    },
  };
}

describe("low-confidence routing safeguards", () => {
  it("treats unknown confidence as not reliably gradable for game", () => {
    const rep = lowConfidenceRep();
    expect(isTrainingGameRepReliablyGradable(rep)).toBe(false);
    const score = adaptRepResultToTrainingGameScore("athlete-1", rep);
    expect(score.status).toBe("failed");
    expect(score.metrics.totalScore).toBe(0);
  });

  it("hides fake Grade scores via mode adapter", () => {
    const generic = adaptRepResultToGenericAnalysis(lowConfidenceRep() as never);
    const grade = adaptToGradeResult(generic);
    expect(grade.formScore).toBeUndefined();
    expect(grade.showReRecordCta).toBe(true);
  });
});
