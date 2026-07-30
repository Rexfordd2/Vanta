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

/** Default upper bound clips processing time (~6 fps × 72 ≈12s sampled). */
const DEFAULT_MAX_SAMPLES = 72;

function waitSeeked(video: HTMLVideoElement, timeoutMs = 9000): Promise<void> {
  return new Promise((resolve, reject) => {
    const id = window.setTimeout(() => {
      video.removeEventListener("seeked", onSeeked);
      reject(new Error("Video seek timed out."));
    }, timeoutMs);
    const onSeeked = () => {
      window.clearTimeout(id);
      video.removeEventListener("seeked", onSeeked);
      resolve();
    };
    video.addEventListener("seeked", onSeeked);
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = window.setTimeout(() => {
      reject(new Error(label));
    }, ms);
    promise.then(
      (value) => {
        window.clearTimeout(id);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(id);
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

export interface ExtractPoseFramesOptions {
  /** Approximate sampled frames budget (spread across clip duration). */
  maxSamples?: number;
  /** Wall-clock budget for the whole extraction (ms). */
  timeoutMs?: number;
  cameraAngle?: string;
}

export interface ClientPoseExtractionResult {
  frames: LandmarkFrame[];
  ok: boolean;
  reason?: PoseQualityFailureReason;
  frameCount: number;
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
    durationMs = 0
  ): ClientPoseExtractionResult => ({
    frames: [],
    ok: false,
    reason,
    frameCount: 0,
    durationMs,
    sampleAttempts: 0,
    multiPersonHits: 0,
  });

  if (typeof window === "undefined") {
    return empty("wasm_unavailable");
  }

  const timeoutMs = options?.timeoutMs ?? POSE_EXTRACTION_TIMEOUT_MS;
  const started = performance.now();

  try {
    return await withTimeout(
      runExtraction(file, options),
      timeoutMs,
      "Pose extraction timed out."
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const reason: PoseQualityFailureReason = message.includes("timed out")
      ? "timeout"
      : "decode_failed";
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
  const maxSamples =
    typeof options?.maxSamples === "number" && Number.isFinite(options.maxSamples)
      ? Math.min(120, Math.max(12, Math.floor(options.maxSamples)))
      : DEFAULT_MAX_SAMPLES;

  const landmarker = await getPoseLandmarker();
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
      durationMs: 0,
      sampleAttempts: 0,
      multiPersonHits: 0,
    };
  }

  let objectUrl: string | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      video.addEventListener("loadedmetadata", () => resolve(), { once: true });
      video.addEventListener(
        "error",
        () => reject(new Error("Video metadata failed to load.")),
        { once: true }
      );
      void video.load();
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
      const timestampMs =
        effectiveDuration <= 0.05 ? 0 : Math.round((durationMsEff * i) / denom);

      video.currentTime = Math.min(
        Math.max(timestampMs / 1000, 0),
        Math.max(effectiveDuration - 1 / 30, 0)
      );

      await waitSeeked(video);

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
      durationMs,
      sampleAttempts: sampleCount,
      multiPersonHits,
    };
  } catch (error) {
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
      durationMs: 0,
      sampleAttempts: 0,
      multiPersonHits: 0,
    };
  } finally {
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
