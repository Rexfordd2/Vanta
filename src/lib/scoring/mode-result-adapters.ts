import type {
  ApocalypticResultView,
  AthleticTrialsResultView,
  GenericAnalysisResult,
  GradeResultView,
  JustLiftResultView,
} from "@/types/analysis-result";
import {
  LOW_CONFIDENCE_MESSAGES,
  VELOCITY_UNAVAILABLE_MESSAGE,
} from "@/types/analysis-result";
import type { TrainingGameChallenge } from "@/types/training-games";

function unavailableMessages(generic: GenericAnalysisResult): string[] {
  const messages: string[] = [];
  for (const finding of generic.velocityFindings) {
    if (finding.unavailableReason) messages.push(finding.unavailableReason);
  }
  if (
    generic.velocityScore == null &&
    !messages.includes(VELOCITY_UNAVAILABLE_MESSAGE)
  ) {
    messages.push(VELOCITY_UNAVAILABLE_MESSAGE);
  }
  return messages;
}

export function adaptToGradeResult(generic: GenericAnalysisResult): GradeResultView {
  const unavailable = unavailableMessages(generic);
  if (!generic.isReliablyGradable) {
    return {
      confidence: generic.confidenceKnown ? generic.confidenceScore : undefined,
      recommendations: generic.recommendedFixes,
      showReRecordCta: true,
      lowConfidenceMessage: LOW_CONFIDENCE_MESSAGES.grade,
      unavailableMessages: unavailable,
    };
  }

  return {
    confidence: generic.confidenceScore,
    formScore: generic.formScore ?? null,
    rhythmScore: generic.rhythmScore ?? null,
    velocityScore: generic.velocityScore ?? null,
    recommendations: generic.recommendedFixes,
    showReRecordCta: false,
    unavailableMessages: unavailable,
  };
}

export function adaptToJustLiftResult(
  generic: GenericAnalysisResult,
  _challenge?: TrainingGameChallenge
): JustLiftResultView {
  const unavailable = unavailableMessages(generic);
  if (!generic.isReliablyGradable) {
    return {
      leaderboardEligible: false,
      lowConfidenceMessage: LOW_CONFIDENCE_MESSAGES["just-lift"],
      unavailableMessages: unavailable,
    };
  }

  return {
    liftScore: generic.totalScore ?? null,
    rhythmScore: generic.rhythmScore ?? null,
    controlScore: generic.consistencyScore ?? null,
    powerScore: generic.velocityScore ?? null,
    leaderboardEligible: true,
    unavailableMessages: unavailable,
  };
}

export function adaptToApocalypticResult(
  generic: GenericAnalysisResult
): ApocalypticResultView {
  const unavailable = unavailableMessages(generic);
  if (!generic.isReliablyGradable) {
    return {
      penaltyRewardNotes: [],
      lowConfidenceMessage: LOW_CONFIDENCE_MESSAGES["apocalyptic-training"],
      unavailableMessages: unavailable,
    };
  }

  return {
    survivalScore: generic.totalScore ?? null,
    fatigueWarning:
      generic.warnings.find((w) => /fatigue|control/i.test(w)) ?? undefined,
    movementEfficiency: generic.formScore ?? null,
    penaltyRewardNotes: generic.warnings.slice(0, 3),
    unavailableMessages: unavailable,
  };
}

export function adaptToAthleticTrialsResult(
  generic: GenericAnalysisResult,
  _challenge?: TrainingGameChallenge
): AthleticTrialsResultView {
  const unavailable = unavailableMessages(generic);
  if (!generic.isReliablyGradable) {
    return {
      benchmarkNotes: [],
      lowConfidenceMessage: LOW_CONFIDENCE_MESSAGES["athletic-trials"],
      unavailableMessages: unavailable,
    };
  }

  return {
    trialScore: generic.totalScore ?? null,
    benchmarkNotes: generic.warnings.slice(0, 2),
    velocityScore: generic.velocityScore ?? null,
    powerScore: generic.velocityScore ?? null,
    coordinationScore: generic.consistencyScore ?? null,
    unavailableMessages: unavailable,
  };
}

export function adaptToModeResult(
  gameModeId: string,
  generic: GenericAnalysisResult,
  challenge?: TrainingGameChallenge
): GradeResultView | JustLiftResultView | ApocalypticResultView | AthleticTrialsResultView {
  if (gameModeId === "just-lift") return adaptToJustLiftResult(generic, challenge);
  if (gameModeId === "apocalyptic-training") return adaptToApocalypticResult(generic);
  if (gameModeId === "athletic-trials") return adaptToAthleticTrialsResult(generic, challenge);
  return adaptToGradeResult(generic);
}
