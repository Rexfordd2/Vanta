import { z } from "zod";
import { ScoreSchema } from "./scoring";

export const AnalysisFindingSchema = z.object({
  label: z.string(),
  score: ScoreSchema.nullable().optional(),
  detail: z.string().optional(),
  unavailableReason: z.string().optional(),
});

export type AnalysisFinding = z.infer<typeof AnalysisFindingSchema>;

export const GenericAnalysisResultSchema = z.object({
  repId: z.string(),
  movementId: z.string(),
  confidenceScore: ScoreSchema.optional(),
  confidenceKnown: z.boolean().default(true),
  confidenceLevel: z.enum(["high", "medium", "low"]).optional(),
  confidenceReasons: z.array(z.string()).default([]),
  requiresReview: z.boolean().default(false),
  isReliablyGradable: z.boolean(),
  formFindings: z.array(AnalysisFindingSchema).default([]),
  velocityFindings: z.array(AnalysisFindingSchema).default([]),
  rhythmFindings: z.array(AnalysisFindingSchema).default([]),
  romControlFindings: z.array(AnalysisFindingSchema).default([]),
  warnings: z.array(z.string()).default([]),
  recommendedFixes: z.array(z.string()).default([]),
  totalScore: ScoreSchema.optional(),
  formScore: ScoreSchema.optional(),
  rhythmScore: ScoreSchema.optional(),
  velocityScore: ScoreSchema.nullable().optional(),
  tempoScore: ScoreSchema.nullable().optional(),
  consistencyScore: ScoreSchema.nullable().optional(),
  rawMetadata: z.record(z.unknown()).optional(),
});

export type GenericAnalysisResult = z.infer<typeof GenericAnalysisResultSchema>;

export const GradeResultViewSchema = z.object({
  confidence: ScoreSchema.optional(),
  formScore: ScoreSchema.nullable().optional(),
  rhythmScore: ScoreSchema.nullable().optional(),
  velocityScore: ScoreSchema.nullable().optional(),
  recommendations: z.array(z.string()).default([]),
  showReRecordCta: z.boolean(),
  lowConfidenceMessage: z.string().optional(),
  unavailableMessages: z.array(z.string()).default([]),
});

export type GradeResultView = z.infer<typeof GradeResultViewSchema>;

export const JustLiftResultViewSchema = z.object({
  liftScore: ScoreSchema.nullable().optional(),
  rhythmScore: ScoreSchema.nullable().optional(),
  controlScore: ScoreSchema.nullable().optional(),
  powerScore: ScoreSchema.nullable().optional(),
  leaderboardEligible: z.boolean(),
  lowConfidenceMessage: z.string().optional(),
  unavailableMessages: z.array(z.string()).default([]),
});

export type JustLiftResultView = z.infer<typeof JustLiftResultViewSchema>;

export const ApocalypticResultViewSchema = z.object({
  survivalScore: ScoreSchema.nullable().optional(),
  fatigueWarning: z.string().optional(),
  movementEfficiency: ScoreSchema.nullable().optional(),
  penaltyRewardNotes: z.array(z.string()).default([]),
  lowConfidenceMessage: z.string().optional(),
  unavailableMessages: z.array(z.string()).default([]),
});

export type ApocalypticResultView = z.infer<typeof ApocalypticResultViewSchema>;

export const AthleticTrialsResultViewSchema = z.object({
  trialScore: ScoreSchema.nullable().optional(),
  benchmarkNotes: z.array(z.string()).default([]),
  velocityScore: ScoreSchema.nullable().optional(),
  powerScore: ScoreSchema.nullable().optional(),
  coordinationScore: ScoreSchema.nullable().optional(),
  lowConfidenceMessage: z.string().optional(),
  unavailableMessages: z.array(z.string()).default([]),
});

export type AthleticTrialsResultView = z.infer<typeof AthleticTrialsResultViewSchema>;

export const LOW_CONFIDENCE_MESSAGES = {
  grade: "Could not confidently grade this clip",
  "just-lift": "Attempt could not be scored reliably",
  "apocalyptic-training": "Survival score unavailable due to poor capture",
  "athletic-trials": "Trial invalid / low-confidence capture",
} as const;

export const VELOCITY_UNAVAILABLE_MESSAGE =
  "Velocity estimate unavailable for this clip.";
