/**
 * Vanta V2 Phase 3: movement-specific scoring.
 *
 * Scores are built only from Phase 2 measurement records. A criterion is scored when
 * its measurement exists at the required confidence, view and frame rate; otherwise it
 * is "unavailable", which is never treated as a failed criterion. When an essential
 * criterion is unavailable the overall grade is withheld.
 */

import type { AbstainReason, MetricValue } from "@/lib/measurement/types";

export const SCORING_V2_VERSION = "vanta.scoring.v2.0" as const;
export const SCORING_PROFILE_VERSION = "2.0.0" as const;

/**
 * How strong the basis for a criterion is.
 * - validated_tool: an item of a published, reliability-tested screening tool.
 * - research: peer-reviewed biomechanics research (descriptive or experimental).
 * - guideline: a recognised testing manual or coaching body.
 * - athlete_target: the athlete's or coach's own chosen target (tempo, depth, beat).
 * - game_rule: a Vanta game mechanic. Not a claim about biomechanics.
 */
export type EvidenceQuality = "validated_tool" | "research" | "guideline" | "athlete_target" | "game_rule";

export type ObjectiveId = "technique" | "tempo" | "rhythm" | "consistency" | "velocity";

export type TargetKey = "eccentric_s" | "bottom_pause_s" | "concentric_s" | "rep_duration_s";

/**
 * - at_least / at_most: met when the value is on the right side of the threshold, or
 *   short of it by no more than the measurement tolerance (benefit of the doubt for
 *   pose error). Not met only when the fault is larger than the tolerance.
 * - near_target: met when within ± tolerancePct of the athlete's own target.
 * - share_percent: the metric is already a 0–100 share (e.g. reps on the beat); it is
 *   the criterion score directly.
 * - consistency_band: share of reps whose value lies within ± bandPct of the
 *   athlete's own median rep (needs minReps).
 */
export type CriterionRule =
  | { kind: "at_least"; threshold: number; tolerance: number }
  | { kind: "at_most"; threshold: number; tolerance: number; thresholdFromInput?: "squatDepthTargetDeg" }
  | { kind: "near_target"; target: TargetKey; tolerancePct: number }
  | { kind: "share_percent" }
  | { kind: "consistency_band"; bandPct: number; minReps: number };

export interface Criterion {
  id: string;
  objective: ObjectiveId;
  label: string;
  /** What the athlete is trying to achieve. */
  movementObjective: string;
  metricId: string;
  level: "rep" | "attempt";
  rule: CriterionRule;
  weight: number;
  /** Measurement confidence (0–1) needed before the criterion is scored. */
  minConfidence: number;
  /** Frame rate needed for the method to be trusted, when the evidence sets one. */
  minSampleRateHz?: number;
  phase: string;
  evidence: string[];
  evidenceQuality: EvidenceQuality;
  coaching: { strength: string; correction: string; cue: string };
  limitations: string;
  /** Situations where the criterion must not be applied. */
  contraindications?: string;
}

export interface Benchmark {
  metricId: string;
  label: string;
  /** Frame rate below which the value is shown as an estimate only. */
  minSampleRateHz?: number;
  note?: string;
}

export interface ScoringProfileV2 {
  id: string;
  version: typeof SCORING_PROFILE_VERSION;
  mode: "core" | "just-lift" | "apocalyptic-training" | "athletic-trials" | "arena";
  label: string;
  criteria: Criterion[];
  /** At least one criterion in each group must be scored, or the grade is withheld. */
  essential: string[][];
  /** Objectives that make up the overall grade, in this order. */
  overallObjectives: ObjectiveId[];
  benchmarks: Benchmark[];
  /** Why some things are not graded (shown in the registry and to coaches). */
  notGraded: string[];
  evidence: string[];
}

export interface ScoreInputs {
  targets?: Partial<Record<TargetKey, number>>;
  /** Thigh angle from horizontal the athlete is aiming for; 0 = parallel (default). */
  squatDepthTargetDeg?: number;
  /** Mission result from the game itself, never from pose. */
  mission?: { completed: boolean; objectivesMet?: number; objectivesTotal?: number };
}

export type CriterionStatus = "met" | "not_met" | "unavailable";

export interface CriterionResult {
  criterionId: string;
  label: string;
  objective: ObjectiveId;
  status: CriterionStatus;
  /** 0–100 when scored. */
  score: number | null;
  /** Attempt value, or the per-rep values for rep-level criteria. */
  values: number[];
  unit: string | null;
  /** Some value sat within the measurement tolerance of the threshold. */
  withinErrorBand: boolean;
  confidence: number;
  unavailableReason?: AbstainReason | "low_confidence" | "sample_rate_too_low" | "input_not_provided" | "too_few_reps";
  unavailableDetail?: string;
  weight: number;
  evidenceQuality: EvidenceQuality;
}

export interface ObjectiveResult {
  id: ObjectiveId;
  score: number | null;
  scoredCriteria: number;
  unavailableReason?: string;
}

export interface BenchmarkResult {
  metricId: string;
  label: string;
  value: number | null;
  unit: string | null;
  /** True when the clip's frame rate is below what the method needs, or the value comes from estimated contacts. */
  estimate: boolean;
  note?: string;
  unavailableDetail?: string;
}

export interface CoachingOutput {
  strengths: string[];
  primaryCorrection: { criterionId: string; label: string; explanation: string; cue: string } | null;
  nextAction: string;
  /** Set when the footage can't support a correction: what to record next time. */
  recapture: string[];
}

export interface ScoreConfidence {
  score: number;
  level: "high" | "medium" | "low";
  reasons: string[];
}

export interface V2ScoreResult {
  scoringVersion: typeof SCORING_V2_VERSION;
  scoringProfileId: string;
  scoringProfileVersion: string;
  measurementSchemaVersion: string;
  measurementEngineVersion: string;
  measurementProfileId: string;
  /**
   * scored: an overall grade exists. withheld: an essential criterion couldn't be
   * measured. review: a grade
   * exists but confidence is low, so it goes to a coach before it counts.
   * measurements_only: the movement has no evidence-supported grade; measurements,
   * benchmarks and any game-rule objectives are still reported.
   */
  status: "scored" | "withheld" | "review" | "measurements_only";
  overall: number | null;
  withheldReason?: string;
  objectives: ObjectiveResult[];
  criteria: CriterionResult[];
  benchmarks: BenchmarkResult[];
  confidence: ScoreConfidence;
  coaching: CoachingOutput;
  /** What this result must never be read as. */
  notInferred: string[];
}

export type { MetricValue };
