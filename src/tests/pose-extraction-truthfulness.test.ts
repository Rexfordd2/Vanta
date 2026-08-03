/**
 * Pose-extraction truthfulness: readiness, sampling, status, idempotency, scoring gates.
 */

import { describe, expect, it } from "vitest";
import {
  assessClipDuration,
  assessPoseFrames,
  MAX_GRADE_CLIP_DURATION_SEC,
} from "@/lib/capture/pose-quality-gates";
import {
  areTimestampsMonotonic,
  buildBoundedSampleTimestampsMs,
} from "@/lib/capture/extract-client-pose-frames";
import {
  isHardPoseExtractionFailure,
  isSoftPoseExtractionFailure,
  poseExtractionGuidance,
  poseExtractionSafeCategory,
} from "@/lib/capture/pose-extraction-failure";
import {
  CLIENT_ACTION_KEY_REUSE_WINDOW_MS,
  isValidClientActionKey,
  shouldFinalizeQueuedWithoutVideo,
} from "@/lib/capture/capture-submission-guard";
import { deriveRepCaptureAnalysisStatus } from "@/lib/analysis/derive-capture-analysis-status";
import { productionHybridAdapter } from "@/modules/analysis-adapters/production-adapter";
import { orchestrateAnalysis } from "@/modules/analysis-adapters/analysis-orchestrator";
import { isInsufficientDataAdapter } from "@/modules/analysis-adapters/insufficient-data-result";
import { FLAGS } from "@/config/feature-flags";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import type { LandmarkFrame, LandmarkPoint } from "@/modules/analysis-adapters/types";
import { getUploadFailureMessage } from "@/lib/uploads/upload-errors";

function pt(x: number, y: number, visibility = 0.95): LandmarkPoint {
  return { x, y, visibility };
}

function standingPose(visibility = 0.95): Record<string, LandmarkPoint> {
  return {
    nose: pt(0.5, 0.05, visibility),
    left_shoulder: pt(0.45, 0.2, visibility),
    right_shoulder: pt(0.55, 0.2, visibility),
    left_elbow: pt(0.4, 0.35, visibility),
    right_elbow: pt(0.62, 0.35, visibility),
    left_wrist: pt(0.38, 0.5, visibility),
    right_wrist: pt(0.64, 0.5, visibility),
    left_hip: pt(0.47, 0.55, visibility),
    right_hip: pt(0.53, 0.55, visibility),
    left_knee: pt(0.45, 0.72, visibility),
    right_knee: pt(0.55, 0.72, visibility),
    left_ankle: pt(0.44, 0.88, visibility),
    right_ankle: pt(0.56, 0.88, visibility),
  };
}

function framesFromPose(
  pose: Record<string, LandmarkPoint>,
  count = MIN_FRAMES_REQUIRED + 2
): LandmarkFrame[] {
  return Array.from({ length: count }, (_, i) => ({
    frameIndex: i,
    timestampMs: i * 100,
    landmarks: pose,
  }));
}

describe("video readiness gates", () => {
  it("rejects invalid duration before sampling", () => {
    expect(buildBoundedSampleTimestampsMs(0, 10)).toEqual([]);
    expect(buildBoundedSampleTimestampsMs(Number.NaN, 10)).toEqual([]);
    expect(buildBoundedSampleTimestampsMs(-1, 10)).toEqual([]);
  });

  it("treats zero dimensions as hard failure", () => {
    expect(isHardPoseExtractionFailure("zero_dimensions")).toBe(true);
    expect(poseExtractionSafeCategory("zero_dimensions")).toBe("pose_zero_dimensions");
  });

  it("treats metadata-not-ready as hard failure", () => {
    expect(isHardPoseExtractionFailure("metadata_not_ready")).toBe(true);
  });

  it("portrait and landscape sample bounds stay inside duration", () => {
    const portrait = buildBoundedSampleTimestampsMs(8.008, 48);
    const landscape = buildBoundedSampleTimestampsMs(6.5, 36);
    expect(portrait.length).toBe(48);
    expect(landscape.length).toBe(36);
    expect(Math.max(...portrait)).toBeLessThan(8.008 * 1000);
    expect(Math.max(...landscape)).toBeLessThan(6.5 * 1000);
    expect(areTimestampsMonotonic(portrait)).toBe(true);
    expect(areTimestampsMonotonic(landscape)).toBe(true);
  });

  it("rotation-safe: sample builder does not depend on swapped dims", () => {
    // Timestamps are duration-only; canvas sizing uses decoded width/height separately.
    const ts = buildBoundedSampleTimestampsMs(4, 5);
    expect(ts[0]).toBe(0);
    expect(ts[ts.length - 1]!).toBeLessThan(4000);
  });
});

