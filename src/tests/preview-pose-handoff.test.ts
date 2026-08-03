/**
 * Preview pose handoff: staged budgets, adaptive sampling, sidecar contract, stale-state safety.
 */

import { describe, expect, it } from "vitest";
import {
  POSE_EXTRACTION_LOOP_TIMEOUT_MS,
  POSE_HARD_MAX_SAMPLES,
  POSE_INIT_TIMEOUT_MS,
  POSE_INITIAL_SAMPLE_COUNT,
  POSE_REFINEMENT_SAMPLE_COUNT,
  POSE_SIDECAR_MAX_BYTES,
  withStageTimeout,
} from "@/lib/capture/pose-stage-budgets";
import {
  FIRST_STEP_PHASE_WINDOWS,
  assertSamplePlanValid,
  buildFirstStepInitialTimestampsMs,
  buildFirstStepRefinementTimestampsMs,
  buildUniformSampleTimestampsMs,
} from "@/lib/capture/pose-adaptive-sampling";
import {
  poseHandoffCountsMatch,
  poseSidecarDigest,
  preparePoseSidecarPayload,
} from "@/lib/capture/pose-sidecar-contract";
import { createPoseStageTelemetry } from "@/lib/capture/pose-stage-telemetry";
import { areTimestampsMonotonic } from "@/lib/capture/pose-timestamps";
import {
  isHardPoseExtractionFailure,
  poseExtractionGuidance,
} from "@/lib/capture/pose-extraction-failure";
import { FLAGS } from "@/config/feature-flags";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import { productionHybridAdapter } from "@/modules/analysis-adapters/production-adapter";
import { orchestrateAnalysis } from "@/modules/analysis-adapters/analysis-orchestrator";
import { isInsufficientDataAdapter } from "@/modules/analysis-adapters/insufficient-data-result";
import type { LandmarkFrame, LandmarkPoint } from "@/modules/analysis-adapters/types";
import { shouldFinalizeQueuedWithoutVideo } from "@/lib/capture/capture-submission-guard";

function pt(x: number, y: number, visibility = 0.95): LandmarkPoint {
  return { x, y, visibility };
}

function standingPose(): Record<string, LandmarkPoint> {
  return {
    nose: pt(0.5, 0.05),
    left_shoulder: pt(0.45, 0.2),
    right_shoulder: pt(0.55, 0.2),
    left_elbow: pt(0.4, 0.35),
    right_elbow: pt(0.62, 0.35),
    left_wrist: pt(0.38, 0.5),
    right_wrist: pt(0.64, 0.5),
    left_hip: pt(0.47, 0.55),
    right_hip: pt(0.53, 0.55),
    left_knee: pt(0.45, 0.72),
    right_knee: pt(0.55, 0.72),
    left_ankle: pt(0.44, 0.88),
    right_ankle: pt(0.56, 0.88),
  };
}

function framesFromPose(count = MIN_FRAMES_REQUIRED + 2): LandmarkFrame[] {
  const pose = standingPose();
  return Array.from({ length: count }, (_, i) => ({
    frameIndex: i,
    timestampMs: i * 120,
    landmarks: pose,
  }));
}

describe("staged time budgets", () => {
  it("keeps initialization budget separate from extraction loop", () => {
    expect(POSE_INIT_TIMEOUT_MS).toBeGreaterThan(10_000);
    expect(POSE_EXTRACTION_LOOP_TIMEOUT_MS).toBeGreaterThan(10_000);
    expect(POSE_INIT_TIMEOUT_MS).not.toBe(POSE_EXTRACTION_LOOP_TIMEOUT_MS);
  });

  it("records stage telemetry with cumulative elapsed", () => {
    const t = createPoseStageTelemetry();
    t.mark("pose_init_started");
    t.mark("warmup_completed", { ok: true, count: 1 });
    t.mark("samples_generated", { count: 16 });
    const snap = t.snapshot();
    expect(snap.events.length).toBe(3);
    expect(snap.events[2]!.cumulativeMs).toBeGreaterThanOrEqual(snap.events[0]!.cumulativeMs);
  });

  it("clears stage timer on completion so a later stage is not cancelled", async () => {
    const value = await withStageTimeout(Promise.resolve(42), 50, "stage");
    expect(value).toBe(42);
    await new Promise((r) => setTimeout(r, 80));
    const later = await withStageTimeout(Promise.resolve("ok"), 200, "later");
    expect(later).toBe("ok");
  });

  it("stale abort from a prior attempt does not abort a new attempt", async () => {
    const prior = new AbortController();
    prior.abort();
    await expect(
      withStageTimeout(Promise.resolve(1), 100, "prior", prior.signal)
    ).rejects.toThrow(/aborted/i);

    const next = new AbortController();
    const value = await withStageTimeout(Promise.resolve(2), 100, "next", next.signal);
    expect(value).toBe(2);
  });

  it("stage timeout rejects with a distinct label", async () => {
    await expect(
      withStageTimeout(new Promise(() => {}), 20, "Pose initialization timed out.")
    ).rejects.toThrow(/initialization timed out/i);
  });
});

