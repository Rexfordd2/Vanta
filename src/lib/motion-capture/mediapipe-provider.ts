/**
 * MediaPipe Pose Landmarker provider (IMAGE mode, BlazePose 33).
 *
 * Reuses the app-wide warm IMAGE landmarker from pose-landmarker-client so a capture
 * never initializes a second model. `release()` disposes the shared model only when
 * the caller asks for it (`disposeSharedOnRelease`), because the grade flow keeps it
 * warm for retries — the same lifetime V1 uses.
 */

import {
  TASKS_VISION_VERSION,
  disposePoseLandmarker,
  getImageLandmarkerDelegate,
  getMediapipeAssetPaths,
  warmPoseLandmarkerForImage,
} from "@/lib/capture/pose-landmarker-client";
import type { PoseDetection, PoseProvider, ProviderInitResult } from "@/lib/motion-capture/provider";
import type { ProviderDescriptor } from "@/lib/motion-capture/types";

type Landmarker = import("@mediapipe/tasks-vision").PoseLandmarker;

export interface MediapipeProviderOptions {
  disposeSharedOnRelease?: boolean;
}

export function createMediapipePoseProvider(
  options: MediapipeProviderOptions = {}
): PoseProvider {
  let landmarker: Landmarker | null = null;
  let released = false;

  const descriptor = (): ProviderDescriptor => {
    const { modelPath } = getMediapipeAssetPaths();
    const model = modelPath.split("/").pop() ?? modelPath;
    return {
      id: "mediapipe-pose-landmarker",
      model: model.replace(/\.task$/, ""),
      modelVersion: "float16/1",
      runtimeVersion: `@mediapipe/tasks-vision@${TASKS_VISION_VERSION}`,
      runningMode: "IMAGE",
      delegate: getImageLandmarkerDelegate() ?? "unknown",
      license: "Apache-2.0",
      landmarkSchema: "blazepose_33",
    };
  };

  return {
    descriptor,
    async init(signal?: AbortSignal): Promise<ProviderInitResult> {
      if (typeof window === "undefined") return { ok: false, reason: "wasm_unavailable" };
      const warm = await warmPoseLandmarkerForImage(signal);
      if (!warm.ok || !warm.landmarker) {
        return {
          ok: false,
          reason: warm.category === "aborted" ? "aborted" : "mediapipe_init_failed",
        };
      }
      landmarker = warm.landmarker;
      released = false;
      return { ok: true };
    },
    detect(image, _timestampMs): PoseDetection {
      if (!landmarker || released) throw new Error("Pose provider not initialized.");
      const result = landmarker.detect(image as HTMLCanvasElement);
      const lms = result.landmarks ?? [];
      const world = result.worldLandmarks ?? [];
      return {
        poses: lms.map((points, i) => ({
          landmarks: points.map((p) => ({
            x: p.x,
            y: p.y,
            z: p.z,
            visibility: p.visibility,
          })),
          worldLandmarks: world[i]?.map((p) => ({
            x: p.x,
            y: p.y,
            z: p.z,
            visibility: p.visibility,
          })),
        })),
      };
    },
    release() {
      if (released) return;
      released = true;
      landmarker = null;
      if (options.disposeSharedOnRelease) disposePoseLandmarker();
    },
  };
}
