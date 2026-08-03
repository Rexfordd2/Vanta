/**
 * Safe pose-extraction failure categories and athlete-facing guidance.
 * No IDs, paths, or landmark payloads — classification only.
 */

import type { PoseQualityFailureReason } from "@/lib/capture/pose-quality-gates";

/** Hard failures: video never yielded usable decoded frames for inference. */
export const HARD_POSE_EXTRACTION_FAILURES: ReadonlySet<PoseQualityFailureReason> = new Set([
  "wasm_unavailable",
  "decode_failed",
  "unsupported_mime",
  "timeout",
  "initialization_timeout",
  "extraction_timeout",
  "analysis_request_timeout",
  "handoff_failed",
  "clip_too_long",
  "zero_dimensions",
  "metadata_not_ready",
  "seek_failed",
  "frame_draw_failed",
  "mediapipe_init_failed",
  "asset_load_failed",
]);

/** Soft failures: frames decoded but pose evidence insufficient for scoring. */
export const SOFT_POSE_EXTRACTION_FAILURES: ReadonlySet<PoseQualityFailureReason> = new Set([
  "no_person",
  "multiple_people",
  "low_visibility",
  "insufficient_frames",
  "wrong_camera_angle",
]);

export function isHardPoseExtractionFailure(
  reason: PoseQualityFailureReason | undefined
): boolean {
  return reason != null && HARD_POSE_EXTRACTION_FAILURES.has(reason);
}

export function isSoftPoseExtractionFailure(
  reason: PoseQualityFailureReason | undefined
): boolean {
  return reason != null && SOFT_POSE_EXTRACTION_FAILURES.has(reason);
}

/** Athlete-safe re-upload / framing guidance for a failure category. */
export function poseExtractionGuidance(
  reason: PoseQualityFailureReason | undefined
): string {
  switch (reason) {
    case "wasm_unavailable":
    case "mediapipe_init_failed":
    case "asset_load_failed":
      return "Pose analysis could not start on this device. Retry on a current browser, or re-export the clip as an H.264 MP4 and upload again.";
    case "unsupported_mime":
      return "This file type is not supported. Export an H.264 MP4 (or compatible MOV) and upload again.";
    case "decode_failed":
    case "zero_dimensions":
    case "metadata_not_ready":
    case "seek_failed":
    case "frame_draw_failed":
      return "This video could not be decoded for pose analysis. Re-export as an H.264 MP4 (avoid HEVC-only phone exports) and upload again.";
    case "timeout":
    case "extraction_timeout":
      return "Pose extraction timed out before enough frames were ready. Try a shorter clip or a smaller H.264 MP4 export.";
    case "initialization_timeout":
      return "Pose analysis could not finish starting on this device. Retry on a current browser with a stable connection.";
    case "analysis_request_timeout":
      return "Grading did not finish after pose evidence was ready. Submit the clip again.";
    case "handoff_failed":
      return "Pose evidence could not be delivered for grading. Submit the clip again.";
    case "clip_too_long":
      return "This clip is too long for automated grading. Trim to under 90 seconds and upload again.";
    case "no_person":
    case "insufficient_frames":
      return "No usable full-body pose was detected. Keep the whole body in frame, improve lighting, and face the camera as prompted.";
    case "low_visibility":
      return "Joints were too hard to see. Improve lighting, avoid occlusion, and keep the athlete fully in frame.";
    case "multiple_people":
      return "More than one person was visible. Record a single athlete filling most of the frame.";
    case "wrong_camera_angle":
      return "Camera angle did not match the movement requirement. Retake from the requested angle.";
    case "aborted":
      return "Analysis was cancelled before pose extraction finished. Submit the clip again when ready.";
    default:
      return "Automated pose analysis could not finish. Re-export as H.264 MP4 and upload again, keeping the full body visible.";
  }
}

/** Safe category string persisted on captures (no PII). */
export function poseExtractionSafeCategory(
  reason: PoseQualityFailureReason | undefined
): string {
  if (!reason) return "pose_extraction_failed";
  return `pose_${reason}`;
}
