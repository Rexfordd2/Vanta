/**
 * Shared browser MediaPipe PoseLandmarker singleton for live capture and post-upload extraction.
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

let landmarkerSingleton: Promise<import("@mediapipe/tasks-vision").PoseLandmarker | null> | null =
  null;
let landmarkerInstance: import("@mediapipe/tasks-vision").PoseLandmarker | null = null;
let landmarkerInitGeneration = 0;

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

/** Lazy-init PoseLandmarker (GPU with CPU fallback). Returns null when WASM unavailable. */
export async function getPoseLandmarker(): Promise<
  import("@mediapipe/tasks-vision").PoseLandmarker | null
> {
  if (typeof window === "undefined") return null;
  if (!landmarkerSingleton) {
    const generation = ++landmarkerInitGeneration;
    captureDebug("pose_landmarker_loading");
    landmarkerSingleton = (async () => {
      try {
        const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
        const base = wasmBaseUrl();
        const modelPath = modelAssetPath();
        const fileset = await FilesetResolver.forVisionTasks(base);
        // Discard if dispose raced ahead of init completion.
        if (generation !== landmarkerInitGeneration) return null;

        async function create(delegate: "CPU" | "GPU") {
          return PoseLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: modelPath,
              delegate,
            },
            runningMode: "VIDEO",
            // Allow a second pose so upload sampling can reject multi-person clips.
            numPoses: 2,
            minPoseDetectionConfidence: 0.25,
            minPosePresenceConfidence: 0.25,
            minTrackingConfidence: 0.25,
          });
        }
        try {
          const lm = await create("GPU");
          if (generation !== landmarkerInitGeneration) {
            try {
              lm.close();
            } catch {
              /* ignore */
            }
            return null;
          }
          landmarkerInstance = lm;
          captureDebug("pose_landmarker_loaded", { delegate: "GPU", wasmBase: base });
          return lm;
        } catch {
          captureDebug("pose_landmarker_gpu_failed");
          const lm = await create("CPU");
          if (generation !== landmarkerInitGeneration) {
            try {
              lm.close();
            } catch {
              /* ignore */
            }
            return null;
          }
          landmarkerInstance = lm;
          captureDebug("pose_landmarker_loaded", { delegate: "CPU", wasmBase: base });
          return lm;
        }
      } catch (error) {
        captureDebugError("pose_landmarker_failed", error);
        landmarkerInstance = null;
        return null;
      }
    })();
  }
  return landmarkerSingleton;
}

/** Release MediaPipe resources for the current session (safe no-op when none loaded). */
export function disposePoseLandmarker(): void {
  landmarkerInitGeneration += 1;
  if (landmarkerInstance) {
    try {
      landmarkerInstance.close();
    } catch (error) {
      captureDebugError("pose_landmarker_dispose_failed", error);
    }
    landmarkerInstance = null;
  }
  landmarkerSingleton = null;
  captureDebug("pose_landmarker_disposed");
}

/** Reset singleton (tests only). */
export function resetPoseLandmarkerSingletonForTests() {
  disposePoseLandmarker();
}
