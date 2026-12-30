/**
 * Shared browser MediaPipe PoseLandmarker singletons.
 *
 * - VIDEO mode: live camera streams (temporal tracking).
 * - IMAGE mode: discrete file-frame sampling after seek + canvas draw.
 *
 * Production loads WASM + model from same-origin `/mediapipe/*` (synced by
 * scripts/sync-mediapipe-assets.mjs). Optional NEXT_PUBLIC_MEDIAPIPE_WASM_BASE /
 * NEXT_PUBLIC_MEDIAPIPE_MODEL_URL override for non-production experiments only.
 */

import { captureDebug, captureDebugError } from "@/lib/capture/capture-debug";

/** Must match `@mediapipe/tasks-vision` semver in package.json when bumping mediapipe. */
export const TASKS_VISION_VERSION = "0.10.21";

/** Same-origin WASM directory served from public/mediapipe/wasm. */
export const MEDIAPIPE_WASM_BASE_DEFAULT = "/mediapipe/wasm";

/** Same-origin Pose Landmarker lite model served from public/mediapipe/models. */
export const POSE_LITE_MODEL_PATH_DEFAULT =
  "/mediapipe/models/pose_landmarker_lite.task";

export type PoseLandmarkerRunningMode = "VIDEO" | "IMAGE";

type Landmarker = import("@mediapipe/tasks-vision").PoseLandmarker;

let videoSingleton: Promise<Landmarker | null> | null = null;
let imageSingleton: Promise<Landmarker | null> | null = null;
let videoInstance: Landmarker | null = null;
let imageInstance: Landmarker | null = null;
/** Bumped on dispose so in-flight inits for that mode close themselves. */
let videoInitGeneration = 0;
let imageInitGeneration = 0;

/** One import of the MediaPipe bundle, shared by every load (VIDEO and IMAGE). */
let visionModule: Promise<typeof import("@mediapipe/tasks-vision")> | null = null;
function loadVisionModule(): Promise<typeof import("@mediapipe/tasks-vision")> {
  if (!visionModule) {
    visionModule = import("@mediapipe/tasks-vision").catch((error: unknown) => {
      visionModule = null;
      throw error;
    });
  }
  return visionModule;
}

function wasmBaseUrl(): string {
  const custom = process.env.NEXT_PUBLIC_MEDIAPIPE_WASM_BASE?.trim();
  return custom?.length ? custom.replace(/\/$/, "") : MEDIAPIPE_WASM_BASE_DEFAULT;
}

function modelAssetPath(): string {
  const custom = process.env.NEXT_PUBLIC_MEDIAPIPE_MODEL_URL?.trim();
  return custom?.length ? custom : POSE_LITE_MODEL_PATH_DEFAULT;
}

/** Resolved asset paths (exported for tests / diagnostics). */
export function getMediapipeAssetPaths(): { wasmBase: string; modelPath: string } {
  return { wasmBase: wasmBaseUrl(), modelPath: modelAssetPath() };
}

/** True when both assets resolve to same-origin relative paths (production default). */
export function usesSameOriginMediapipeAssets(): boolean {
  const { wasmBase, modelPath } = getMediapipeAssetPaths();
  const isRelative = (u: string) => u.startsWith("/") && !u.startsWith("//");
  return isRelative(wasmBase) && isRelative(modelPath);
}

async function verifyMediapipeAssetsReachable(): Promise<boolean> {
  if (typeof fetch !== "function") return true;
  const { wasmBase, modelPath } = getMediapipeAssetPaths();
  try {
    const [wasmHead, modelHead] = await Promise.all([
      fetch(`${wasmBase}/vision_wasm_internal.wasm`, { method: "HEAD" }),
      fetch(modelPath, { method: "HEAD" }),
    ]);
    return wasmHead.ok && modelHead.ok;
  } catch {
    return false;
  }
}

function currentGeneration(runningMode: PoseLandmarkerRunningMode): number {
  return runningMode === "VIDEO" ? videoInitGeneration : imageInitGeneration;
}

async function createLandmarker(
  runningMode: PoseLandmarkerRunningMode,
  generation: number
): Promise<Landmarker | null> {
  try {
    const assetsOk = await verifyMediapipeAssetsReachable();
    if (!assetsOk) {
      captureDebugError("pose_landmarker_assets_unreachable", new Error(runningMode));
      return null;
    }

    const { FilesetResolver, PoseLandmarker } = await loadVisionModule();
    const base = wasmBaseUrl();
    const modelPath = modelAssetPath();
    const fileset = await FilesetResolver.forVisionTasks(base);
    if (generation !== currentGeneration(runningMode)) return null;

    async function create(delegate: "CPU" | "GPU") {
      return PoseLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: modelPath,
          delegate,
        },
        runningMode,
        // Allow a second pose so upload sampling can reject multi-person clips.
        numPoses: 2,
        minPoseDetectionConfidence: 0.25,
        minPosePresenceConfidence: 0.25,
        minTrackingConfidence: 0.25,
      });
    }

    try {
      const lm = await create("GPU");
      if (generation !== currentGeneration(runningMode)) {
        try {
          lm.close();
        } catch {
          /* ignore */
        }
        return null;
      }
      captureDebug("pose_landmarker_loaded", {
        delegate: "GPU",
        runningMode,
        wasmBase: base,
      });
      return lm;
    } catch {
      captureDebug("pose_landmarker_gpu_failed", { runningMode });
      const lm = await create("CPU");
      if (generation !== currentGeneration(runningMode)) {
        try {
          lm.close();
        } catch {
          /* ignore */
        }
        return null;
      }
      captureDebug("pose_landmarker_loaded", {
        delegate: "CPU",
        runningMode,
        wasmBase: base,
      });
      return lm;
    }
  } catch (error) {
    captureDebugError("pose_landmarker_failed", error);
    return null;
  }
}