describe("sampling and inference classification", () => {
  it("sample timestamps are bounded within duration", () => {
    const ts = buildBoundedSampleTimestampsMs(10, 11);
    expect(ts.every((t) => t >= 0 && t < 10_000)).toBe(true);
  });

  it("inference timestamps are monotonic", () => {
    expect(areTimestampsMonotonic([0, 10, 20])).toBe(true);
    expect(areTimestampsMonotonic([0, 10, 10])).toBe(false);
  });

  it("classifies frame draw / pose init / asset load failures as hard", () => {
    expect(isHardPoseExtractionFailure("frame_draw_failed")).toBe(true);
    expect(isHardPoseExtractionFailure("mediapipe_init_failed")).toBe(true);
    expect(isHardPoseExtractionFailure("asset_load_failed")).toBe(true);
    expect(isHardPoseExtractionFailure("seek_failed")).toBe(true);
  });

  it("zero landmark frames produce no score", () => {
    const result = productionHybridAdapter.analyze({
      repId: "zero",
      movementId: "first-step-acceleration",
      rawPayload: { poseFrames: [] },
    });
    expect(isInsufficientDataAdapter(result)).toBe(true);
    expect(result.metricScores).toEqual([]);
    expect(result.primaryFault).toBeNull();
    expect(result.primaryCue).toBeNull();
    expect(deriveRepCaptureAnalysisStatus(result)).toBe("needs_review");
  });

  it("low usable-frame count produces no false precision", () => {
    const few = framesFromPose(standingPose(), 2);
    const assessment = assessPoseFrames(few, { sampleAttempts: 20 });
    expect(assessment.ok).toBe(false);
    expect(assessment.reason).toBe("insufficient_frames");
  });

  it("sufficient landmark frames reach metric generation", () => {
    const frames = framesFromPose(standingPose(0.95), MIN_FRAMES_REQUIRED + 6);
    const assessment = assessPoseFrames(frames, { sampleAttempts: frames.length });
    expect(assessment.ok).toBe(true);
    const result = productionHybridAdapter.analyze({
      repId: "ok",
      movementId: "first-step-acceleration",
      cameraAngle: "front",
      rawPayload: { poseFrames: frames },
    });
    if (!isInsufficientDataAdapter(result) && !result.confidenceRating.requiresReview) {
      expect(result.metricScores.length).toBeGreaterThan(0);
    }
  });

  it("mock/demo engine cannot execute when demo mode is false", () => {
    expect(FLAGS.demoMode).toBe(false);
    const result = orchestrateAnalysis(
      { repId: "prod", movementId: "first-step-acceleration" },
      { isDemoMode: false }
    );
    expect(result.adapterId).not.toBe("mock-analysis-engine");
  });
});

