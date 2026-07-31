/**
 * Automated result primary-leak invariant (Vanta V1).
 *
 * Every valid published automated analysis must provide either:
 *   A) a material primary leak + cue, or
 *   B) an explicit no_material_leak classification justified by the pass threshold.
 *
 * Low/moderate display scores cannot silently render as "no hard leak."
 * Insufficient-data / ungraded results must not receive fabricated faults.
 */

import type { MovementScoringResult, NextAction } from "@/types/analysis";
import type { DetectedFault } from "@/types/faults";
import type { RecommendedCue } from "@/types/cues";
import type { MetricScore } from "@/types/scoring";
import { getScoringModel } from "@/modules/scoring-models";
import { isInsufficientDataAdapter } from "@/modules/analysis-adapters/insufficient-data-result";
import { FAULT_REGISTRY, selectPrimaryFault } from "@/modules/faults/registry";
import {
  buildRecommendedCues,
  selectPrimaryCue,
} from "@/modules/cues/library";

/** Minimum per-metric confidence to use a metric as primary-leak evidence. */
export const MIN_RELIABLE_METRIC_CONFIDENCE = 55;

export const NO_MATERIAL_LEAK_FAULT_ID = "no_material_leak";

export type LeakClassificationKind =
  | "material_leak"
  | "no_material_leak"
  | "ungraded";

export type LeakClassificationRule =
  | "threshold_fault"
  | "sub_pass_worst_metric"
  | "at_or_above_pass_threshold"
  | "requires_review_or_insufficient";

export interface LeakClassification {
  kind: LeakClassificationKind;
  rule: LeakClassificationRule;
  /** Pass / decision threshold used for the classification, when applicable. */
  threshold: number | null;
  /** Metric IDs that justified the primary leak (or clean classification). */
  evidenceMetricIds: string[];
  /** Display / engine score used for the pass check. */
  effectiveScore: number | null;
}

export interface ContractedScoringResult extends MovementScoringResult {
  leakClassification: LeakClassification;
}

const FAULT_SEVERITY_WEIGHT: Record<DetectedFault["severity"], number> = {
  critical: 3,
  major: 2,
  minor: 1,
};

function isReliableMetric(metric: MetricScore): boolean {
  return (
    Number.isFinite(metric.score) &&
    metric.confidenceScore >= MIN_RELIABLE_METRIC_CONFIDENCE
  );
}

/**
 * Expected clear score for a metric = highest typicalScoreRange upper bound
 * among faults mapped to that metric. Falls back to the movement pass threshold.
 */
export function expectedClearScoreForMetric(
  movementId: MovementScoringResult["movementId"],
  metricId: string,
  passThreshold: number
): number {
  const uppers = (FAULT_REGISTRY[movementId] ?? [])
    .filter((fault) => fault.metricId === metricId)
    .map((fault) => fault.typicalScoreRange[1]);

  if (uppers.length === 0) {
    return passThreshold;
  }

  return Math.max(...uppers);
}

/**
 * Deficiency relative to the metric's expected clear range.
 * Higher = more deficient (worse). Direction: lower score ⇒ worse.
 */
export function metricDeficiency(
  movementId: MovementScoringResult["movementId"],
  metric: MetricScore,
  passThreshold: number
): number {
  const expected = expectedClearScoreForMetric(
    movementId,
    metric.metricId,
    passThreshold
  );
  return expected - metric.score;
}

function pickFaultDefinitionForMetric(
  movementId: MovementScoringResult["movementId"],
  metric: MetricScore
) {
  const candidates = (FAULT_REGISTRY[movementId] ?? []).filter(
    (fault) => fault.metricId === metric.metricId
  );

  if (candidates.length === 0) {
    return null;
  }

  return [...candidates].sort((left, right) => {
    const severityDelta =
      FAULT_SEVERITY_WEIGHT[right.severity] -
      FAULT_SEVERITY_WEIGHT[left.severity];
    if (severityDelta !== 0) return severityDelta;
    // Prefer the definition whose upper bound is closest above (or nearest to) the score.
    const leftDist = Math.abs(left.typicalScoreRange[1] - metric.score);
    const rightDist = Math.abs(right.typicalScoreRange[1] - metric.score);
    if (leftDist !== rightDist) return leftDist - rightDist;
    return left.id.localeCompare(right.id);
  })[0];
}

