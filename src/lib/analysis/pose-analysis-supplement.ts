import { POSE_VELOCITY_DEFAULT_SCALE_METERS_PER_UNIT } from "@/lib/analysis/pose-velocity-defaults";
import { serializeVelocityMetricsForDb } from "@/lib/analysis/serialize-velocity-metrics";
import { extractKeypointVelocityMetrics } from "@/lib/analysis/keypoint-velocity-provider";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";

/**
 * Fields merged into persisted `rep_analyses.raw_output` alongside scoring notes.
 * Does **not** store landmark arrays — only counts + heuristic velocity envelope.
 */
export function buildPoseSupplementaryRawPayload(
  poseFrames: LandmarkFrame[] | undefined
): Record<string, unknown> | undefined {
  if (!poseFrames?.length) return undefined;

  const base: Record<string, unknown> = {
    poseFrameCount: poseFrames.length,
  };

  if (poseFrames.length >= MIN_FRAMES_REQUIRED) {
    base.scaleMetersPerUnit = POSE_VELOCITY_DEFAULT_SCALE_METERS_PER_UNIT;
    const keypointVm = extractKeypointVelocityMetrics({
      poseFrames,
      scaleMetersPerUnit: POSE_VELOCITY_DEFAULT_SCALE_METERS_PER_UNIT,
    });
    if (
      keypointVm &&
      keypointVm.source !== "unavailable" &&
      keypointVm.avgConcentricMps != null &&
      keypointVm.peakConcentricMps != null
    ) {
      base.velocityMetrics = serializeVelocityMetricsForDb(keypointVm);
    }
  }

  return base;
}
