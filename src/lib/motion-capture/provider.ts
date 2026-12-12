/**
 * Pose provider abstraction. The capture engine depends only on this interface,
 * so a future model (MediaPipe full/heavy, a different vendor, a server batch
 * worker) can be substituted without touching sampling, storage or scoring.
 */

import type {
  MotionLandmark,
  MotionWorldLandmark,
  ProviderDescriptor,
} from "@/lib/motion-capture/types";

export interface DetectedPose {
  /** Ordered per the provider's landmark schema (BlazePose 33 for MediaPipe). */
  landmarks: MotionLandmark[];
  worldLandmarks?: MotionWorldLandmark[];
}

export interface PoseDetection {
  poses: DetectedPose[];
}

export type ProviderInitResult =
  | { ok: true }
  | { ok: false; reason: "wasm_unavailable" | "mediapipe_init_failed" | "aborted" };

export interface PoseProvider {
  /** Filled in fully after a successful init (delegate is known only then). */
  descriptor(): ProviderDescriptor;
  init(signal?: AbortSignal): Promise<ProviderInitResult>;
  /** Synchronous single-image inference on an already-drawn canvas. */
  detect(image: HTMLCanvasElement | OffscreenCanvas, timestampMs: number): PoseDetection;
  /** Release provider resources this session owns. Must be idempotent. */
  release(): void;
}
