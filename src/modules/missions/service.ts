import type { MovementScoringResult } from "@/types/analysis";
import type { Mission } from "@/types/missions";
import { getScoringModel } from "@/modules/scoring-models";

interface EvaluateTrialCompletionResult {
  completed: boolean;
  updatedMission: Mission;
}

function createMissionId(repId: string): string {
  return `mission-${repId}`;
}

export function assignMissionFromRep(
  result: MovementScoringResult,
  assignedAt = new Date().toISOString()
): Mission {
  const scoringModel = getScoringModel(result.movementId);
  const expiresAt = new Date(
    new Date(assignedAt).getTime() + 1000 * 60 * 60 * 48
  ).toISOString();

  const type = result.confidenceRating.requiresReview
    ? "review"
    : result.totalScore >= scoringModel.trialPassThreshold
      ? "threshold"
      : "technique";

  const targetScore =
    type === "review"
      ? result.totalScore
      : Math.min(
          100,
          Math.max(scoringModel.trialPassThreshold, result.totalScore + 5)
        );

  const primaryCueText = result.primaryCue?.athleteCue ?? "Repeat with intent.";

  return {
    id: createMissionId(result.repId),
    movementId: result.movementId,
    type,
    title:
      type === "review"
        ? "Hold for coach validation"
        : type === "threshold"
          ? "Raise the rep standard"
          : "Apply the correction",
    description:
      type === "review"
        ? "This result should be confirmed by a coach before it drives progress."
        : `${primaryCueText} Hit ${targetScore}+ on the next corrected rep.`,
    targetScore,
    status: "pending",
    assignedAt,
    expiresAt,
    basedOnRepId: result.repId,
    primaryFaultId: result.primaryFault?.faultId,
    primaryCueId: result.primaryCue?.cueId,
  };
}

export function evaluateTrialCompletion(
  mission: Mission,
  result: MovementScoringResult,
  evaluatedAt = new Date().toISOString()
): EvaluateTrialCompletionResult {
  const completed =
    mission.movementId === result.movementId &&
    !result.confidenceRating.requiresReview &&
    result.totalScore >= mission.targetScore;

  return {
    completed,
    updatedMission: completed
      ? {
          ...mission,
          status: "complete",
          completedAt: evaluatedAt,
          completionRepId: result.repId,
        }
      : {
          ...mission,
          status: mission.status === "pending" ? "in-progress" : mission.status,
        },
  };
}