let lastVideoTimestampMs = 0;

/**
 * Timestamp for detectForVideo. The VIDEO landmarker is shared by every live
 * screen (joint map overlay, live games), and MediaPipe rejects a timestamp
 * that is not higher than the last one it saw. One clock for all callers keeps
 * them strictly rising, so a second screen can't break the first one's loop.
 */
export function nextVideoTimestampMs(nowMs: number): number {
  const next = Math.max(lastVideoTimestampMs + 1, Math.round(nowMs));
  lastVideoTimestampMs = next;
  return next;
}

/**
 * Lazy-init PoseLandmarker for live VIDEO streams (GPU with CPU fallback).
 * Returns null when WASM / assets unavailable.
 */
export async function getPoseLandmarker(): Promise<Landmarker | null> {
  if (typeof window === "undefined") return null;
  if (!videoSingleton) {
    const generation = videoInitGeneration;
    captureDebug("pose_landmarker_loading", { runningMode: "VIDEO" });
    videoSingleton = (async () => {
      const lm = await createLandmarker("VIDEO", generation);
      // A dispose during init must not clobber a newer session's instance.
      if (generation === videoInitGeneration) {
        videoInstance = lm;
        // A failed load is not kept, so the next start tries again instead of
        // getting the same null until the screen is left (weak signal, slow phone).
        if (!lm) videoSingleton = null;
      }
      return lm;
    })();
  }
  return videoSingleton;
}

/**
 * Lazy-init PoseLandmarker for discrete IMAGE frames (file upload sampling).
 * Prefer this over VIDEO mode when seeking through an uploaded clip.
 */
export async function getPoseLandmarkerForImage(): Promise<Landmarker | null> {
  if (typeof window === "undefined") return null;
  if (!imageSingleton) {
    const generation = imageInitGeneration;
    captureDebug("pose_landmarker_loading", { runningMode: "IMAGE" });
    imageSingleton = (async () => {
      const lm = await createLandmarker("IMAGE", generation);
      if (generation === imageInitGeneration) {
        imageInstance = lm;
        if (!lm) imageSingleton = null;
      }
      return lm;
    })();
  }
  return imageSingleton;
}

export interface PoseWarmupResult {
  ok: boolean;
  landmarker: Landmarker | null;
  category?: "mediapipe_init_failed" | "asset_load_failed" | "aborted";
  warmupInferenceRan: boolean;
}

/**
 * Initialize IMAGE landmarker and run one blank-canvas warm-up inference.
 * Warm-up never counts as pose evidence and must not be persisted.
 */
export async function warmPoseLandmarkerForImage(
  signal?: AbortSignal
): Promise<PoseWarmupResult> {
  if (typeof window === "undefined") {
    return { ok: false, landmarker: null, category: "mediapipe_init_failed", warmupInferenceRan: false };
  }
  if (signal?.aborted) {
    return { ok: false, landmarker: null, category: "aborted", warmupInferenceRan: false };
  }
  const landmarker = await getPoseLandmarkerForImage();
  if (signal?.aborted) {
    return { ok: false, landmarker: null, category: "aborted", warmupInferenceRan: false };
  }
  if (!landmarker) {
    return {
      ok: false,
      landmarker: null,
      category: "mediapipe_init_failed",
      warmupInferenceRan: false,
    };
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, 64, 64);
      // Harmless warm-up — result intentionally discarded.
      landmarker.detect(canvas);
    }
    captureDebug("pose_landmarker_warmup_ok", { runningMode: "IMAGE" });
    return { ok: true, landmarker, warmupInferenceRan: true };
  } catch (error) {
    captureDebugError("pose_landmarker_warmup_failed", error);
    // Landmarker is still usable even if blank detect threw.
    return { ok: true, landmarker, warmupInferenceRan: false };
  }
}

function closeLandmarker(instance: Landmarker | null) {
  if (!instance) return;
  try {
    instance.close();
  } catch (error) {
    captureDebugError("pose_landmarker_dispose_failed", error);
  }
}

/**
 * Release only the live VIDEO landmarker (live camera overlay unmount).
 * Leaves the IMAGE landmarker used by upload sampling untouched.
 */
export function disposeVideoPoseLandmarker(): void {
  videoInitGeneration += 1;
  closeLandmarker(videoInstance);
  videoInstance = null;
  videoSingleton = null;
  captureDebug("pose_landmarker_disposed", { runningMode: "VIDEO" });
}

/** Release only the IMAGE landmarker (upload sampling). */
export function disposeImagePoseLandmarker(): void {
  imageInitGeneration += 1;
  closeLandmarker(imageInstance);
  imageInstance = null;
  imageSingleton = null;
  captureDebug("pose_landmarker_disposed", { runningMode: "IMAGE" });
}

/** Release MediaPipe resources for the current session (safe no-op when none loaded). */
export function disposePoseLandmarker(): void {
  disposeVideoPoseLandmarker();
  disposeImagePoseLandmarker();
}

/** Reset singleton (tests only). */
export function resetPoseLandmarkerSingletonForTests() {
  disposePoseLandmarker();
}
