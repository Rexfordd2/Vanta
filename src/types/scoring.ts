import { z } from "zod";
import type { MovementId } from "./movements";
import type { DetectedFault } from "./faults";
import type { RecommendedCue } from "./cues";

export const ScoreSchema = z.number().min(0).max(100);

export type Score = z.infer<typeof ScoreSchema>;

export type MetricDimension = "quality" | "output";

export interface MetricDefinition {
  id: string;
  label: string;
  description: string;
  weight: number;
  dimension: MetricDimension;
  unit?: string;
  goodCriteria?: string;
  faultCriteria?: string;
}

export interface ScoringModel {
  id: string;
  movementId: MovementId;
  version: string;
  qualityWeight: number;
  outputWeight: number;
  consistencyWeight: number;
  consistencyRepThreshold: number;
  trialPassThreshold: number;
}

export interface MetricScore {
  metricId: string;
  label: string;
  dimension: MetricDimension;
  score: number;
  band: ScoreBand;
  weight: number;
  confidenceScore: number;
  rawValue?: number | null;
  unit?: string;
}

export interface RepScore {
  totalScore: number;
  qualityScore: number;
  outputScore: number | null;
  consistencyScore: number | null;
  confidenceScore: number;
  band: ScoreBand;
}

export interface SessionScore extends RepScore {
  sessionId: string;
  movementId: MovementId;
  repCount: number;
  bestScore: number;
  latestScore: number;
  primaryFault: DetectedFault | null;
  primaryCue: RecommendedCue | null;
}

export type TrendDirection =
  | "improving"
  | "steady"
  | "declining"
  | "insufficient-data";

export interface TrendScore {
  movementId: MovementId;
  sessionCount: number;
  averageScore: number;
  latestScore: number;
  baselineScore: number;
  deltaScore: number;
  confidenceScore: number;
  band: ScoreBand;
  direction: TrendDirection;
}

export type ScoreBand =
  | "elite"
  | "solid"
  | "developing"
  | "needs-work"
  | "critical";

export const ScoreBandSchema = z.enum([
  "elite",
  "solid",
  "developing",
  "needs-work",
  "critical",
]);

export function getBand(score: number): ScoreBand {
  if (score >= 90) return "elite";
  if (score >= 75) return "solid";
  if (score >= 55) return "developing";
  if (score >= 35) return "needs-work";
  return "critical";
}

export const getScoreBand = getBand;

export const SCORE_BAND_LABELS: Record<ScoreBand, string> = {
  elite: "Elite",
  solid: "Solid",
  developing: "Developing",
  "needs-work": "Needs Work",
  critical: "Critical Issue",
};

export type ScoreComponentDefinition = MetricDefinition;

export interface ScoreComponent {
  id: string;
  label: string;
  score: number;
  weight: number;
}

export interface ScoringProfile {
  movementId: MovementId;
  version: string;
  components: ScoreComponentDefinition[];
  trialPassThreshold: number;
}
