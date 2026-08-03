/**
 * Browser-only pose extraction for uploaded athlete videos via MediaPipe PoseLandmarker.
 *
 * Samples frames uniformly through the clip: wait for valid metadata → seek →
 * draw to canvas → IMAGE-mode `detect`. Never invents landmarks.
 *
 * Fail-soft: empty / failed extraction routes to truthful terminal states
 * (failed decode vs needs_review for insufficient pose) — never synthetic grades.
 */

import type { LandmarkFrame, LandmarkPoint } from "@/modules/analysis-adapters/types";

import { BLAZEPOSE_LANDMARK_KEYS } from "@/lib/capture/blazepose-landmarks";
import { getPoseLandmarkerForImage } from "@/lib/capture/pose-landmarker-client";
import {
  MAX_GRADE_CLIP_DURATION_SEC,
  POSE_EXTRACTION_TIMEOUT_MS,
  assessClipDuration,
  assessPoseFrames,
  type PoseQualityFailureReason,
} from "@/lib/capture/pose-quality-gates";
import { emitAnalysisMetric } from "@/lib/analysis/analysis-metrics";
import { resolveVideoMimeType } from "@/lib/uploads/upload-validation";

/** Default upper bound clips processing time (~6 fps × 72 ≈12s sampled). */
const DEFAULT_MAX_SAMPLES = 72;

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
  if (message.includes("timed out") || message.includes("Pose extraction timed out")) {
    return "timeout";
  }
  if (/metadata/i.test(message)) return "metadata_not_ready";
  if (/seek/i.test(message)) return "seek_failed";
  if (/dimension|canvas/i.test(message)) return "zero_dimensions";
  if (/draw/i.test(message)) return "frame_draw_failed";
  if (/mediapipe|wasm|asset/i.test(message)) return "mediapipe_init_failed";
  return "decode_failed";
}

/** Build bounded sample timestamps inside [0, durationMs], avoiding the final undecodable edge. */
export function buildBoundedSampleTimestampsMs(
  durationSec: number,
  sampleCount: number
): number[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0 || sampleCount <= 0) {
    return [];
  }
  const endPadSec = Math.min(1 / 30, durationSec * 0.02);
  const usableSec = Math.max(durationSec - endPadSec, 0);
  const durationMsEff = usableSec * 1000;
  const denom = Math.max(sampleCount - 1, 1);
  const out: number[] = [];
  let last = -1;
  for (let i = 0; i < sampleCount; i++) {
    let ts =
      usableSec <= 0.05 ? 0 : Math.round((durationMsEff * i) / denom);
    if (ts <= last) ts = last + 1;
    last = ts;
    out.push(ts);
  }
  return out;
}

export function areTimestampsMonotonic(timestampsMs: readonly number[]): boolean {
  for (let i = 1; i < timestampsMs.length; i++) {
    if (!(timestampsMs[i]! > timestampsMs[i - 1]!)) return false;
  }
  return true;
}

export interface ExtractPoseFramesOptions {
  /** Approximate sampled frames budget (spread across clip duration). */
  maxSamples?: number;
  /** Wall-clock budget for the whole extraction (ms). */
  timeoutMs?: number;
  cameraAngle?: string;
  /** Cancel seek loop / landmarker work when the user navigates away. */
  signal?: AbortSignal;
}

export interface ClientPoseExtractionResult {
  frames: LandmarkFrame[];
  ok: boolean;
  reason?: PoseQualityFailureReason;
  frameCount: number;
  /** Frames that contained at least one pose landmark set. */
  usableFrameCount: number;
  durationMs: number;
  sampleAttempts: number;
  multiPersonHits: number;
  /** Decoded pixel width after metadata ready (0 when unknown). */
  videoWidth: number;
  /** Decoded pixel height after metadata ready (0 when unknown). */
  videoHeight: number;
  successfulSeekCount: number;
  successfulFrameDrawCount: number;
  inferenceCallCount: number;
  landmarkFrameCount: number;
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
    ...extras,
  };
}

/**
 * Structured MediaPipe sampling. Prefer this over the legacy array-only helper
 * so callers can route failures honestly (no synthetic grades).
 */
