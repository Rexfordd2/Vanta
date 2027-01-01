/**
 * Browser-only pose extraction for uploaded athlete videos via MediaPipe PoseLandmarker.
 *
 * Stages (separate budgets):
 * 1) warm init (WASM/model + blank warm-up) — not counted as pose evidence
 * 2) video readiness
 * 3) adaptive seek → canvas draw → IMAGE `detect` loop
 *
 * Fail-soft: never invents landmarks. Hard failures → terminal failed categories;
 * soft insufficient pose → needs_review without fabricated scores.
 */

import type { LandmarkFrame, LandmarkPoint } from "@/modules/analysis-adapters/types";
import type { MovementId } from "@/types/movements";

import { BLAZEPOSE_LANDMARK_KEYS } from "@/lib/capture/blazepose-landmarks";
import {
  buildFirstStepInitialTimestampsMs,
  buildFirstStepRefinementTimestampsMs,
  buildUniformSampleTimestampsMs,
  buildDenseSampleTimestampsMs,
  assertSamplePlanValid,
} from "@/lib/capture/pose-adaptive-sampling";
import {
  POSE_EXTRACTION_LOOP_TIMEOUT_MS,
  POSE_HARD_MAX_SAMPLES,
  POSE_INIT_TIMEOUT_MS,
  POSE_VIDEO_READY_TIMEOUT_MS,
  REP_ANALYSIS_MAX_SAMPLES,
} from "@/lib/capture/pose-stage-budgets";
import {
  createPoseStageTelemetry,
  type PoseStageTelemetrySnapshot,
} from "@/lib/capture/pose-stage-telemetry";
import {
  areTimestampsMonotonic,
  buildBoundedSampleTimestampsMs,
} from "@/lib/capture/pose-timestamps";
import { warmPoseLandmarkerForImage } from "@/lib/capture/pose-landmarker-client";
import {
  MAX_GRADE_CLIP_DURATION_SEC,
  assessClipDuration,
  assessPoseFrames,
  type PoseQualityFailureReason,
} from "@/lib/capture/pose-quality-gates";
import { emitAnalysisMetric } from "@/lib/analysis/analysis-metrics";
import { resolveVideoMimeType } from "@/lib/uploads/upload-validation";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";

export { areTimestampsMonotonic, buildBoundedSampleTimestampsMs };

function waitSeeked(
  video: HTMLVideoElement,
  signal?: AbortSignal,
  timeoutMs = 9000
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Pose extraction aborted.", "AbortError"));
      return;
    }
    const id = window.setTimeout(() => {
      cleanup();
      reject(new Error("Video seek timed out."));
    }, timeoutMs);
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException("Pose extraction aborted.", "AbortError"));
    };
    const cleanup = () => {
      window.clearTimeout(id);
      video.removeEventListener("seeked", onSeeked);
      signal?.removeEventListener("abort", onAbort);
    };
    video.addEventListener("seeked", onSeeked);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
  signal?: AbortSignal
): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Pose extraction aborted.", "AbortError"));
      return;
    }
    const id = window.setTimeout(() => {
      cleanup();
      reject(new Error(label));
    }, ms);
    const onAbort = () => {
      cleanup();
      reject(new DOMException("Pose extraction aborted.", "AbortError"));
    };
    const cleanup = () => {
      window.clearTimeout(id);
      signal?.removeEventListener("abort", onAbort);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (err) => {
        cleanup();
        reject(err);
      }
    );
  });
}

function blazeLandmarksRecord(
  points: readonly {
    readonly x: number;
    readonly y: number;
    readonly z?: number;
    readonly visibility?: number;
  }[]
): Record<string, LandmarkPoint> {
  const out: Record<string, LandmarkPoint> = {};
  for (let i = 0; i < points.length && i < BLAZEPOSE_LANDMARK_KEYS.length; i++) {
    const p = points[i];
    const name = BLAZEPOSE_LANDMARK_KEYS[i];
    out[name] = {
      x: p.x,
      y: p.y,
      ...(p.z != null ? { z: p.z } : {}),
      ...(p.visibility != null ? { visibility: p.visibility } : {}),
    };
  }
  return out;
}

