/**
 * Pure pose-quality gates for LandmarkFrame[] — unit-testable without MediaPipe.
 */

import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";

/** Max clip length accepted for automated client-side pose sampling (seconds). */
export const MAX_GRADE_CLIP_DURATION_SEC = 90;

/** @deprecated Prefer POSE_EXTRACTION_LOOP_TIMEOUT_MS — kept for older callers. */
export const POSE_EXTRACTION_TIMEOUT_MS = 35_000;

/** Mean landmark visibility below this → low_visibility (0–1 scale). */
export const LOW_VISIBILITY_THRESHOLD = 0.35;

/** Fraction of sampled frames with a second pose → multiple_people. */
export const MULTI_PERSON_FRAME_RATIO = 0.25;

export type PoseQualityFailureReason =
  | "no_person"
  | "multiple_people"
  | "low_visibility"
  | "insufficient_frames"
  | "clip_too_long"
  | "wrong_camera_angle"
  | "timeout"
  | "initialization_timeout"
  | "extraction_timeout"
  | "analysis_request_timeout"
  | "handoff_failed"
  | "wasm_unavailable"
  | "decode_failed"
  | "unsupported_mime"
  | "aborted"
  | "metadata_not_ready"
  | "zero_dimensions"
  | "seek_failed"
  | "frame_draw_failed"
  | "mediapipe_init_failed"
  | "asset_load_failed";

export interface PoseQualityAssessment {
  ok: boolean;
  reason?: PoseQualityFailureReason;
  frameCount: number;
  meanVisibility: number;
  multiPersonFrameRatio: number;
}

function frameMeanVisibility(frame: LandmarkFrame): number {
  const points = Object.values(frame.landmarks);
  if (points.length === 0) return 0;
  const sum = points.reduce((acc, p) => acc + (p.visibility ?? 0), 0);
  return sum / points.length;
}

/**
 * Assess whether extracted frames are usable for automated scoring.
 * `multiPersonHits` is the count of sampled timestamps where a second pose was present.
 */
export function assessPoseFrames(
  frames: LandmarkFrame[],
  opts?: {
    sampleAttempts?: number;
    multiPersonHits?: number;
    cameraAngle?: string;
    /** Prefer side / rear_45 for Phase 1; front still grades but may fail this gate when flagged. */
    requirePreferredAngle?: boolean;
  }
): PoseQualityAssessment {
  const sampleAttempts = opts?.sampleAttempts ?? frames.length;
  const multiPersonHits = opts?.multiPersonHits ?? 0;
  const multiPersonFrameRatio =
    sampleAttempts > 0 ? multiPersonHits / sampleAttempts : 0;

  if (frames.length === 0) {
    return {
      ok: false,
      reason: "no_person",
      frameCount: 0,
      meanVisibility: 0,
      multiPersonFrameRatio,
    };
  }

  if (frames.length < MIN_FRAMES_REQUIRED) {
    return {
      ok: false,
      reason: "insufficient_frames",
      frameCount: frames.length,
      meanVisibility: 0,
      multiPersonFrameRatio,
    };
  }

  if (multiPersonFrameRatio >= MULTI_PERSON_FRAME_RATIO) {
    return {
      ok: false,
      reason: "multiple_people",
      frameCount: frames.length,
      meanVisibility: 0,
      multiPersonFrameRatio,
    };
  }

  const meanVisibility =
    frames.reduce((acc, f) => acc + frameMeanVisibility(f), 0) / frames.length;

  if (meanVisibility < LOW_VISIBILITY_THRESHOLD) {
    return {
      ok: false,
      reason: "low_visibility",
      frameCount: frames.length,
      meanVisibility,
      multiPersonFrameRatio,
    };
  }

  if (
    opts?.requirePreferredAngle &&
    opts.cameraAngle === "front"
  ) {
    return {
      ok: false,
      reason: "wrong_camera_angle",
      frameCount: frames.length,
      meanVisibility,
      multiPersonFrameRatio,
    };
  }

  return {
    ok: true,
    frameCount: frames.length,
    meanVisibility,
    multiPersonFrameRatio,
  };
}

export function assessClipDuration(durationSec: number): PoseQualityFailureReason | null {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return null;
  if (durationSec > MAX_GRADE_CLIP_DURATION_SEC) return "clip_too_long";
  return null;
}
