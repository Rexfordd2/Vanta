/**
 * Shared browser MediaPipe PoseLandmarker singleton for live capture and post-upload extraction.
 */

import { captureDebug, captureDebugError } from "@/lib/capture/capture-debug";

/** Must match `@mediapipe/tasks-vision` semver in package.json when bumping mediapipe. */
export const TASKS_VISION_VERSION = "0.10.21";

const WASM_BASE_DEFAULT =
  `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`;

export const POSE_LITE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

let landmarkerSingleton: Promise<import("@mediapipe/tasks-vision").PoseLandmarker | null> | null =
  null;
let landmarkerInstance: import("@mediapipe/tasks-vision").PoseLandmarker | null = null;

function wasmBaseUrl(): string {
  const custom = process.env.NEXT_PUBLIC_MEDIAPIPE_WASM_BASE?.trim();
  return custom?.length ? custom.replace(/\/$/, "") : WASM_BASE_DEFAULT;
}

/** Lazy-init PoseLandmarker (GPU with CPU fallback). Returns null when WASM unavailable. */
export async function getPoseLandmarker(): Promise<
  import("@mediapipe/tasks-vision").PoseLandmarker | null
> {
  if (typeof window === "undefined") return null;
  if (!landmarkerSingleton) {
    captureDebug("pose_landmarker_loading");
    landmarkerSingleton = (async () => {
      try {
        const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
        const base = wasmBaseUrl();
        const fileset = await FilesetResolver.forVisionTasks(`${base}`);
        async function create(delegate: "CPU" | "GPU") {
          return PoseLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: POSE_LITE_MODEL_URL,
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
          landmarkerInstance = lm;
          captureDebug("pose_landmarker_loaded", { delegate: "GPU" });
          return lm;
        } catch {
          captureDebug("pose_landmarker_gpu_failed");
          const lm = await create("CPU");
          landmarkerInstance = lm;
          captureDebug("pose_landmarker_loaded", { delegate: "CPU" });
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