/**
 * Deterministically select the most deficient reliable metric and map it to a fault.
 */
export function selectWorstReliableMetricFault(
  movementId: MovementScoringResult["movementId"],
  metricScores: MetricScore[],
  confidenceScore: number,
  passThreshold: number
): DetectedFault | null {
  const reliable = metricScores.filter(isReliableMetric);
  if (reliable.length === 0) {
    return null;
  }

  const ranked = [...reliable].sort((left, right) => {
    const deficiencyDelta =
      metricDeficiency(movementId, right, passThreshold) -
      metricDeficiency(movementId, left, passThreshold);
    if (deficiencyDelta !== 0) return deficiencyDelta;

    if (left.score !== right.score) return left.score - right.score;

    if (right.weight !== left.weight) return right.weight - left.weight;

    return left.metricId.localeCompare(right.metricId);
  });

  for (const metric of ranked) {
    const definition = pickFaultDefinitionForMetric(movementId, metric);
    if (!definition) continue;

    return {
      faultId: definition.id,
      movementId,
      name: definition.name,
      severity: definition.severity,
      metricId: definition.metricId,
      impactScore: Math.max(0, Math.min(100, Math.round(100 - metric.score))),
      confidenceScore: Math.round(
        (metric.confidenceScore + confidenceScore) / 2
      ),
      observation:
        definition.athleteExplanation ??
        definition.description ??
        `${definition.name} selected as the biggest mechanical leak from reliable metrics.`,
    };
  }

  return null;
}

function buildNoMaterialLeakCue(
  movementId: MovementScoringResult["movementId"],
  threshold: number
): RecommendedCue {
  return {
    cueId: `${movementId}:keep-stacking`,
    movementId,
    faultId: NO_MATERIAL_LEAK_FAULT_ID,
    athleteCue: "Keep stacking this clean shape.",
    shortCue: "Keep stacking.",
    detailedCue:
      "No material mechanical leak was tagged against the movement pass threshold. Repeat the same clean pattern.",
    coachNote: `Automated no-material-leak classification: score at or above pass threshold (${threshold}).`,
    priority: 0,
    reason: `Score met or exceeded the movement pass threshold (${threshold}).`,
  };
}

function withNextAction(
  result: MovementScoringResult,
  nextAction: NextAction
): MovementScoringResult {
  return { ...result, nextAction };
}

/**
 * Enforce the automated primary-leak / no-material-leak contract.
 *
 * @param displayScore When the athlete-facing overall differs from engine
 *   `totalScore` (e.g. video grade), pass it so a mid/low displayed score cannot
 *   silently classify as clean.
 */
