/**
 * Shared browser MediaPipe PoseLandmarker singleton for live capture and post-upload extraction.
 */

/** Must match `@mediapipe/tasks-vision` semver in package.json when bumping mediapipe. */
export const TASKS_VISION_VERSION = "0.10.21";

const WASM_BASE_DEFAULT =
  `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`;

export const POSE_LITE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

let landmarkerSingleton: Promise<import("@mediapipe/tasks-vision").PoseLandmarker | null> | null =
  null;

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
            numPoses: 1,
            minPoseDetectionConfidence: 0.25,
            minPosePresenceConfidence: 0.25,
            minTrackingConfidence: 0.25,
          });
        }
        try {
          return await create("GPU");
        } catch {
          console.warn("[pose] GPU PoseLandmarker init failed — falling back to CPU.");
          return await create("CPU");
        }
      } catch (error) {
        console.error("[pose] Failed to initialise MediaPipe PoseLandmarker:", error);
        return null;
      }
    })();
  }
  return landmarkerSingleton;
}

/** Reset singleton (tests only). */
export function resetPoseLandmarkerSingletonForTests() {
  landmarkerSingleton = null;
}