function classifyAbortOrError(error: unknown): PoseQualityFailureReason {
  if (error instanceof DOMException && error.name === "AbortError") {
    return "aborted";
  }
  const message = error instanceof Error ? error.message : String(error);
  if (/abort/i.test(message)) return "aborted";
  if (message.includes("Pose initialization timed out")) return "initialization_timeout";
  if (message.includes("Pose extraction timed out") || message.includes("extraction loop timed out")) {
    return "extraction_timeout";
  }
  if (message.includes("timed out")) return "timeout";
  if (/metadata/i.test(message)) return "metadata_not_ready";
  if (/seek/i.test(message)) return "seek_failed";
  if (/dimension|canvas/i.test(message)) return "zero_dimensions";
  if (/draw/i.test(message)) return "frame_draw_failed";
  if (/mediapipe|wasm|asset/i.test(message)) return "mediapipe_init_failed";
  return "decode_failed";
}

export interface ExtractPoseFramesOptions {
  /** @deprecated Prefer adaptive sampling; still respected as hard cap. */
  maxSamples?: number;
  /** Override extraction-loop budget only (ms). Init uses its own budget. */
  timeoutMs?: number;
  cameraAngle?: string;
  movementId?: MovementId | string;
  signal?: AbortSignal;
  /** Optional external telemetry collector. */
  telemetry?: ReturnType<typeof createPoseStageTelemetry>;
  /**
   * Rep Analysis only: sample evenly at this rate (capped at
   * REP_ANALYSIS_MAX_SAMPLES) instead of the bounded grading plan. Leave unset
   * for grading; the production path is unchanged when it is absent.
   */
  denseSampleHz?: number;
}

export interface ClientPoseExtractionResult {
  frames: LandmarkFrame[];
  ok: boolean;
  reason?: PoseQualityFailureReason;
  frameCount: number;
  usableFrameCount: number;
  durationMs: number;
  sampleAttempts: number;
  multiPersonHits: number;
  videoWidth: number;
  videoHeight: number;
  successfulSeekCount: number;
  successfulFrameDrawCount: number;
  inferenceCallCount: number;
  landmarkFrameCount: number;
  initialSampleCount: number;
  refinementSampleCount: number;
  initializationMs: number;
  extractionMs: number;
  telemetry?: PoseStageTelemetrySnapshot;
}

function emptyResult(
  reason: PoseQualityFailureReason,
  durationMs = 0,
  extras?: Partial<ClientPoseExtractionResult>
): ClientPoseExtractionResult {
  return {
    frames: [],
    ok: false,
    reason,
    frameCount: 0,
    usableFrameCount: 0,
    durationMs,
    sampleAttempts: 0,
    multiPersonHits: 0,
    videoWidth: 0,
    videoHeight: 0,
    successfulSeekCount: 0,
    successfulFrameDrawCount: 0,
    inferenceCallCount: 0,
    landmarkFrameCount: 0,
    initialSampleCount: 0,
    refinementSampleCount: 0,
    initializationMs: 0,
    extractionMs: 0,
    ...extras,
  };
}

async function waitForVideoReady(
  video: HTMLVideoElement,
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) {
    throw new DOMException("Pose extraction aborted.", "AbortError");
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn();
    };
    const onAbort = () => {
      finish(() => reject(new DOMException("Pose extraction aborted.", "AbortError")));
    };
    const tryResolve = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= 1) {
        finish(() => resolve());
      }
    };
    const onError = () => {
      finish(() => reject(new Error("Video metadata failed to load.")));
    };
    const timer = window.setTimeout(() => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        finish(() => resolve());
      }
    }, 400);
    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener("loadedmetadata", tryResolve);
      video.removeEventListener("loadeddata", tryResolve);
      video.removeEventListener("canplay", tryResolve);
      video.removeEventListener("error", onError);
      signal?.removeEventListener("abort", onAbort);
    };
    video.addEventListener("loadedmetadata", tryResolve);
    video.addEventListener("loadeddata", tryResolve);
    video.addEventListener("canplay", tryResolve);
    video.addEventListener("error", onError, { once: true });
    signal?.addEventListener("abort", onAbort, { once: true });
    void video.load();
    tryResolve();
  });
}