export async function extractClientPoseFromVideoFile(
  file: File,
  options?: ExtractPoseFramesOptions
): Promise<ClientPoseExtractionResult> {
  if (typeof window === "undefined") {
    return emptyResult("wasm_unavailable");
  }

  const mime = resolveVideoMimeType(file);
  if (!mime) {
    return emptyResult("unsupported_mime");
  }

  const timeoutMs = options?.timeoutMs ?? POSE_EXTRACTION_TIMEOUT_MS;
  const started = performance.now();
  const signal = options?.signal;

  try {
    return await withTimeout(
      runExtraction(file, options),
      timeoutMs,
      "Pose extraction timed out.",
      signal
    );
  } catch (error) {
    const reason = classifyAbortOrError(error);
    const durationMs = Math.round(performance.now() - started);
    emitAnalysisMetric({
      name: "pose_extraction_failed",
      props: { reason, frameCount: 0, durationMs },
    });
    return emptyResult(reason, durationMs);
  }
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
    const onMeta = () => {
      tryResolve();
    };
    const timer = window.setTimeout(() => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        finish(() => resolve());
      }
    }, 400);
    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener("loadedmetadata", onMeta);
      video.removeEventListener("loadeddata", tryResolve);
      video.removeEventListener("canplay", tryResolve);
      video.removeEventListener("error", onError);
      signal?.removeEventListener("abort", onAbort);
    };
    video.addEventListener("loadedmetadata", onMeta);
    video.addEventListener("loadeddata", tryResolve);
    video.addEventListener("canplay", tryResolve);
    video.addEventListener("error", onError, { once: true });
    signal?.addEventListener("abort", onAbort, { once: true });
    void video.load();
    tryResolve();
  });
}

