/** Test doubles for the V2 motion capture engine (no MediaPipe, no DOM video). */

import { BLAZEPOSE_LANDMARK_KEYS } from "@/lib/capture/blazepose-landmarks";
import type { AnalysisSurface, MotionCaptureDependencies } from "@/lib/motion-capture/capture-engine";
import type { FrameSource, SeekResult } from "@/lib/motion-capture/frame-source";
import type { DetectedPose, PoseProvider } from "@/lib/motion-capture/provider";
import type { MotionLandmark } from "@/lib/motion-capture/types";

const BASE_POSE: Record<string, [number, number]> = {
  nose: [0.5, 0.15],
  left_ear: [0.49, 0.15],
  right_ear: [0.51, 0.15],
  left_shoulder: [0.47, 0.3],
  right_shoulder: [0.53, 0.3],
  left_elbow: [0.46, 0.4],
  right_elbow: [0.54, 0.4],
  left_wrist: [0.46, 0.48],
  right_wrist: [0.54, 0.48],
  left_hip: [0.48, 0.52],
  right_hip: [0.52, 0.52],
  left_knee: [0.48, 0.67],
  right_knee: [0.52, 0.67],
  left_ankle: [0.48, 0.82],
  right_ankle: [0.52, 0.82],
  left_heel: [0.47, 0.84],
  right_heel: [0.53, 0.84],
  left_foot_index: [0.5, 0.85],
  right_foot_index: [0.55, 0.85],
};

/** Horizontal displacement over time: still, fast move between 1000–1600 ms, still. */
export function defaultMotion(tMs: number): number {
  if (tMs < 1000) return 0;
  if (tMs > 1600) return 0.3;
  return ((tMs - 1000) / 600) * 0.3;
}

export function syntheticPose(
  tMs: number,
  opts: { motion?: (t: number) => number; scale?: number; visibility?: number } = {}
): MotionLandmark[] {
  const dx = (opts.motion ?? defaultMotion)(tMs);
  const scale = opts.scale ?? 1;
  const vis = opts.visibility ?? 0.92;
  return BLAZEPOSE_LANDMARK_KEYS.map((name) => {
    const base = BASE_POSE[name] ?? [0.5, 0.15];
    return {
      x: 0.2 + (base[0] - 0.2) * scale + dx,
      y: 0.1 + (base[1] - 0.1) * scale,
      z: 0,
      visibility: vis,
    };
  });
}

export interface FakeSourceOptions {
  durationMs?: number;
  fps?: number;
  width?: number;
  height?: number;
  presentedTimes?: boolean;
  /** Map a snapped presented time to another (e.g. to simulate a stuttering/VFR clip). */
  remapPresented?: (ms: number) => number;
  failSeekAt?: (ms: number) => boolean;
  failDrawAt?: (ms: number) => boolean;
}

export interface FakeSourceHandle {
  source: FrameSource;
  seeks: number[];
  closed: () => number;
  currentMs: () => number;
}

export function createFakeSource(opts: FakeSourceOptions = {}): FakeSourceHandle {
  const fps = opts.fps ?? 30;
  const durationMs = opts.durationMs ?? 3000;
  let current = 0;
  let closeCount = 0;
  const seeks: number[] = [];
  const presented = opts.presentedTimes !== false;
  const source: FrameSource = {
    displayWidth: opts.width ?? 1080,
    displayHeight: opts.height ?? 1920,
    durationMs,
    get presentedTimesAvailable() {
      return presented;
    },
    async seek(ms: number, signal?: AbortSignal): Promise<SeekResult> {
      if (signal?.aborted) throw new DOMException("aborted", "AbortError");
      seeks.push(ms);
      if (opts.failSeekAt?.(ms)) throw new Error("Video seek timed out.");
      const frame = Math.min(Math.floor((ms / 1000) * fps), Math.floor((durationMs / 1000) * fps) - 1);
      let snapped = (frame * 1000) / fps;
      if (opts.remapPresented) snapped = opts.remapPresented(snapped);
      current = snapped;
      return presented
        ? { presentedMs: snapped, source: "presented_media_time" }
        : { presentedMs: ms, source: "seek_reported" };
    },
    draw() {
      if (opts.failDrawAt?.(current)) throw new Error("draw failed");
    },
    close() {
      closeCount += 1;
    },
  };
  return { source, seeks, closed: () => closeCount, currentMs: () => current };
}

export interface FakeProviderOptions {
  poseAt?: (tMs: number) => DetectedPose[];
  initResult?: Awaited<ReturnType<PoseProvider["init"]>>;
}

export interface FakeProviderHandle {
  provider: PoseProvider;
  inits: () => number;
  releases: () => number;
  detects: number[];
}

export function createFakeProvider(
  getCurrentMs: () => number,
  opts: FakeProviderOptions = {}
): FakeProviderHandle {
  let inits = 0;
  let releases = 0;
  const detects: number[] = [];
  const provider: PoseProvider = {
    descriptor: () => ({
      id: "fake",
      model: "fake-pose",
      modelVersion: "0",
      runtimeVersion: "test",
      runningMode: "IMAGE",
      delegate: "CPU",
      license: "test",
      landmarkSchema: "blazepose_33",
    }),
    async init() {
      inits += 1;
      return opts.initResult ?? { ok: true };
    },
    detect(_image, timestampMs) {
      detects.push(timestampMs);
      const t = getCurrentMs();
      const poses = opts.poseAt ? opts.poseAt(t) : [{ landmarks: syntheticPose(t) }];
      return { poses };
    },
    release() {
      releases += 1;
    },
  };
  return { provider, inits: () => inits, releases: () => releases, detects };
}

export function fakeSurface(): AnalysisSurface & { released: () => boolean } {
  let released = false;
  const canvas = { width: 1, height: 1 } as unknown as HTMLCanvasElement;
  return {
    canvas,
    ctx: {} as CanvasRenderingContext2D,
    release() {
      released = true;
    },
    released: () => released,
  };
}

export function buildDeps(
  sourceHandle: FakeSourceHandle,
  providerHandle: FakeProviderHandle,
  extra: Partial<MotionCaptureDependencies> = {}
): MotionCaptureDependencies & { surface: ReturnType<typeof fakeSurface>; opened: () => number } {
  const surface = fakeSurface();
  let opened = 0;
  return {
    provider: providerHandle.provider,
    openFrameSource: async () => {
      opened += 1;
      return sourceHandle.source;
    },
    createSurface: () => surface,
    readHeapBytes: () => null,
    ...extra,
    surface,
    opened: () => opened,
  };
}

export function videoFile(name = "clip.mp4", type = "video/mp4"): File {
  return new File([new Uint8Array(1024)], name, { type });
}