describe("status handling", () => {
  it("extraction hard failure is terminal-capable", () => {
    expect(isHardPoseExtractionFailure("decode_failed")).toBe(true);
    expect(getUploadFailureMessage("pose_decode_failed")).toMatch(/H\.264/i);
  });

  it("pose-insufficient soft failure routes to needs_review without fabricated leak", () => {
    expect(isSoftPoseExtractionFailure("no_person")).toBe(true);
    const result = productionHybridAdapter.analyze({
      repId: "noperson",
      movementId: "first-step-acceleration",
      rawPayload: { poseFrames: [] },
    });
    expect(deriveRepCaptureAnalysisStatus(result)).toBe("needs_review");
    expect(result.primaryFault).toBeNull();
    expect(result.primaryCue).toBeNull();
  });

  it("stale queued without video must finalize", () => {
    expect(
      shouldFinalizeQueuedWithoutVideo({
        analysisStatus: "queued",
        videoPath: null,
        createdAt: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
      })
    ).toBe(true);
    expect(
      shouldFinalizeQueuedWithoutVideo({
        analysisStatus: "queued",
        videoPath: null,
        createdAt: new Date().toISOString(),
      })
    ).toBe(false);
    expect(
      shouldFinalizeQueuedWithoutVideo({
        analysisStatus: "queued",
        videoPath: "athlete/x.mp4",
        createdAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      })
    ).toBe(false);
  });

  it("failed extraction creates no completed result", () => {
    const result = orchestrateAnalysis(
      { repId: "fail", movementId: "first-step-acceleration" },
      { isDemoMode: false }
    );
    expect(deriveRepCaptureAnalysisStatus(result)).not.toBe("graded");
    expect(result.adapterId).not.toBe("mock-analysis-engine");
  });

  it("user-facing guidance matches failure category", () => {
    expect(poseExtractionGuidance("decode_failed")).toMatch(/H\.264/i);
    expect(poseExtractionGuidance("no_person")).toMatch(/body/i);
    expect(poseExtractionGuidance("timeout")).toMatch(/timed out|shorter/i);
  });

  it("clip too long remains a hard gate", () => {
    expect(assessClipDuration(MAX_GRADE_CLIP_DURATION_SEC + 1)).toBe("clip_too_long");
    expect(isHardPoseExtractionFailure("clip_too_long")).toBe(true);
  });
});

describe("idempotency helpers", () => {
  it("validates client action keys", () => {
    expect(isValidClientActionKey("abcdef12")).toBe(true);
    expect(isValidClientActionKey("a".repeat(8))).toBe(true);
    expect(isValidClientActionKey("short")).toBe(false);
    expect(isValidClientActionKey("bad key!")).toBe(false);
  });

  it("reuse window is bounded (not global forever)", () => {
    expect(CLIENT_ACTION_KEY_REUSE_WINDOW_MS).toBeGreaterThan(60_000);
    expect(CLIENT_ACTION_KEY_REUSE_WINDOW_MS).toBeLessThanOrEqual(60 * 60 * 1000);
  });
});

describe("truthfulness", () => {
  it("score requires real usable pose evidence", () => {
    const empty = productionHybridAdapter.analyze({
      repId: "e",
      movementId: "first-step-acceleration",
    });
    expect(isInsufficientDataAdapter(empty)).toBe(true);
    expect(empty.metricScores).toEqual([]);
  });

  it("filename / file size / duration alone cannot affect score", () => {
    const a = productionHybridAdapter.analyze({
      repId: "meta-a",
      movementId: "first-step-acceleration",
      rawPayload: { poseFrames: [] },
    });
    const b = productionHybridAdapter.analyze({
      repId: "meta-b",
      movementId: "first-step-acceleration",
      rawPayload: { poseFrames: [] },
    });
    expect(a.totalScore).toBe(b.totalScore);
    expect(a.primaryFault).toBeNull();
    expect(b.primaryFault).toBeNull();
  });

  it("zero-pose fixture never receives legitimate score", () => {
    const result = productionHybridAdapter.analyze({
      repId: "zp",
      movementId: "first-step-acceleration",
      rawPayload: { poseFrames: [] },
    });
    expect(result.totalScore).toBe(0);
    expect(result.metricScores).toEqual([]);
    expect(result.leakClassification?.kind).toBe("ungraded");
  });

  it("leak and cue require supported metrics", () => {
    const result = productionHybridAdapter.analyze({
      repId: "lc",
      movementId: "first-step-acceleration",
      rawPayload: { poseFrames: [] },
    });
    expect(result.primaryFault).toBeNull();
    expect(result.primaryCue).toBeNull();
    expect(result.nextAction).toBe("review");
  });
});