export function applyAutomatedResultContract(
  result: MovementScoringResult,
  options?: { displayScore?: number | null }
): ContractedScoringResult {
  const scoringModel = getScoringModel(result.movementId);
  const passThreshold = scoringModel.trialPassThreshold;
  const displayScore =
    options?.displayScore != null && Number.isFinite(options.displayScore)
      ? Math.round(options.displayScore)
      : null;
  const effectiveScore = displayScore ?? result.totalScore;

  if (
    isInsufficientDataAdapter(result) ||
    result.metricScores.length === 0 ||
    result.confidenceRating.requiresReview
  ) {
    // Low-confidence / review paths: keep threshold-inferred faults if present,
    // but never fabricate a worst-metric leak or a clean classification.
    if (
      isInsufficientDataAdapter(result) ||
      result.metricScores.length === 0
    ) {
      return {
        ...result,
        detectedFaults: [],
        recommendedCues: [],
        primaryFault: null,
        primaryCue: null,
        leakClassification: {
          kind: "ungraded",
          rule: "requires_review_or_insufficient",
          threshold: null,
          evidenceMetricIds: [],
          effectiveScore: null,
        },
      };
    }

    // Soft review with metrics: preserve existing threshold faults only.
    const primaryFault = selectPrimaryFault(result.detectedFaults);
    const recommendedCues = buildRecommendedCues(
      result.movementId,
      result.detectedFaults
    );
    const primaryCue = selectPrimaryCue(recommendedCues, primaryFault);
    return {
      ...result,
      primaryFault,
      recommendedCues,
      primaryCue,
      leakClassification: primaryFault
        ? {
            kind: "material_leak",
            rule: "threshold_fault",
            threshold: passThreshold,
            evidenceMetricIds: primaryFault.metricId
              ? [primaryFault.metricId]
              : [],
            effectiveScore,
          }
        : {
            kind: "ungraded",
            rule: "requires_review_or_insufficient",
            threshold: passThreshold,
            evidenceMetricIds: [],
            effectiveScore,
          },
    };
  }

  // Threshold-inferred faults already present.
  if (result.detectedFaults.length > 0) {
    const primaryFault =
      selectPrimaryFault(result.detectedFaults) ?? result.primaryFault;
    const recommendedCues =
      result.recommendedCues.length > 0
        ? result.recommendedCues
        : buildRecommendedCues(result.movementId, result.detectedFaults);
    const primaryCue =
      selectPrimaryCue(recommendedCues, primaryFault) ?? result.primaryCue;

    return {
      ...withNextAction(
        {
          ...result,
          primaryFault,
          recommendedCues,
          primaryCue,
        },
        result.nextAction
      ),
      leakClassification: {
        kind: "material_leak",
        rule: "threshold_fault",
        threshold: passThreshold,
        evidenceMetricIds: primaryFault?.metricId ? [primaryFault.metricId] : [],
        effectiveScore,
      },
    };
  }

  // Sub-pass (or moderate) score without threshold faults → force worst reliable leak.
  if (effectiveScore < passThreshold) {
    const forced = selectWorstReliableMetricFault(
      result.movementId,
      result.metricScores,
      result.confidenceScore,
      passThreshold
    );

    if (!forced) {
      // No reliable metric available — leave ungraded rather than invent a fault.
      return {
        ...result,
        publishedToAthlete: false,
        nextAction: "review",
        confidenceRating: {
          ...result.confidenceRating,
          requiresReview: true,
          reasons: [
            ...result.confidenceRating.reasons,
            "No reliable movement metric available to select a primary leak.",
          ],
        },
        leakClassification: {
          kind: "ungraded",
          rule: "requires_review_or_insufficient",
          threshold: passThreshold,
          evidenceMetricIds: [],
          effectiveScore,
        },
      };
    }

    const detectedFaults = [forced];
    const recommendedCues = buildRecommendedCues(
      result.movementId,
      detectedFaults
    );
    const primaryCue = selectPrimaryCue(recommendedCues, forced);

    return {
      ...result,
      detectedFaults,
      recommendedCues,
      primaryFault: forced,
      primaryCue,
      nextAction: "retry",
      leakClassification: {
        kind: "material_leak",
        rule: "sub_pass_worst_metric",
        threshold: passThreshold,
        evidenceMetricIds: [forced.metricId],
        effectiveScore,
      },
    };
  }

  // At or above pass threshold with no threshold faults → explicit clean.
  const keepCue = buildNoMaterialLeakCue(result.movementId, passThreshold);
  return {
    ...result,
    detectedFaults: [],
    recommendedCues: [keepCue],
    primaryFault: null,
    primaryCue: keepCue,
    nextAction: "advance",
    leakClassification: {
      kind: "no_material_leak",
      rule: "at_or_above_pass_threshold",
      threshold: passThreshold,
      evidenceMetricIds: result.metricScores
        .filter(isReliableMetric)
        .map((m) => m.metricId),
      effectiveScore,
    },
  };
}

export function isNoMaterialLeak(
  classification: LeakClassification | null | undefined
): boolean {
  return classification?.kind === "no_material_leak";
}
