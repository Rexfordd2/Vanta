import { z } from "zod";
import { MovementIdSchema } from "./movements";
import { ScoreBandSchema, ScoreSchema } from "./scoring";
import type { MovementId } from "./movements";
import type { DetectedFault } from "./faults";
import type { RecommendedCue } from "./cues";
import type { MetricScore } from "./scoring";

export type AnalysisCameraAngle =
  | "front"
  | "front_45"
  | "side"
  | "rear"
  | "rear_45"
  | "three_quarter";

/** Confidence in the automated analysis result */
export type ConfidenceLevel = "high" | "medium" | "low";

export const ConfidenceLevelSchema = z.enum(["high", "medium", "low"]);

/**
 * What the athlete/coach should do next after seeing the analysis result.
 * This drives the primary action button and next-step messaging.
 */
export type NextAction = "retry" | "review" | "advance" | "override";

export const NextActionSchema = z.enum([
  "retry",
  "review",
  "advance",
  "override",
]);

export interface ConfidenceRating {
  score: number;
  level: ConfidenceLevel;
  reasons: string[];
  requiresReview: boolean;
}

/** Structured leak classification for published automated results. */
export type AutomatedLeakClassificationKind =
  | "material_leak"
  | "no_material_leak"
  | "ungraded";

export interface AutomatedLeakClassification {
  kind: AutomatedLeakClassificationKind;
  rule: string;
  threshold: number | null;
  evidenceMetricIds: string[];
  effectiveScore: number | null;
}

export interface MovementScoringResult {
  repId: string;
  movementId: MovementId;
  totalScore: number;
  qualityScore: number;
  outputScore: number | null;
  consistencyScore: number | null;
  confidenceScore: number;
  confidenceRating: ConfidenceRating;
  band: z.infer<typeof ScoreBandSchema>;
  metricScores: MetricScore[];
  detectedFaults: DetectedFault[];
  recommendedCues: RecommendedCue[];
  primaryFault: DetectedFault | null;
  primaryCue: RecommendedCue | null;
  nextAction: NextAction;
  provider: string;
  adapterId: string;
  analyzedAt: string;
  notes: string[];
  publishedToAthlete: boolean;
  /**
   * Present on contracted automated results. Optional for legacy reconstructed
   * rows until score_breakdown.leakClassification is populated.
   */
  leakClassification?: AutomatedLeakClassification;
}

const ConfidenceRatingSchema = z.object({
  score: ScoreSchema,
  level: ConfidenceLevelSchema,
  reasons: z.array(z.string()),
  requiresReview: z.boolean(),
});

const MetricScoreSchema = z.object({
  metricId: z.string().min(1),
  label: z.string().min(1),
  dimension: z.enum(["quality", "output"]),
  score: ScoreSchema,
  band: ScoreBandSchema,
  weight: z.number().min(0),
  confidenceScore: ScoreSchema,
  rawValue: z.number().nullable().optional(),
  unit: z.string().optional(),
});

const DetectedFaultSchema = z.object({
  faultId: z.string().min(1),
  movementId: MovementIdSchema,
  name: z.string().min(1),
  severity: z.enum(["critical", "major", "minor"]),
  metricId: z.string().min(1),
  impactScore: ScoreSchema,
  confidenceScore: ScoreSchema,
  observation: z.string().optional(),
});

const RecommendedCueSchema = z.object({
  cueId: z.string().min(1),
  movementId: MovementIdSchema,
  faultId: z.string().min(1),
  athleteCue: z.string().min(1),
  shortCue: z.string().min(1).optional(),
  detailedCue: z.string().min(1).optional(),
  coachNote: z.string().min(1),
  priority: z.number().int().nonnegative(),
  reason: z.string().min(1),
});

export const MovementScoringResultSchema = z.object({
  repId: z.string().min(1),
  movementId: MovementIdSchema,
  totalScore: ScoreSchema,
  qualityScore: ScoreSchema,
  outputScore: ScoreSchema.nullable(),
  consistencyScore: ScoreSchema.nullable(),
  confidenceScore: ScoreSchema,
  confidenceRating: ConfidenceRatingSchema,
  band: ScoreBandSchema,
  metricScores: z.array(MetricScoreSchema),
  detectedFaults: z.array(DetectedFaultSchema),
  recommendedCues: z.array(RecommendedCueSchema),
  primaryFault: DetectedFaultSchema.nullable(),
  primaryCue: RecommendedCueSchema.nullable(),
  nextAction: NextActionSchema,
  provider: z.string().min(1),
  adapterId: z.string().min(1),
  analyzedAt: z.string().datetime(),
  notes: z.array(z.string()),
  publishedToAthlete: z.boolean(),
  leakClassification: z
    .object({
      kind: z.enum(["material_leak", "no_material_leak", "ungraded"]),
      rule: z.string().min(1),
      threshold: z.number().nullable(),
      evidenceMetricIds: z.array(z.string()),
      effectiveScore: z.number().nullable(),
    })
    .optional(),
});

export type RepAnalysisResult = MovementScoringResult;
export const RepAnalysisResultSchema = MovementScoringResultSchema;
export type RepAnalysisResultInput = z.infer<typeof MovementScoringResultSchema>;

/** A raw rep submission before analysis */
export interface RepSubmission {
  submissionId: string;
  athleteId: string;
  movementId: MovementId;
  videoUrl: string;
  submittedAt: string;
  sessionId: string;
  trialId?: string;
}