async function runExtraction(
  file: File,
  options?: ExtractPoseFramesOptions
): Promise<ClientPoseExtractionResult> {
  const signal = options?.signal;
  const maxSamples =
    typeof options?.maxSamples === "number" && Number.isFinite(options.maxSamples)
      ? Math.min(120, Math.max(12, Math.floor(options.maxSamples)))
      : DEFAULT_MAX_SAMPLES;

  const landmarker = await getPoseLandmarkerForImage();
  if (signal?.aborted) {
    throw new DOMException("Pose extraction aborted.", "AbortError");
  }
  if (!landmarker) {
    emitAnalysisMetric({
      name: "pose_extraction_failed",
      props: { reason: "mediapipe_init_failed", frameCount: 0, durationMs: 0 },
    });
    return emptyResult("mediapipe_init_failed");
  }

  let objectUrl: string | null = null;
  let video: HTMLVideoElement | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.crossOrigin = "anonymous";
    video.src = objectUrl;

    try {
      await waitForVideoReady(video, signal);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      return emptyResult("metadata_not_ready");
    }

    const videoWidth = video.videoWidth || 0;
    const videoHeight = video.videoHeight || 0;
    if (videoWidth <= 0 || videoHeight <= 0) {
      emitAnalysisMetric({
        name: "pose_extraction_failed",
        props: { reason: "zero_dimensions", frameCount: 0, durationMs: 0 },
      });
      return emptyResult("zero_dimensions", 0, { videoWidth, videoHeight });
    }

    const durationSecRaw = Number.isFinite(video.duration) ? video.duration : NaN;
    if (!Number.isFinite(durationSecRaw) || durationSecRaw <= 0) {
      emitAnalysisMetric({
        name: "pose_extraction_failed",
        props: { reason: "decode_failed", frameCount: 0, durationMs: 0 },
      });
      return emptyResult("decode_failed", 0, { videoWidth, videoHeight });
    }

    const durationSec = durationSecRaw;
    const durationMs = Math.round(durationSec * 1000);

    const tooLong = assessClipDuration(durationSec);
    if (tooLong) {
      emitAnalysisMetric({
        name: "pose_extraction_failed",
        props: { reason: tooLong, frameCount: 0, durationMs },
      });
      return emptyResult(tooLong, durationMs, { videoWidth, videoHeight });
    }

    const effectiveDuration = Math.min(durationSec, MAX_GRADE_CLIP_DURATION_SEC);
    const sampleCount = Math.max(
      5,
      Math.min(maxSamples, Math.ceil(effectiveDuration * 6))
    );
    const timestamps = buildBoundedSampleTimestampsMs(effectiveDuration, sampleCount);
    if (timestamps.length === 0 || !areTimestampsMonotonic(timestamps)) {
      return emptyResult("decode_failed", durationMs, { videoWidth, videoHeight });
    }

    const canvas = document.createElement("canvas");
    canvas.width = videoWidth;
    canvas.height = videoHeight;
    const ctx = canvas.getContext("2d", { willReadFrequently: false });
    if (!ctx || canvas.width <= 0 || canvas.height <= 0) {
      return emptyResult("zero_dimensions", durationMs, { videoWidth, videoHeight });
    }

    const frames: LandmarkFrame[] = [];
    let multiPersonHits = 0;
    let successfulSeekCount = 0;
    let successfulFrameDrawCount = 0;
    let inferenceCallCount = 0;
    let seekFailures = 0;
    let drawFailures = 0;

    for (let i = 0; i < timestamps.length; i++) {
      if (signal?.aborted) {
        throw new DOMException("Pose extraction aborted.", "AbortError");
      }

      const timestampMs = timestamps[i]!;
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

      // Ensure a decoded frame is present after seek (readyState HAVE_CURRENT_DATA+).
      if (video.readyState < 2) {
        await new Promise<void>((resolve) => {
          const onReady = () => {
            cleanup();
            resolve();
          };
          const id = window.setTimeout(() => {
            cleanup();
            resolve();
          }, 500);
          const cleanup = () => {
            window.clearTimeout(id);
            video?.removeEventListener("loadeddata", onReady);
            video?.removeEventListener("canplay", onReady);
          };
          video?.addEventListener("loadeddata", onReady, { once: true });
          video?.addEventListener("canplay", onReady, { once: true });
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
        if (poses.length >= 2) {
          multiPersonHits += 1;
        }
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

    const landmarkFrameCount = frames.length;
    const usableFrameCount = frames.length;

    if (successfulSeekCount === 0) {
      emitAnalysisMetric({
        name: "pose_extraction_failed",
        props: { reason: "seek_failed", frameCount: 0, durationMs },
      });
      return emptyResult("seek_failed", durationMs, {
        videoWidth,
        videoHeight,
        sampleAttempts: sampleCount,
        successfulSeekCount,
        successfulFrameDrawCount,
        inferenceCallCount,
        landmarkFrameCount,
      });
    }

    if (successfulFrameDrawCount === 0) {
      emitAnalysisMetric({
        name: "pose_extraction_failed",
        props: { reason: "frame_draw_failed", frameCount: 0, durationMs },
      });
      return emptyResult("frame_draw_failed", durationMs, {
        videoWidth,
        videoHeight,
        sampleAttempts: sampleCount,
        successfulSeekCount,
        successfulFrameDrawCount,
        inferenceCallCount,
        landmarkFrameCount,
        multiPersonHits,
      });
    }

    // Decoded frames existed but every inference returned empty → soft no_person path.
    const assessment = assessPoseFrames(frames, {
      sampleAttempts: sampleCount,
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
        sampleAttempts: sampleCount,
        multiPersonHits,
        videoWidth,
        videoHeight,
        successfulSeekCount,
        successfulFrameDrawCount,
        inferenceCallCount,
        landmarkFrameCount,
      };
    }

    emitAnalysisMetric({
      name: "pose_extraction_completed",
      props: {
        frameCount: frames.length,
        durationMs,
        sampleCount,
      },
    });

    void seekFailures;
    void drawFailures;

    return {
      frames,
      ok: true,
      frameCount: frames.length,
      usableFrameCount,
      durationMs,
      sampleAttempts: sampleCount,
      multiPersonHits,
      videoWidth,
      videoHeight,
      successfulSeekCount,
      successfulFrameDrawCount,
      inferenceCallCount,
      landmarkFrameCount,
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    console.error("[pose] extractClientPoseFromVideoFile:", error);
    emitAnalysisMetric({
      name: "pose_extraction_failed",
      props: { reason: "decode_failed", frameCount: 0, durationMs: 0 },
    });
    return emptyResult("decode_failed");
  } finally {
    if (video) {
      try {
        video.removeAttribute("src");
        video.load();
      } catch {
        /* ignore */
      }
      video = null;
    }
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Returns MediaPipe-aligned `LandmarkFrame[]` sampled through the clip.
 * Fail-soft: logs and returns empty array when WASM unavailable or decoding fails.
 * @deprecated Prefer `extractClientPoseFromVideoFile` for failure reasons.
 */
export async function extractClientPoseFramesFromVideoFile(
  file: File,
  options?: ExtractPoseFramesOptions
): Promise<LandmarkFrame[]> {
  const result = await extractClientPoseFromVideoFile(file, options);
  return result.ok ? result.frames : [];
}
