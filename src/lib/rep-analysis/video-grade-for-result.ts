import type { MovementScoringResult } from "@/types/analysis";
import type { SupabaseTypedClient } from "@/lib/supabase/types";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { buildPoseSupplementaryRawPayload } from "@/lib/analysis/pose-analysis-supplement";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import {
  computeVideoGrade,
  parseVelocityMetricsFromRaw,
  parseRepTimestampsFromUploadMeta,
  parseTargetBpmFromMeta,
  parseBeatSyncContextFromUploadMeta,
} from "@/modules/video-grading";
import { isInsufficientDataAdapter } from "@/modules/analysis-adapters/insufficient-data-result";

/**
 * Loads session + capture metadata and builds the persisted `VideoGradeReport`
 * from the scoring engine output and optional pose frames.
 */
export async function computeVideoGradeForRepCapture(
  supabase: SupabaseTypedClient,
  captureId: string,
  sessionId: string,
  result: MovementScoringResult,
  poseFrames: LandmarkFrame[] | undefined
): Promise<ReturnType<typeof computeVideoGrade>> {
  const [{ data: capMeta }, { data: sess }] = await Promise.all([
    supabase
      .from("rep_captures")
      .select("upload_metadata, duration_ms")
      .eq("id", captureId)
      .maybeSingle(),
    supabase.from("sessions").select("device_metadata").eq("id", sessionId).maybeSingle(),
  ]);

  const uploadMeta = (capMeta?.upload_metadata ?? {}) as Record<string, unknown>;
  const sessionDev = (sess?.device_metadata ?? {}) as Record<string, unknown>;
  const supplementary = buildPoseSupplementaryRawPayload(poseFrames) ?? {};
  const velocityFromPayload = parseVelocityMetricsFromRaw(supplementary);

  return computeVideoGrade({
    metricScores: result.metricScores,
    engineQualityScore: result.qualityScore,
    engineConsistencyScore: result.consistencyScore,
    poseFrameCount: poseFrames?.length ?? 0,
    minPoseFramesRequired: MIN_FRAMES_REQUIRED,
    velocityMetrics: velocityFromPayload,
    targetBpm: parseTargetBpmFromMeta(sessionDev, uploadMeta),
    repTimestampsMs: parseRepTimestampsFromUploadMeta(uploadMeta),
    repDurationsMs: null,
    beatSync: parseBeatSyncContextFromUploadMeta(uploadMeta),
    additionalInsufficientReasons: isInsufficientDataAdapter(result)
      ? result.confidenceRating.reasons
      : undefined,
  });
}