describe("direct extraction-return handoff", () => {
  it("submits the extraction return value, not a lagged empty React state", () => {
    const extractionReturn = framesFromPose(10);
    const staleReactState: LandmarkFrame[] = [];
    const prepared = preparePoseSidecarPayload(extractionReturn);
    const fromStale = preparePoseSidecarPayload(staleReactState);
    expect(prepared.ok).toBe(true);
    expect(prepared.serializedFrameCount).toBe(10);
    expect(fromStale.ok).toBe(false);
    // Caller must use extractionReturn — stale empty state cannot pass requireNonEmpty.
    expect(prepared.frameCount).not.toBe(fromStale.frameCount);
  });

  it("client frame count equals serialized frame count", () => {
    const frames = framesFromPose(12);
    const prepared = preparePoseSidecarPayload(frames);
    expect(prepared.ok).toBe(true);
    expect(prepared.frameCount).toBe(prepared.serializedFrameCount);
  });

  it("request-size overflow fails safely without submitting", () => {
    const frames = framesFromPose(8);
    const prepared = preparePoseSidecarPayload(frames, { maxBytes: 10 });
    expect(prepared.ok).toBe(false);
    expect(prepared.category).toBe("payload_too_large");
    expect(prepared.payload).toBeUndefined();
  });

  it("schema preserves landmark frames through JSON round-trip", () => {
    const frames = framesFromPose(6);
    const prepared = preparePoseSidecarPayload(frames);
    expect(prepared.ok).toBe(true);
    const parsed = JSON.parse(prepared.payload!) as LandmarkFrame[];
    expect(parsed[0]?.landmarks.left_ankle).toBeDefined();
    expect(parsed.length).toBe(6);
  });
});


describe("adaptive first-step sampling", () => {
  it("initial sample count is bounded", () => {
    const ts = buildFirstStepInitialTimestampsMs(8.008);
    expect(ts.length).toBeGreaterThanOrEqual(8);
    expect(ts.length).toBeLessThanOrEqual(POSE_INITIAL_SAMPLE_COUNT);
    expect(ts.length).toBeLessThanOrEqual(POSE_HARD_MAX_SAMPLES);
    expect(areTimestampsMonotonic(ts)).toBe(true);
    expect(assertSamplePlanValid(8.008, ts)).toBe(true);
  });

  it("covers first-step phase windows", () => {
    const ts = buildFirstStepInitialTimestampsMs(8);
    const usable = 8 * 1000 * 0.98;
    for (const phase of FIRST_STEP_PHASE_WINDOWS) {
      const start = phase.start * usable;
      const end = phase.end * usable;
      const hit = ts.some((t) => t >= start - 50 && t <= end + 50);
      expect(hit, phase.id).toBe(true);
    }
  });

  it("refinement only adds frames within hard max", () => {
    const initial = buildFirstStepInitialTimestampsMs(8);
    const refinement = buildFirstStepRefinementTimestampsMs(8, initial);
    expect(refinement.length).toBeLessThanOrEqual(POSE_REFINEMENT_SAMPLE_COUNT);
    expect(initial.length + refinement.length).toBeLessThanOrEqual(POSE_HARD_MAX_SAMPLES);
    const overlap = refinement.filter((t) => initial.includes(t));
    expect(overlap).toEqual([]);
    expect(areTimestampsMonotonic([...initial, ...refinement].sort((a, b) => a - b))).toBe(true);
  });

  it("uniform sampling remains valid for non-first-step", () => {
    const ts = buildUniformSampleTimestampsMs(6.5, 14);
    expect(assertSamplePlanValid(6.5, ts)).toBe(true);
  });
});

