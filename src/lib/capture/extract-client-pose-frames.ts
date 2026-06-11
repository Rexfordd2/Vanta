/**
 * Browser-only pose extraction for uploaded athlete videos via MediaPipe PoseLandmarker.
 * Samples frames uniformly through the clip and maps BlazePose landmarks to Vanta keys.
 */

import type { LandmarkFrame, LandmarkPoint } from "@/modules/analysis-adapters/types";

import { BLAZEPOSE_LANDMARK_KEYS } from "@/lib/capture/blazepose-landmarks";
import { getPoseLandmarker } from "@/lib/capture/pose-landmarker-client";

/** Default upper bound clips processing time (~6 fps × 72 ≈12s sampled). */
const DEFAULT_MAX_SAMPLES = 72;
/** Skip pose when videos are absurdly long (seconds). */
const MAX_DURATION_SEC = 120;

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

const getLandmarker = getPoseLandmarker;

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
}

/**
 * Returns MediaPipe-aligned `LandmarkFrame[]` sampled through the clip.
 * Fail-soft: logs and returns empty array when WASM unavailable or decoding fails.
 */
export async function extractClientPoseFramesFromVideoFile(
  file: File,
  options?: ExtractPoseFramesOptions
): Promise<LandmarkFrame[]> {
  if (typeof window === "undefined") return [];

  const maxSamples =
    typeof options?.maxSamples === "number" && Number.isFinite(options.maxSamples)
      ? Math.min(120, Math.max(12, Math.floor(options.maxSamples)))
      : DEFAULT_MAX_SAMPLES;

  const landmarker = await getLandmarker();
  if (!landmarker) return [];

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
    const durationSec = Math.min(durationSecRaw > 0 ? durationSecRaw : 8, MAX_DURATION_SEC);

    const sampleCount = Math.max(
      5,
      Math.min(maxSamples, Math.ceil(durationSec * 6))
    );

    const frames: LandmarkFrame[] = [];
    const durationMs = durationSec * 1000;
    const denom = Math.max(sampleCount - 1, 1);

    for (let i = 0; i < sampleCount; i++) {
      const timestampMs =
        durationSec <= 0.05 ? 0 : Math.round((durationMs * i) / denom);

      video.currentTime = Math.min(Math.max(timestampMs / 1000, 0), Math.max(durationSec - 1 / 30, 0));

      await waitSeeked(video);

      try {
        const result = landmarker.detectForVideo(video, timestampMs);
        const lm0 = result.landmarks?.[0];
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

    return frames.length >= 5 ? frames : [];
  } catch (error) {
    console.error("[pose] extractClientPoseFramesFromVideoFile:", error);
    return [];
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}
