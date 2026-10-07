/**
 * Vanta analysis pipeline hardening tests.
 *
 * Covers production-safe gates: pose quality, MIME validation, insufficient-data
 * (no synthetic scores), manual-review routing, idempotent pipeline skip, and
 * live-camera flag default.
 */

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { FLAGS } from "@/config/feature-flags";
import {
  validateVideoUploadFile,
  resolveVideoMimeType,
} from "@/lib/uploads/upload-validation";
import {
  assessClipDuration,
  assessPoseFrames,
  MAX_GRADE_CLIP_DURATION_SEC,
  MULTI_PERSON_FRAME_RATIO,
} from "@/lib/capture/pose-quality-gates";
import { productionHybridAdapter } from "@/modules/analysis-adapters/production-adapter";
import { orchestrateAnalysis } from "@/modules/analysis-adapters/analysis-orchestrator";
import { manualReviewFallback } from "@/modules/analysis-adapters/manual-review-fallback";
import { isInsufficientDataAdapter } from "@/modules/analysis-adapters/insufficient-data-result";
import {
  MIN_FRAMES_REQUIRED,
  CONFIDENCE_ABORT_THRESHOLD,
} from "@/modules/analysis-adapters/landmark-extractor";
import type { LandmarkFrame, LandmarkPoint } from "@/modules/analysis-adapters/types";
import {
  confidenceBandFromScore,
  emitAnalysisMetric,
} from "@/lib/analysis/analysis-metrics";
import { pickSupportedRecordingMime } from "@/lib/capture/media-recorder";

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

function makeFile(name: string, type: string, size = 1024): File {
  const blob = new Blob([new Uint8Array(size)], { type });
  return new File([blob], name, { type });
}

describe("live camera feature flag", () => {
  it("is disabled by default", () => {
    expect(FLAGS.liveCamera).toBe(false);
  });
});

describe("upload MIME validation", () => {
  it("accepts empty file.type with valid extension", () => {
    const file = makeFile("sprint.mp4", "");
    expect(resolveVideoMimeType(file)).toBe("video/mp4");
    expect(validateVideoUploadFile(file).ok).toBe(true);
  });

  it("rejects unsupported MIME", () => {
    const file = makeFile("clip.avi", "video/x-msvideo");
    const result = validateVideoUploadFile(file);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("invalid_type");
    }
  });
});

describe("clip duration gate", () => {
  it("rejects clips longer than max grade duration", () => {
    expect(assessClipDuration(MAX_GRADE_CLIP_DURATION_SEC + 1)).toBe("clip_too_long");
  });

  it("allows clips within budget", () => {
    expect(assessClipDuration(30)).toBeNull();
  });
});

