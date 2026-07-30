/**
 * Browser-only pose extraction for uploaded athlete videos via MediaPipe PoseLandmarker.
 * Samples frames uniformly through the clip and maps BlazePose landmarks to Vanta keys.
 *
 * Fail-soft: never invents landmarks. Empty / failed extraction routes to coach review.
 */

import type { LandmarkFrame, LandmarkPoint } from "@/modules/analysis-adapters/types";

import { BLAZEPOSE_LANDMARK_KEYS } from "@/lib/capture/blazepose-landmarks";
import { getPoseLandmarker } from "@/lib/capture/pose-landmarker-client";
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
  if (message.includes("timed out")) return "timeout";
  return "decode_failed";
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
  /** Frames that contained at least one pose landmark set (same as frameCount when ok). */
  usableFrameCount: number;
  durationMs: number;
  sampleAttempts: number;
  multiPersonHits: number;
}

/**
 * Structured MediaPipe sampling. Prefer this over the legacy array-only helper
 * so callers can route failures honestly (no synthetic grades).
 */
export async function extractClientPoseFromVideoFile(
  file: File,
  options?: ExtractPoseFramesOptions
): Promise<ClientPoseExtractionResult> {
  const empty = (
    reason: PoseQualityFailureReason,
    durationMs = 0,
    extras?: Partial<ClientPoseExtractionResult>
  ): ClientPoseExtractionResult => ({
    frames: [],
    ok: false,
    reason,
    frameCount: 0,
    usableFrameCount: 0,
    durationMs,
    sampleAttempts: 0,
    multiPersonHits: 0,
    ...extras,
  });

  if (typeof window === "undefined") {
    return empty("wasm_unavailable");
  }

  const mime = resolveVideoMimeType(file);
  if (!mime) {
    return empty("unsupported_mime");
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
    return empty(reason, durationMs);
  }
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

  const landmarker = await getPoseLandmarker();
  if (signal?.aborted) {
    throw new DOMException("Pose extraction aborted.", "AbortError");
  }
  if (!landmarker) {
    emitAnalysisMetric({
      name: "pose_extraction_failed",
      props: { reason: "wasm_unavailable", frameCount: 0, durationMs: 0 },
    });
    return {
      frames: [],
      ok: false,
      reason: "wasm_unavailable",
      frameCount: 0,
      usableFrameCount: 0,
      durationMs: 0,
      sampleAttempts: 0,
      multiPersonHits: 0,
    };
  }

  let objectUrl: string | null = null;
  let video: HTMLVideoElement | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException("Pose extraction aborted.", "AbortError"));
        return;
      }
      const onAbort = () => {
        cleanupMeta();
        reject(new DOMException("Pose extraction aborted.", "AbortError"));
      };
      const onMeta = () => {
        cleanupMeta();
        resolve();
      };
      const onError = () => {
        cleanupMeta();
        reject(new Error("Video metadata failed to load."));
      };
      const cleanupMeta = () => {
        video?.removeEventListener("loadedmetadata", onMeta);
        video?.removeEventListener("error", onError);
        signal?.removeEventListener("abort", onAbort);
      };
      video!.addEventListener("loadedmetadata", onMeta, { once: true });
      video!.addEventListener("error", onError, { once: true });
      signal?.addEventListener("abort", onAbort, { once: true });
      void video!.load();
    });

    const durationSecRaw = Number.isFinite(video.duration) ? video.duration : 0;
    const durationSec = durationSecRaw > 0 ? durationSecRaw : 0;
    const durationMs = Math.round(durationSec * 1000);

    const tooLong = assessClipDuration(durationSec);
    if (tooLong) {
      emitAnalysisMetric({
        name: "pose_extraction_failed",
        props: { reason: tooLong, frameCount: 0, durationMs },
      });
      return {
        frames: [],
        ok: false,
        reason: tooLong,
        frameCount: 0,
        usableFrameCount: 0,
        durationMs,
        sampleAttempts: 0,
        multiPersonHits: 0,
      };
    }

    const effectiveDuration =
      durationSec > 0 ? Math.min(durationSec, MAX_GRADE_CLIP_DURATION_SEC) : 8;

    const sampleCount = Math.max(
      5,
      Math.min(maxSamples, Math.ceil(effectiveDuration * 6))
    );

    const frames: LandmarkFrame[] = [];
    let multiPersonHits = 0;
    const durationMsEff = effectiveDuration * 1000;
    const denom = Math.max(sampleCount - 1, 1);

    for (let i = 0; i < sampleCount; i++) {
      if (signal?.aborted) {
        throw new DOMException("Pose extraction aborted.", "AbortError");
      }

      const timestampMs =
        effectiveDuration <= 0.05 ? 0 : Math.round((durationMsEff * i) / denom);

      video.currentTime = Math.min(
        Math.max(timestampMs / 1000, 0),
        Math.max(effectiveDuration - 1 / 30, 0)
      );

      await waitSeeked(video, signal);

      try {
        const result = landmarker.detectForVideo(video, timestampMs);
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

    const usableFrameCount = frames.length;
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

    return {
      frames,
      ok: true,
      frameCount: frames.length,
      usableFrameCount,
      durationMs,
      sampleAttempts: sampleCount,
      multiPersonHits,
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
    return {
      frames: [],
      ok: false,
      reason: "decode_failed",
      frameCount: 0,
      usableFrameCount: 0,
      durationMs: 0,
      sampleAttempts: 0,
      multiPersonHits: 0,
    };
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
