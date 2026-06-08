import { describe, expect, it } from "vitest";
import { mapTrainingGameScoreToResultViewModel } from "@/lib/scoring/training-game-result-mapper";
import { getTrainingGameChallenge, getTrainingGameMode } from "@/lib/game/training-game-config";
import type { TrainingGameAttempt } from "@/types/training-games";
import type { TrainingGameScore } from "@/types/training-game-score";

const baseScore: TrainingGameScore = {
  captureId: "rep-1",
  userId: "athlete-1",
  movementId: "first-step-acceleration",
  status: "complete",
  startedAt: "2026-06-01T00:00:00.000Z",
  completedAt: "2026-06-01T00:00:10.000Z",
  metrics: {
    totalScore: 82,
    formScore: 77,
    consistencyScore: 74,
  },
  feedback: {
    summary: "Strong attempt with room to improve rhythm.",
    corrections: ["Drive knee alignment"],
    suggestedExercises: ["Tempo split squat"],
  },
};

const baseAttempt: TrainingGameAttempt = {
  attemptId: "attempt-1",
  userId: "athlete-1",
  gameModeId: "just-lift",
  challengeId: "just-lift-squat-tempo-control",
  challengeSlug: "squat-tempo-control",
  status: "complete",
  startedAt: "2026-06-01T00:00:00.000Z",
};

describe("training game score mapper", () => {
  it("produces mode-specific breakdown for just lift", () => {
    const mode = getTrainingGameMode("just-lift")!;
    const challenge = getTrainingGameChallenge("just-lift", "just-lift-squat-tempo-control")!;
    const view = mapTrainingGameScoreToResultViewModel({
      mode,
      challenge,
      attempt: baseAttempt,
      score: baseScore,
      personalBest: 85,
      currentRank: 2,
      percentilePlaceholder: 86,
    });

    expect(view.attempt.totalScore).toBe(82);
    expect(view.categoryBreakdown.find((row) => row.id === "form")?.value).toBe(77);
  });

  it("marks missing advanced metrics as not enough data", () => {
    const mode = getTrainingGameMode("athletic-trials")!;
    const challenge = getTrainingGameChallenge("athletic-trials", "trial-reactive-agility")!;
    const view = mapTrainingGameScoreToResultViewModel({
      mode,
      challenge,
      attempt: { ...baseAttempt, gameModeId: "athletic-trials", challengeId: challenge.id },
      score: baseScore,
      personalBest: null,
      currentRank: null,
      percentilePlaceholder: null,
    });

    const missing = view.categoryBreakdown.filter((row) => row.value == null);
    expect(missing.length).toBeGreaterThan(0);
    expect(missing.every((row) => row.note === "Not enough data")).toBe(true);
  });

  it("does not fabricate apocalyptic completion score when rep count is missing", () => {
    const mode = getTrainingGameMode("apocalyptic-training")!;
    const challenge = getTrainingGameChallenge("apocalyptic-training", "apoc-supply-run")!;
    const view = mapTrainingGameScoreToResultViewModel({
      mode,
      challenge,
      attempt: { ...baseAttempt, gameModeId: "apocalyptic-training", challengeId: challenge.id },
      score: {
        ...baseScore,
        metrics: {
          ...baseScore.metrics,
          repCount: undefined,
        },
      },
      personalBest: null,
      currentRank: null,
      percentilePlaceholder: null,
    });

    const completionRow = view.categoryBreakdown.find((row) => row.id === "completion");
    expect(completionRow?.value).toBeNull();
    expect(completionRow?.note).toBe("Not enough data");
  });
});