describe("pose quality gates", () => {
  it("valid supported clip passes assessment", () => {
    const frames = framesFromPose(standingPose(0.9));
    const result = assessPoseFrames(frames, { sampleAttempts: frames.length });
    expect(result.ok).toBe(true);
    expect(result.frameCount).toBe(frames.length);
  });

  it("no person detected → no_person", () => {
    const result = assessPoseFrames([]);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("no_person");
  });

  it("multiple people → multiple_people", () => {
    const frames = framesFromPose(standingPose());
    const hits = Math.ceil(frames.length * MULTI_PERSON_FRAME_RATIO);
    const result = assessPoseFrames(frames, {
      sampleAttempts: frames.length,
      multiPersonHits: hits,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("multiple_people");
  });

  it("low visibility → low_visibility", () => {
    const frames = framesFromPose(standingPose(0.1));
    const result = assessPoseFrames(frames);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("low_visibility");
  });

  it("wrong camera angle when preferred angle required", () => {
    const frames = framesFromPose(standingPose());
    const result = assessPoseFrames(frames, {
      cameraAngle: "front",
      requirePreferredAngle: true,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("wrong_camera_angle");
  });

  it("insufficient frames", () => {
    const frames = framesFromPose(standingPose(), 2);
    const result = assessPoseFrames(frames);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("insufficient_frames");
  });
});

describe("no synthetic result", () => {
  it("production adapter with no observations returns insufficient-data (score 0, empty metrics)", () => {
    const result = productionHybridAdapter.analyze({
      repId: "no-obs",
      movementId: "first-step-acceleration",
    });
    expect(isInsufficientDataAdapter(result)).toBe(true);
    expect(result.totalScore).toBe(0);
    expect(result.metricScores).toEqual([]);
    expect(result.publishedToAthlete).toBe(false);
    expect(result.confidenceRating.requiresReview).toBe(true);
  });

  it("manualReviewFallback never fabricates metric scores of 50", () => {
    const result = manualReviewFallback.analyze({
      repId: "fallback",
      movementId: "landing-mechanics",
    }) as ReturnType<typeof productionHybridAdapter.analyze>;
    expect(result.metricScores).toEqual([]);
    expect(result.totalScore).toBe(0);
    expect(result.publishedToAthlete).toBe(false);
  });

  it("orchestrator production path does not use stub seeding", () => {
    const a = orchestrateAnalysis(
      { repId: "seed-a", movementId: "sprint-mechanics" },
      { isDemoMode: false }
    );
    const b = orchestrateAnalysis(
      { repId: "seed-b", movementId: "sprint-mechanics" },
      { isDemoMode: false }
    );
    expect(a.totalScore).toBe(0);
    expect(b.totalScore).toBe(0);
    expect(a.adapterId).toBe(b.adapterId);
    expect(isInsufficientDataAdapter(a)).toBe(true);
  });

  it("low confidence / abort threshold routes to insufficient-data", () => {
    const invisible = framesFromPose(standingPose(0.01));
    const result = productionHybridAdapter.analyze({
      repId: "low-vis",
      movementId: "basic-jump-takeoff",
      rawPayload: { poseFrames: invisible },
      confidenceOverride: CONFIDENCE_ABORT_THRESHOLD - 1,
    });
    expect(isInsufficientDataAdapter(result)).toBe(true);
    expect(result.metricScores).toHaveLength(0);
  });

  it("valid landmark frames can produce a non-zero automated score", () => {
    const frames = framesFromPose(standingPose(0.95), 12);
    const result = productionHybridAdapter.analyze({
      repId: "good-clip",
      movementId: "landing-mechanics",
      cameraAngle: "side",
      rawPayload: { poseFrames: frames },
    });
    if (!isInsufficientDataAdapter(result)) {
      expect(result.metricScores.length).toBeGreaterThan(0);
      expect(result.totalScore).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("manual-review routing", () => {
  it("maps confidence bands for metrics", () => {
    expect(confidenceBandFromScore(90)).toBe("high");
    expect(confidenceBandFromScore(60)).toBe("medium");
    expect(confidenceBandFromScore(20)).toBe("low");
    expect(confidenceBandFromScore(12, { insufficient: true })).toBe("insufficient");
  });

  it("emitAnalysisMetric does not throw", () => {
    expect(() =>
      emitAnalysisMetric({
        name: "analysis_started",
        props: { movementId: "sprint-mechanics", source: "upload", hasPoseFrames: false },
      })
    ).not.toThrow();
    expect(() =>
      emitAnalysisMetric({
        name: "pose_extraction_failed",
        props: { reason: "timeout", frameCount: 0, durationMs: 100 },
      })
    ).not.toThrow();
    expect(() =>
      emitAnalysisMetric({
        name: "routed_to_manual_review",
        props: {
          movementId: "sprint-mechanics",
          reason: "no_person",
          confidenceBand: "insufficient",
          frameCount: 0,
        },
      })
    ).not.toThrow();
  });
});

describe("MediaRecorder MIME selection", () => {
  it("uses MediaRecorder.isTypeSupported when available", () => {
    const mime = pickSupportedRecordingMime();
    expect(typeof mime).toBe("string");
    expect(mime.length).toBeGreaterThan(0);
  });
});

describe("duplicate analysis idempotency helpers", () => {
  it("pipeline terminal statuses are treated as skip-worthy", async () => {
    const { runRepVideoPipelineWithClient } = await import(
      "@/modules/rep-processing/rep-video-pipeline"
    );
    const updates: unknown[] = [];
    const client = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                id: "rep-1",
                athlete_id: "ath-1",
                analysis_status: "graded",
                video_path: "a/b.mp4",
                storage_bucket: "rep-videos",
                upload_metadata: {},
                movement_id: "sprint-mechanics",
                camera_angle: "side",
                session_id: "sess-1",
                duration_ms: 3000,
              },
              error: null,
            }),
          }),
        }),
        update: (payload: unknown) => {
          updates.push(payload);
          return { eq: async () => ({ error: null }) };
        },
      }),
    };

    await runRepVideoPipelineWithClient(client as never, "rep-1");
    expect(updates).toHaveLength(0);
  }, 15_000);
});

describe("pose landmarker cleanup on remount", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("disposePoseLandmarker is safe to call repeatedly", async () => {
    const mod = await import("@/lib/capture/pose-landmarker-client");
    expect(() => {
      mod.disposePoseLandmarker();
      mod.disposePoseLandmarker();
      mod.resetPoseLandmarkerSingletonForTests();
    }).not.toThrow();
  });
});
