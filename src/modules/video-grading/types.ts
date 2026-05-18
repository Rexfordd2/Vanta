import type { MetricScore } from "@/types/scoring";

import type { RhythmBeatSyncInput } from "@/lib/game/rhythm-scoring";

/** Canonical display weights — renormalized when optional signals are absent. */
export const DEFAULT_VIDEO_GRADE_WEIGHTS = {
  movement_quality: 0.3,
  joint_alignment: 0.25,
  velocity: 0.2,
  tempo_sync: 0.15,
  rep_consistency: 0.1,
} as const;

export type VideoGradeWeights = typeof DEFAULT_VIDEO_GRADE_WEIGHTS;

export interface VelocityMetricsLike {
  source?: string;
  confidence?: number;
  avgConcentricMps?: number | null;
  peakConcentricMps?: number | null;
  repVelocities?: Array<{
    repIndex?: number;
    avgMps?: number | null;
    peakMps?: number | null;
    confidence?: number;
  }>;
  warning?: string | null;
}

export interface ComputeVideoGradeInput {
  /** Automated movement result; empty metric scores ⇒ insufficient data. */
  metricScores: MetricScore[];
  /** Domain quality score from the scoring engine when metrics exist. */
  engineQualityScore: number | null;
  /** Session-history consistency from the scoring engine, if any. */
  engineConsistencyScore: number | null;
  poseFrameCount: number;
  minPoseFramesRequired: number;
  velocityMetrics?: VelocityMetricsLike | null;
  /** Target BPM when the athlete trained with music / metronome (optional). */
  targetBpm?: number | null;
  /**
   * Rep boundary timestamps in ms (e.g. from a future rep detector), optional.
   * When present with target BPM, enables tempo sync.
   */
  repTimestampsMs?: number[] | null;
  /** Explicit per-rep durations for rhythm scoring (optional). */
  repDurationsMs?: number[] | null;
  /**
   * Beat sync context for tempo_sync_score (optional). Omit to auto-score rep timestamps on a phase grid.
   * Pass `null` from callers that need to force-disable only when wiring requires it (rare).
   */
  beatSync?: RhythmBeatSyncInput | null;
  /** Appended when the rule engine explicitly refused to fabricate metrics. */
  additionalInsufficientReasons?: string[];
}

export interface VideoGradeReport {
  version: 1;
  sufficient: boolean;
  insufficientReasons: string[];
  movement_quality_score: number | null;
  joint_alignment_score: number | null;
  velocity_score: number | null;
  tempo_sync_score: number | null;
  rep_consistency_score: number | null;
  overall_score: number | null;
  weightsUsed: Partial<Record<keyof VideoGradeWeights, number>>;
  normalizedWeights: Partial<Record<keyof VideoGradeWeights, number>>;
  coaching_tips: string[];
  strengths: string[];
  improvements: string[];
}
