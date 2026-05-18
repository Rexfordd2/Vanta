import type { ComputeVideoGradeInput, VideoGradeReport } from "./types";
import type { RhythmBeatSyncInput } from "@/lib/game/rhythm-scoring";
import {
  sanitizeBeatSyncScoringMovement,
  sanitizeBeatSyncSubdivision,
  sanitizeTempoRelation,
  subdivisionsPerBeatFromMetronomeLabel,
} from "@/lib/game/beat-sync";
import { DEFAULT_VIDEO_GRADE_WEIGHTS } from "./types";
import {
  scoreJointAlignmentFromMetrics,
  scoreMovementQualityFromMetrics,
  scoreRepConsistency,
  scoreTempoSync,
  scoreVelocityFromMetrics,
  clampScore100,
} from "./category-scores";
import { buildCoachingNarrative } from "./coaching-narrative";

function normalizeWeights(
  present: Record<keyof typeof DEFAULT_VIDEO_GRADE_WEIGHTS, boolean>
): Partial<Record<keyof typeof DEFAULT_VIDEO_GRADE_WEIGHTS, number>> {
  let sum = 0;
  for (const key of Object.keys(DEFAULT_VIDEO_GRADE_WEIGHTS) as Array<
    keyof typeof DEFAULT_VIDEO_GRADE_WEIGHTS
  >) {
    if (present[key]) sum += DEFAULT_VIDEO_GRADE_WEIGHTS[key];
  }
  if (sum <= 0) return {};
  const out: Partial<Record<keyof typeof DEFAULT_VIDEO_GRADE_WEIGHTS, number>> = {};
  for (const key of Object.keys(DEFAULT_VIDEO_GRADE_WEIGHTS) as Array<
    keyof typeof DEFAULT_VIDEO_GRADE_WEIGHTS
  >) {
    if (present[key]) {
      out[key] = DEFAULT_VIDEO_GRADE_WEIGHTS[key] / sum;
    }
  }
  return out;
}

export function computeVideoGrade(input: ComputeVideoGradeInput): VideoGradeReport {
  const reasons: string[] = [...(input.additionalInsufficientReasons ?? [])];

  const pushReason = (r: string) => {
    if (!reasons.includes(r)) reasons.push(r);
  };

  if (input.metricScores.length === 0) {
    if (input.poseFrameCount < input.minPoseFramesRequired) {
      pushReason(
        `Not enough pose frames (${input.poseFrameCount}; need at least ${input.minPoseFramesRequired}) to derive movement metrics.`
      );
    }
    pushReason("No movement metrics were produced from this video.");
  }

  const movement_quality_score =
    input.metricScores.length > 0
      ? scoreMovementQualityFromMetrics(input.metricScores) ??
        (input.engineQualityScore != null ? clampScore100(input.engineQualityScore) : null)
      : null;

  const joint_alignment_score =
    input.metricScores.length > 0
      ? scoreJointAlignmentFromMetrics(input.metricScores)
      : null;

  const velocity_score = scoreVelocityFromMetrics(input.velocityMetrics);

  const tempo_sync_score = scoreTempoSync({
    targetBpm: input.targetBpm,
    repTimestampsMs: input.repTimestampsMs,
    repDurationsMs: input.repDurationsMs,
    movementScore: movement_quality_score,
    beatSync: input.beatSync,
  });

  const rep_consistency_score = scoreRepConsistency({
    engineConsistencyScore: input.engineConsistencyScore,
    velocityMetrics: input.velocityMetrics,
  });

  if (
    movement_quality_score == null &&
    joint_alignment_score == null &&
    reasons.length === 0
  ) {
    pushReason("Pose or metric data was missing for grading.");
  }

  const sufficient =
    reasons.length === 0 &&
    movement_quality_score != null &&
    joint_alignment_score != null;

  const present = {
    movement_quality: sufficient && movement_quality_score != null,
    joint_alignment: sufficient && joint_alignment_score != null,
    velocity: velocity_score != null,
    tempo_sync: tempo_sync_score != null,
    rep_consistency: rep_consistency_score != null,
  };

  const normalizedWeights = normalizeWeights(present);

  let overall: number | null = null;
  if (sufficient) {
    let acc = 0;
    if (present.movement_quality && movement_quality_score != null) {
      acc += movement_quality_score * (normalizedWeights.movement_quality ?? 0);
    }
    if (present.joint_alignment && joint_alignment_score != null) {
      acc += joint_alignment_score * (normalizedWeights.joint_alignment ?? 0);
    }
    if (present.velocity && velocity_score != null) {
      acc += velocity_score * (normalizedWeights.velocity ?? 0);
    }
    if (present.tempo_sync && tempo_sync_score != null) {
      acc += tempo_sync_score * (normalizedWeights.tempo_sync ?? 0);
    }
    if (present.rep_consistency && rep_consistency_score != null) {
      acc += rep_consistency_score * (normalizedWeights.rep_consistency ?? 0);
    }
    overall = clampScore100(acc);
  }

  const base: Omit<VideoGradeReport, "coaching_tips" | "strengths" | "improvements"> = {
    version: 1,
    sufficient,
    insufficientReasons: sufficient ? [] : reasons,
    movement_quality_score,
    joint_alignment_score,
    velocity_score,
    tempo_sync_score,
    rep_consistency_score,
    overall_score: overall,
    weightsUsed: { ...DEFAULT_VIDEO_GRADE_WEIGHTS },
    normalizedWeights,
  };

  const narrative = buildCoachingNarrative(base);

  return { ...base, ...narrative };
}

