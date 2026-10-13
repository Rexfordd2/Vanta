import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import { extractClientPoseFromVideoFile } from "@/lib/capture/extract-client-pose-frames";
import {
  MEDIAPIPE_WASM_BASE_DEFAULT,
  POSE_LITE_MODEL_PATH_DEFAULT,
} from "@/lib/capture/pose-landmarker-client";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";

export interface PoseProofPublicResult {
  ok: boolean;
  reason: string | null;
  frameCount: number;
  usableFrameCount: number;
  inferenceCallCount: number;
  initProbe: string | null;
  successfulSeekCount: number;
  successfulFrameDrawCount: number;
  durationMs: number;
  videoWidth: number;
  videoHeight: number;
  frames: LandmarkFrame[];
}

declare global {
  interface Window {
    runPoseProof: (file: File) => Promise<PoseProofPublicResult>;
  }
}

async function probeInit(): Promise<string | null> {
  try {
    const wasm = await fetch(`${MEDIAPIPE_WASM_BASE_DEFAULT}/vision_wasm_internal.wasm`, {
      method: "HEAD",
    });
    const model = await fetch(POSE_LITE_MODEL_PATH_DEFAULT, { method: "HEAD" });
    if (!wasm.ok || !model.ok) {
      return `assets wasm=${wasm.status} model=${model.status}`;
    }
    const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_BASE_DEFAULT);
    await PoseLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: POSE_LITE_MODEL_PATH_DEFAULT,
        delegate: "CPU",
      },
      runningMode: "IMAGE",
      numPoses: 1,
    });
    return null;
  } catch (error) {
    return error instanceof Error ? `${error.name}: ${error.message}` : "probe failed";
  }
}

window.runPoseProof = async (file: File) => {
  const result = await extractClientPoseFromVideoFile(file, {
    movementId: "first-step-acceleration",
    cameraAngle: "side",
  });
  const initProbe = result.ok ? null : await probeInit();
  return {
    initProbe,
    ok: result.ok,
    reason: result.reason ?? null,
    frameCount: result.frameCount,
    usableFrameCount: result.usableFrameCount,
    inferenceCallCount: result.inferenceCallCount,
    successfulSeekCount: result.successfulSeekCount,
    successfulFrameDrawCount: result.successfulFrameDrawCount,
    durationMs: result.durationMs,
    videoWidth: result.videoWidth,
    videoHeight: result.videoHeight,
    frames: result.frames,
  };
};
