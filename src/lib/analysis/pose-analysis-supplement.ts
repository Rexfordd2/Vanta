import { POSE_VELOCITY_DEFAULT_SCALE_METERS_PER_UNIT } from "@/lib/analysis/pose-velocity-defaults";
import { serializeVelocityMetricsForDb } from "@/lib/analysis/serialize-velocity-metrics";
import { extractKeypointVelocityMetrics } from "@/lib/analysis/keypoint-velocity-provider";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";

export interface PoseAnalysisDiagnostics {
  adapterId?: string;
  frameCount?: number;
  usableFrameCount?: number;
  confidence?: number;
  requiresReview?: boolean;
  failureReason?: string | null;
  reviewReason?: string | null;
  extractionDurationMs?: number | null;
  analysisDurationMs?: number | null;
}

/**
 * Fields merged into persisted `rep_analyses.raw_output` alongside scoring notes.
 * Does **not** store landmark arrays — only counts + heuristic velocity envelope +
 * non-PII diagnostics for truthful postmortems.
 */
export function buildPoseSupplementaryRawPayload(
  poseFrames: LandmarkFrame[] | undefined,
  diagnostics?: PoseAnalysisDiagnostics
): Record<string, unknown> | undefined {
  const frameCount = poseFrames?.length ?? diagnostics?.frameCount ?? 0;
  const hasFrames = (poseFrames?.length ?? 0) > 0;
  const hasDiagnostics = diagnostics != null && Object.keys(diagnostics).length > 0;

  if (!hasFrames && !hasDiagnostics) return undefined;

  const base: Record<string, unknown> = {
    poseFrameCount: frameCount,
  };

  if (diagnostics) {
    if (diagnostics.adapterId != null) base.adapterId = diagnostics.adapterId;
    if (diagnostics.usableFrameCount != null) {
      base.usableFrameCount = diagnostics.usableFrameCount;
    }
    if (diagnostics.confidence != null) base.confidence = diagnostics.confidence;
    if (diagnostics.requiresReview != null) {
      base.requiresReview = diagnostics.requiresReview;
    }
    if (diagnostics.failureReason) base.failureReason = diagnostics.failureReason;
    if (diagnostics.reviewReason) base.reviewReason = diagnostics.reviewReason;
    if (diagnostics.extractionDurationMs != null) {
      base.extractionDurationMs = diagnostics.extractionDurationMs;
    }
    if (diagnostics.analysisDurationMs != null) {
      base.analysisDurationMs = diagnostics.analysisDurationMs;
    }
  }

  if (poseFrames && poseFrames.length >= MIN_FRAMES_REQUIRED) {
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