describe("sidecar contract and handoff", () => {
  it("serializes non-empty frames with matching counts", () => {
    const frames = framesFromPose(8);
    const prepared = preparePoseSidecarPayload(frames);
    expect(prepared.ok).toBe(true);
    expect(prepared.frameCount).toBe(8);
    expect(prepared.serializedFrameCount).toBe(8);
    expect(prepared.byteSize).toBeGreaterThan(100);
    expect(prepared.byteSize).toBeLessThan(POSE_SIDECAR_MAX_BYTES);
    expect(prepared.digest).toBe(poseSidecarDigest(frames));
  });

  it("rejects empty frames when required", () => {
    const prepared = preparePoseSidecarPayload([]);
    expect(prepared.ok).toBe(false);
    expect(prepared.category).toBe("empty_frames");
  });

  it("rejects non-finite landmark values", () => {
    const frames = framesFromPose(5);
    frames[0]!.landmarks.nose = { x: Number.NaN, y: 0.1, visibility: 0.9 };
    const prepared = preparePoseSidecarPayload(frames);
    expect(prepared.ok).toBe(false);
    expect(prepared.category).toBe("invalid_structure");
  });

  it("client/serialized/server counts must match for handoff", () => {
    expect(
      poseHandoffCountsMatch({
        clientFrameCount: 12,
        serializedFrameCount: 12,
        serverReceivedFrameCount: 12,
      })
    ).toBe(true);
    expect(
      poseHandoffCountsMatch({
        clientFrameCount: 12,
        serializedFrameCount: 12,
        serverReceivedFrameCount: 0,
      })
    ).toBe(false);
  });

  it("non-empty sidecar reaches production adapter with same frame count", () => {
    const frames = framesFromPose(MIN_FRAMES_REQUIRED + 4);
    const prepared = preparePoseSidecarPayload(frames);
    expect(prepared.ok).toBe(true);
    const parsed = JSON.parse(prepared.payload!) as LandmarkFrame[];
    expect(parsed.length).toBe(frames.length);
    const result = productionHybridAdapter.analyze({
      repId: "handoff",
      movementId: "first-step-acceleration",
      cameraAngle: "front",
      rawPayload: { poseFrames: parsed },
    });
    if (!isInsufficientDataAdapter(result) && !result.confidenceRating.requiresReview) {
      expect(result.metricScores.length).toBeGreaterThan(0);
    }
    expect(result.adapterId).not.toBe("mock-analysis-engine");
  });
});

describe("truthfulness and status", () => {
  it("zero client frames produce no score", () => {
    const result = productionHybridAdapter.analyze({
      repId: "z",
      movementId: "first-step-acceleration",
      rawPayload: { poseFrames: [] },
    });
    expect(isInsufficientDataAdapter(result)).toBe(true);
    expect(result.metricScores).toEqual([]);
  });

  it("demo path remains disabled in production flags", () => {
    expect(FLAGS.demoMode).toBe(false);
    const result = orchestrateAnalysis(
      { repId: "p", movementId: "first-step-acceleration" },
      { isDemoMode: false }
    );
    expect(result.adapterId).not.toBe("mock-analysis-engine");
  });

  it("init/extraction/handoff timeouts are hard failures", () => {
    expect(isHardPoseExtractionFailure("initialization_timeout")).toBe(true);
    expect(isHardPoseExtractionFailure("extraction_timeout")).toBe(true);
    expect(isHardPoseExtractionFailure("handoff_failed")).toBe(true);
    expect(poseExtractionGuidance("handoff_failed")).toMatch(/delivered|Submit/i);
  });

  it("stale queued without video still finalizes", () => {
    expect(
      shouldFinalizeQueuedWithoutVideo({
        analysisStatus: "queued",
        videoPath: null,
        createdAt: new Date(Date.now() - 20 * 60_000).toISOString(),
      })
    ).toBe(true);
  });
});
