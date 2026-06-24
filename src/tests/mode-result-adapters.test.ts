import { describe, expect, it } from "vitest";
import { adaptRepResultToGenericAnalysis } from "@/lib/scoring/analysis-result-adapter";
import {
  adaptToApocalypticResult,
  adaptToAthleticTrialsResult,
  adaptToGradeResult,
  adaptToJustLiftResult,
} from "@/lib/scoring/mode-result-adapters";
import type { TrainingGameScoreRepResult } from "@/lib/scoring/training-game-score-adapter";
import { VELOCITY_UNAVAILABLE_MESSAGE } from "@/types/analysis-result";

function baseRep(overrides: Partial<TrainingGameScoreRepResult> = {}): TrainingGameScoreRepResult {
  return {
    repId: "rep-1",
    sessionId: "session-1",
    movementId: "back-squat",
    capturedAt: "2026-06-01T10:00:00.000Z",
    analyzedAt: "2026-06-01T10:00:10.000Z",
    totalScore: 84,
    primaryFaultName: null,
    primaryCueText: null,
    metricScores: [
      { label: "Form", score: 79 },
      { label: "Rhythm", score: 82 },
    ],
    detectedFaults: [],
    recommendedCues: [],
    confidenceScore: 88,
    confidenceLevel: "high",
    confidenceKnown: true,
    confidenceReasons: [],
    requiresReview: false,
    videoGrading: {
      sufficient: true,
      velocityScore: 86,
      repConsistencyScore: 80,
      tempoSyncScore: 76,
    },
    ...overrides,
  };
}

describe("mode result adapters", () => {
  it("adapts Grade result with reliable scores", () => {
    const generic = adaptRepResultToGenericAnalysis(baseRep());
    const grade = adaptToGradeResult(generic);
    expect(grade.formScore).toBe(79);
    expect(grade.showReRecordCta).toBe(false);
  });

  it("hides Grade scores when low confidence", () => {
    const generic = adaptRepResultToGenericAnalysis(
      baseRep({
        confidenceScore: 20,
        confidenceLevel: "low",
        metricScores: [],
        videoGrading: {
          sufficient: false,
          velocityScore: null,
          repConsistencyScore: null,
          tempoSyncScore: null,
          insufficientReasons: ["Too few pose frames"],
        },
      })
    );
    const grade = adaptToGradeResult(generic);
    expect(grade.formScore).toBeUndefined();
    expect(grade.showReRecordCta).toBe(true);
    expect(grade.lowConfidenceMessage).toContain("Could not confidently grade");
  });

  it("adapts Just Lift result with leaderboard eligibility", () => {
    const generic = adaptRepResultToGenericAnalysis(baseRep());
    const jl = adaptToJustLiftResult(generic);
    expect(jl.liftScore).toBe(84);
    expect(jl.leaderboardEligible).toBe(true);
  });

  it("marks Just Lift low-confidence as not leaderboard eligible", () => {
    const generic = adaptRepResultToGenericAnalysis(
      baseRep({ confidenceKnown: false, confidenceScore: 0 })
    );
    const jl = adaptToJustLiftResult(generic);
    expect(jl.leaderboardEligible).toBe(false);
    expect(jl.lowConfidenceMessage).toContain("could not be scored reliably");
  });

  it("adapts Apocalyptic result", () => {
    const generic = adaptRepResultToGenericAnalysis(baseRep());
    const apoc = adaptToApocalypticResult(generic);
    expect(apoc.survivalScore).toBe(84);
  });

  it("adapts Athletic Trials result", () => {
    const generic = adaptRepResultToGenericAnalysis(baseRep());
    const trials = adaptToAthleticTrialsResult(generic);
    expect(trials.trialScore).toBe(84);
  });

  it("reports unavailable velocity without inventing data", () => {
    const generic = adaptRepResultToGenericAnalysis(
      baseRep({
        videoGrading: {
          sufficient: true,
          velocityScore: null,
          repConsistencyScore: 80,
          tempoSyncScore: 76,
        },
      })
    );
    const grade = adaptToGradeResult(generic);
    expect(grade.unavailableMessages).toContain(VELOCITY_UNAVAILABLE_MESSAGE);
  });
});
