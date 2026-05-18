import type { MetricScore } from "@/types/scoring";
import type { VelocityMetricsLike } from "./types";
import { computeRhythmScore } from "@/lib/game/rhythm-scoring";

const ALIGNMENT_HINT =
  /align|posture|trunk|knee|hip|ankle|symmetry|torso|lumbar|stability|shank|tibia|pelvis|valgus/i;

export function clampScore100(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function weightedAverageMetrics(scores: MetricScore[]): number | null {
  if (scores.length === 0) return null;
  const wSum = scores.reduce((s, m) => s + m.weight, 0);
  if (wSum <= 0) {
    const avg = scores.reduce((s, m) => s + m.score, 0) / scores.length;
    return clampScore100(avg);
  }
  const v = scores.reduce((s, m) => s + m.score * (m.weight / wSum), 0);
  return clampScore100(v);
}

export function scoreMovementQualityFromMetrics(metricScores: MetricScore[]): number | null {
  const quality = metricScores.filter((m) => m.dimension === "quality");
  const nonAlignment = quality.filter(
    (m) => !ALIGNMENT_HINT.test(m.metricId) && !ALIGNMENT_HINT.test(m.label)
  );
  const pool = nonAlignment.length > 0 ? nonAlignment : quality;
  return weightedAverageMetrics(pool);
}

export function scoreJointAlignmentFromMetrics(metricScores: MetricScore[]): number | null {
  const quality = metricScores.filter((m) => m.dimension === "quality");
  const alignment = quality.filter(
    (m) => ALIGNMENT_HINT.test(m.metricId) || ALIGNMENT_HINT.test(m.label)
  );
  if (alignment.length === 0) {
    // No explicit alignment metrics: derive a proxy from all quality metrics.
    return weightedAverageMetrics(quality);
  }
  return weightedAverageMetrics(alignment);
}

/**
 * Maps concentric velocity envelope + extractor confidence to 0–100.
 * Uses soft caps typical of single-camera pose-derived speeds (m/s).
 */
export function scoreVelocityFromMetrics(vm: VelocityMetricsLike | null | undefined): number | null {
  if (!vm || vm.source === "unavailable") return null;
  const conf = typeof vm.confidence === "number" && Number.isFinite(vm.confidence) ? vm.confidence : 0;
  if (conf < 0.45) return null;

  const avg = vm.avgConcentricMps;
  const peak = vm.peakConcentricMps;
  if (
    (avg == null || !Number.isFinite(avg)) &&
    (peak == null || !Number.isFinite(peak))
  ) {
    return null;
  }

  const avgPart =
    avg != null && Number.isFinite(avg) ? Math.min(100, (avg / 2.8) * 100) * 0.55 : 0;
  const peakPart =
    peak != null && Number.isFinite(peak) ? Math.min(100, (peak / 4.5) * 100) * 0.45 : 0;
  const raw = avgPart + peakPart;
  return clampScore100(raw * (0.55 + 0.45 * conf));
}

import type { RhythmBeatSyncInput } from "@/lib/game/rhythm-scoring";

export function scoreTempoSync(input: {
  targetBpm: number | null | undefined;
  repTimestampsMs?: number[] | null;
  repDurationsMs?: number[] | null;
  movementScore?: number | null;
  beatSync?: RhythmBeatSyncInput | null;
}): number | null {
  if (input.targetBpm == null || !Number.isFinite(input.targetBpm)) return null;
  const rhythm = computeRhythmScore({
    targetBpm: input.targetBpm,
    repTimestampsMs: input.repTimestampsMs ?? undefined,
    repDurationsMs: input.repDurationsMs ?? undefined,
    movementScore: input.movementScore ?? null,
    beatSync: input.beatSync,
    source: "pose",
    confidence: 0.75,
  });
  if (rhythm.tempoAccuracy == null) return null;
  return clampScore100(rhythm.tempoAccuracy);
}

export function scoreRepConsistency(input: {
  engineConsistencyScore: number | null | undefined;
  velocityMetrics: VelocityMetricsLike | null | undefined;
}): number | null {
  if (
    input.engineConsistencyScore != null &&
    Number.isFinite(input.engineConsistencyScore)
  ) {
    return clampScore100(input.engineConsistencyScore);
  }

  const reps = input.velocityMetrics?.repVelocities ?? [];
  const avgs = reps
    .map((r) => r.avgMps)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (avgs.length < 2) return null;

  const mean = avgs.reduce((a, b) => a + b, 0) / avgs.length;
  if (mean <= 0) return null;
  const variance =
    avgs.reduce((s, v) => s + (v - mean) ** 2, 0) / avgs.length;
  const std = Math.sqrt(variance);
  const cv = std / mean;
  return clampScore100(100 - Math.min(100, cv * 120));
}