type Landmarker = import("@mediapipe/tasks-vision").PoseLandmarker;

async function sampleTimestamps(
  landmarker: Landmarker,
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  timestamps: readonly number[],
  effectiveDuration: number,
  signal?: AbortSignal
): Promise<{
  frames: LandmarkFrame[];
  multiPersonHits: number;
  successfulSeekCount: number;
  successfulFrameDrawCount: number;
  inferenceCallCount: number;
  seekFailures: number;
  drawFailures: number;
}> {
  const frames: LandmarkFrame[] = [];
  let multiPersonHits = 0;
  let successfulSeekCount = 0;
  let successfulFrameDrawCount = 0;
  let inferenceCallCount = 0;
  let seekFailures = 0;
  let drawFailures = 0;

  for (const timestampMs of timestamps) {
    if (signal?.aborted) {
      throw new DOMException("Pose extraction aborted.", "AbortError");
    }
    const seekSec = Math.min(
      Math.max(timestampMs / 1000, 0),
      Math.max(effectiveDuration - 1 / 30, 0)
    );
    try {
      video.currentTime = seekSec;
      await waitSeeked(video, signal);
      successfulSeekCount += 1;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      seekFailures += 1;
      continue;
    }

    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 24);
    });

    if (video.readyState < 2) {
      await new Promise<void>((resolve) => {
        const id = window.setTimeout(() => resolve(), 400);
        const onReady = () => {
          window.clearTimeout(id);
          resolve();
        };
        video.addEventListener("loadeddata", onReady, { once: true });
        video.addEventListener("canplay", onReady, { once: true });
      });
    }

    try {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      successfulFrameDrawCount += 1;
    } catch {
      drawFailures += 1;
      continue;
    }

    try {
      inferenceCallCount += 1;
      const result = landmarker.detect(canvas);
      const poses = result.landmarks ?? [];
      if (poses.length >= 2) multiPersonHits += 1;
      const lm0 = poses[0];
      if (lm0 && lm0.length > 0) {
        frames.push({
          frameIndex: frames.length,
          timestampMs,
          landmarks: blazeLandmarksRecord(lm0),
        });
      }
    } catch {
      continue;
    }
  }

  void seekFailures;
  void drawFailures;
  return {
    frames,
    multiPersonHits,
    successfulSeekCount,
    successfulFrameDrawCount,
    inferenceCallCount,
    seekFailures,
    drawFailures,
  };
}

/**
 * Structured MediaPipe sampling with separate init / extraction budgets.
 */