export function parseVelocityMetricsFromRaw(
  raw: Record<string, unknown> | null | undefined
): ComputeVideoGradeInput["velocityMetrics"] {
  if (!raw || typeof raw !== "object") return null;
  const vm = raw.velocityMetrics;
  if (!vm || typeof vm !== "object") return null;
  return vm as ComputeVideoGradeInput["velocityMetrics"];
}

export function parseRepTimestampsFromUploadMeta(
  meta: Record<string, unknown> | null | undefined
): number[] | null {
  if (!meta) return null;
  const raw = meta.repTimestampsMs;
  if (!Array.isArray(raw)) return null;
  const nums = raw.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  return nums.length >= 2 ? nums : null;
}

export function parseTargetBpmFromMeta(
  sessionDevice: Record<string, unknown> | null | undefined,
  uploadMeta: Record<string, unknown> | null | undefined
): number | null {
  const candidates = [
    uploadMeta?.targetBpm,
    uploadMeta?.metronomeBpm,
    (uploadMeta?.metronomeSettings as Record<string, unknown> | undefined)?.bpm,
    sessionDevice?.targetBpm,
    (sessionDevice?.metronomeSettings as Record<string, unknown> | undefined)?.bpm,
  ];
  for (const c of candidates) {
    if (typeof c === "number" && Number.isFinite(c) && c > 0 && c < 300) {
      return c;
    }
  }
  return null;
}

/**
 * Extract optional beat-sync hints stored on rep capture uploads (Just Lift / metronome payloads).
 */
export function parseBeatSyncContextFromUploadMeta(
  meta: Record<string, unknown> | null | undefined
): RhythmBeatSyncInput | undefined {
  if (!meta) return undefined;
  const bs = meta.beatSync as Record<string, unknown> | undefined;

  const rawStart =
    meta.metronomeStartTimestampMs ?? bs?.startTimestampMs ?? meta.beatSyncStartMs;
  const startTimestampMs =
    typeof rawStart === "number" && Number.isFinite(rawStart) ? rawStart : undefined;

  const rawOffset =
    meta.calibrationOffsetMs ?? bs?.offsetMs ?? meta.audioCalibrationMs;
  const offsetMs =
    typeof rawOffset === "number" && Number.isFinite(rawOffset) ? rawOffset : undefined;

  const mSettings = meta.metronomeSettings as Record<string, unknown> | undefined;
  const movementType =
    sanitizeBeatSyncScoringMovement(mSettings?.movementPhase ?? meta.movementPhase) ??
    sanitizeBeatSyncScoringMovement(bs?.movementType) ??
    undefined;

  const subdivFromMeta =
    typeof bs?.subdivisionsPerBeat === "number"
      ? sanitizeBeatSyncSubdivision(bs.subdivisionsPerBeat)
      : subdivisionsPerBeatFromMetronomeLabel(mSettings?.subdivision ?? meta.metronomeSubdivision);

  const tempoRelationRaw = bs?.tempoRelation ?? meta.tempoRelation ?? meta.bpmTrainingMode;
  const tempoRelation = sanitizeTempoRelation(tempoRelationRaw);

  if (
    startTimestampMs === undefined &&
    offsetMs === undefined &&
    movementType === undefined &&
    subdivFromMeta === 1 &&
    tempoRelation === "normal"
  ) {
    return undefined;
  }

  return {
    ...(startTimestampMs !== undefined ? { startTimestampMs } : {}),
    ...(offsetMs !== undefined ? { offsetMs } : {}),
    ...(movementType !== undefined ? { movementType } : {}),
    ...(subdivFromMeta !== 1 ? { subdivisionsPerBeat: subdivFromMeta } : {}),
    ...(tempoRelation !== "normal" ? { tempoRelation } : {}),
  };
}