export async function extractClientPoseFromVideoFile(
  file: File,
  options?: ExtractPoseFramesOptions
): Promise<ClientPoseExtractionResult> {
  const telemetry = options?.telemetry ?? createPoseStageTelemetry();
  telemetry.mark("file_selected", { ok: true });

  if (typeof window === "undefined") {
    return emptyResult("wasm_unavailable", 0, { telemetry: telemetry.snapshot() });
  }

  const mime = resolveVideoMimeType(file);
  if (!mime) {
    return emptyResult("unsupported_mime", 0, { telemetry: telemetry.snapshot() });
  }

  const signal = options?.signal;
  const loopTimeoutMs = options?.timeoutMs ?? POSE_EXTRACTION_LOOP_TIMEOUT_MS;
  const hardMax =
    typeof options?.maxSamples === "number" && Number.isFinite(options.maxSamples)
      ? Math.min(POSE_HARD_MAX_SAMPLES, Math.max(8, Math.floor(options.maxSamples)))
      : POSE_HARD_MAX_SAMPLES;

  let initializationMs = 0;
  let extractionMs = 0;
  const wallStarted = performance.now();

  // ── Stage A: warm init (own budget) ───────────────────────────────────────
  telemetry.mark("pose_init_started", { ok: true });
  const initStarted = performance.now();
  let landmarker: Landmarker | null = null;
  try {
    const warm = await withTimeout(
      warmPoseLandmarkerForImage(signal),
      POSE_INIT_TIMEOUT_MS,
      "Pose initialization timed out.",
      signal
    );
    initializationMs = Math.round(performance.now() - initStarted);
    if (!warm.ok || !warm.landmarker) {
      const reason: PoseQualityFailureReason =
        warm.category === "aborted"
          ? "aborted"
          : warm.category === "asset_load_failed"
            ? "asset_load_failed"
            : "mediapipe_init_failed";
      telemetry.mark("model_ready", { ok: false, category: reason });
      return emptyResult(reason, 0, {
        initializationMs,
        telemetry: telemetry.snapshot(),
      });
    }
    landmarker = warm.landmarker;
    telemetry.mark("wasm_ready", { ok: true });
    telemetry.mark("model_ready", { ok: true });
    telemetry.mark("warmup_completed", {
      ok: warm.warmupInferenceRan,
      count: warm.warmupInferenceRan ? 1 : 0,
    });
  } catch (error) {
    initializationMs = Math.round(performance.now() - initStarted);
    const reason = classifyAbortOrError(error);
    emitAnalysisMetric({
      name: "pose_extraction_failed",
      props: { reason, frameCount: 0, durationMs: initializationMs },
    });
    return emptyResult(
      reason === "timeout" ? "initialization_timeout" : reason,
      0,
      { initializationMs, telemetry: telemetry.snapshot() }
    );
  }

  // ── Stage B+C: video ready + sample loop (extraction budget) ──────────────
  let objectUrl: string | null = null;
  let video: HTMLVideoElement | null = null;
  try {
    const extractionStarted = performance.now();
    const run = async (): Promise<ClientPoseExtractionResult> => {
      objectUrl = URL.createObjectURL(file);
      video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      video.crossOrigin = "anonymous";
      video.src = objectUrl;
      telemetry.mark("video_object_created", { ok: true });

      try {
        await withTimeout(
          waitForVideoReady(video, signal),
          POSE_VIDEO_READY_TIMEOUT_MS,
          "Video metadata failed to load.",
          signal
        );
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") throw error;
        return emptyResult("metadata_not_ready", 0, {
          initializationMs,
          telemetry: telemetry.snapshot(),
        });
      }

      telemetry.mark("metadata_loaded", { ok: true });
      const videoWidth = video.videoWidth || 0;
      const videoHeight = video.videoHeight || 0;
      telemetry.mark("dimensions_ready", {
        ok: videoWidth > 0 && videoHeight > 0,
        count: videoWidth * videoHeight,
      });
      if (videoWidth <= 0 || videoHeight <= 0) {
        return emptyResult("zero_dimensions", 0, {
          initializationMs,
          videoWidth,
          videoHeight,
          telemetry: telemetry.snapshot(),
        });
      }

      const durationSecRaw = Number.isFinite(video.duration) ? video.duration : NaN;
      if (!Number.isFinite(durationSecRaw) || durationSecRaw <= 0) {
        return emptyResult("decode_failed", 0, {
          initializationMs,
          videoWidth,
          videoHeight,
          telemetry: telemetry.snapshot(),
        });
      }
      const durationSec = durationSecRaw;
      const durationMs = Math.round(durationSec * 1000);
      telemetry.mark("duration_ready", { ok: true, count: durationMs });

      const tooLong = assessClipDuration(durationSec);
      if (tooLong) {
        return emptyResult(tooLong, durationMs, {
          initializationMs,
          videoWidth,
          videoHeight,
          telemetry: telemetry.snapshot(),
        });
      }

      const effectiveDuration = Math.min(durationSec, MAX_GRADE_CLIP_DURATION_SEC);
      const movementId = options?.movementId;
      const isFirstStep = movementId === "first-step-acceleration" || movementId == null;

      const dense = typeof options?.denseSampleHz === "number" && options.denseSampleHz > 0;
      let initialTimestamps = dense
        ? buildDenseSampleTimestampsMs(effectiveDuration, options!.denseSampleHz!)
        : isFirstStep
          ? buildFirstStepInitialTimestampsMs(effectiveDuration)
          : buildUniformSampleTimestampsMs(effectiveDuration, 16);
      if (!dense && initialTimestamps.length > hardMax) {
        initialTimestamps = initialTimestamps.slice(0, hardMax);
      }
      if (
        !assertSamplePlanValid(
          effectiveDuration,
          initialTimestamps,
          dense ? REP_ANALYSIS_MAX_SAMPLES : POSE_HARD_MAX_SAMPLES
        )
      ) {
        initialTimestamps = buildBoundedSampleTimestampsMs(effectiveDuration, 12);
      }
      telemetry.mark("samples_generated", { ok: true, count: initialTimestamps.length });

      const canvas = document.createElement("canvas");
      canvas.width = videoWidth;
      canvas.height = videoHeight;
      // The landmarker reads every sample back. A GPU-backed canvas stalls
      // that read on software GL and can burn the whole extraction budget
      // before the first inference returns.
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx || canvas.width <= 0 || canvas.height <= 0) {
        return emptyResult("zero_dimensions", durationMs, {
          initializationMs,
          videoWidth,
          videoHeight,
          telemetry: telemetry.snapshot(),
        });
      }

      telemetry.mark("seeks_attempted", { ok: true, count: initialTimestamps.length });
      telemetry.mark("inference_started", { ok: true });

      const pass1 = await sampleTimestamps(
        landmarker!,
        video,
        canvas,
        ctx,
        initialTimestamps,
        effectiveDuration,
        signal
      );

      const frames = pass1.frames;
      let multiPersonHits = pass1.multiPersonHits;
      let successfulSeekCount = pass1.successfulSeekCount;
      let successfulFrameDrawCount = pass1.successfulFrameDrawCount;
      let inferenceCallCount = pass1.inferenceCallCount;
      let refinementSampleCount = 0;

      // Bounded refinement only when inference ran but evidence is thin.
      if (
        !dense &&
        isFirstStep &&
        frames.length > 0 &&
        frames.length < MIN_FRAMES_REQUIRED &&
        inferenceCallCount > 0 &&
        successfulSeekCount > 0
      ) {
        const refinement = buildFirstStepRefinementTimestampsMs(
          effectiveDuration,
          initialTimestamps
        ).filter((t) => !initialTimestamps.includes(t));
        if (refinement.length > 0) {
          refinementSampleCount = refinement.length;
          const pass2 = await sampleTimestamps(
            landmarker!,
            video,
            canvas,
            ctx,
            refinement,
            effectiveDuration,
            signal
          );
          successfulSeekCount += pass2.successfulSeekCount;
          successfulFrameDrawCount += pass2.successfulFrameDrawCount;
          inferenceCallCount += pass2.inferenceCallCount;
          multiPersonHits += pass2.multiPersonHits;
          for (const f of pass2.frames) {
            frames.push({
              ...f,
              frameIndex: frames.length,
            });
          }
        }
      }

      telemetry.mark("seeks_completed", { ok: true, count: successfulSeekCount });
      telemetry.mark("draws_completed", { ok: true, count: successfulFrameDrawCount });
      telemetry.mark("inference_completed", { ok: true, count: inferenceCallCount });
      telemetry.mark("landmark_frames", { ok: true, count: frames.length });

      const sampleAttempts = initialTimestamps.length + refinementSampleCount;
      const landmarkFrameCount = frames.length;
      const usableFrameCount = frames.length;
      telemetry.mark("usable_frames", { ok: true, count: usableFrameCount });

      if (successfulSeekCount === 0) {
        return emptyResult("seek_failed", durationMs, {
          initializationMs,
          videoWidth,
          videoHeight,
          sampleAttempts,
          successfulSeekCount,
          successfulFrameDrawCount,
          inferenceCallCount,
          landmarkFrameCount,
          initialSampleCount: initialTimestamps.length,
          refinementSampleCount,
          telemetry: telemetry.snapshot(),
        });
      }
      if (successfulFrameDrawCount === 0) {
        return emptyResult("frame_draw_failed", durationMs, {
          initializationMs,
          videoWidth,
          videoHeight,
          sampleAttempts,
          successfulSeekCount,
          successfulFrameDrawCount,
          inferenceCallCount,
          landmarkFrameCount,
          initialSampleCount: initialTimestamps.length,
          refinementSampleCount,
          multiPersonHits,
          telemetry: telemetry.snapshot(),
        });
      }

      const assessment = assessPoseFrames(frames, {
        sampleAttempts,
        multiPersonHits,
        cameraAngle: options?.cameraAngle,
      });

      if (!assessment.ok) {
        emitAnalysisMetric({
          name: "pose_extraction_failed",
          props: {
            reason: assessment.reason ?? "insufficient_frames",
            frameCount: frames.length,
            durationMs,
          },
        });
        return {
          frames: [],
          ok: false,
          reason: assessment.reason,
          frameCount: frames.length,
          usableFrameCount,
          durationMs,
          sampleAttempts,
          multiPersonHits,
          videoWidth,
          videoHeight,
          successfulSeekCount,
          successfulFrameDrawCount,
          inferenceCallCount,
          landmarkFrameCount,
          initialSampleCount: initialTimestamps.length,
          refinementSampleCount,
          initializationMs,
          extractionMs: Math.round(performance.now() - extractionStarted),
          telemetry: telemetry.snapshot(),
        };
      }

      emitAnalysisMetric({
        name: "pose_extraction_completed",
        props: {
          frameCount: frames.length,
          durationMs,
          sampleCount: sampleAttempts,
        },
      });

      return {
        frames,
        ok: true,
        frameCount: frames.length,
        usableFrameCount,
        durationMs,
        sampleAttempts,
        multiPersonHits,
        videoWidth,
        videoHeight,
        successfulSeekCount,
        successfulFrameDrawCount,
        inferenceCallCount,
        landmarkFrameCount,
        initialSampleCount: initialTimestamps.length,
        refinementSampleCount,
        initializationMs,
        extractionMs: Math.round(performance.now() - extractionStarted),
        telemetry: telemetry.snapshot(),
      };
    };

    try {
      return await withTimeout(
        run(),
        loopTimeoutMs,
        "Pose extraction loop timed out.",
        signal
      );
    } catch (error) {
      extractionMs = Math.round(performance.now() - extractionStarted);
      const reason = classifyAbortOrError(error);
      emitAnalysisMetric({
        name: "pose_extraction_failed",
        props: { reason, frameCount: 0, durationMs: extractionMs },
      });
      return emptyResult(
        reason === "timeout" || reason === "extraction_timeout"
          ? "extraction_timeout"
          : reason,
        0,
        {
          initializationMs,
          extractionMs,
          telemetry: telemetry.snapshot(),
        }
      );
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return emptyResult("aborted", 0, {
        initializationMs,
        extractionMs: Math.round(performance.now() - wallStarted) - initializationMs,
        telemetry: telemetry.snapshot(),
      });
    }
    console.error("[pose] extractClientPoseFromVideoFile:", error);
    return emptyResult("decode_failed", 0, {
      initializationMs,
      telemetry: telemetry.snapshot(),
    });
  } finally {
    // Nested assignment inside `run` is invisible to CFA; pass through a helper.
    releaseVideoElement(video);
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

function releaseVideoElement(video: HTMLVideoElement | null): void {
  if (!video) return;
  try {
    video.removeAttribute("src");
    video.load();
  } catch {
    /* ignore */
  }
}

/**
 * @deprecated Prefer `extractClientPoseFromVideoFile` for failure reasons.
 */
export async function extractClientPoseFramesFromVideoFile(
  file: File,
  options?: ExtractPoseFramesOptions
): Promise<LandmarkFrame[]> {
  const result = await extractClientPoseFromVideoFile(file, options);
  return result.ok ? result.frames : [];
}
