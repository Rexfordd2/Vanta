/**
 * A deterministic stick figure for measurement tests, built in display pixels and
 * converted to normalized landmarks. Side view, facing image-right unless told otherwise.
 */

import type { CameraView, MotionCaptureSession, MotionFrame } from "@/lib/motion-capture/types";
import { MOTION_CAPTURE_SCHEMA_VERSION } from "@/lib/motion-capture/types";

export interface Px {
  x: number;
  y: number;
}

export interface BodyPose {
  ankle: Px;
  /** Shin lean forward from vertical (deg). */
  shin: number;
  /** Thigh lean back from vertical (deg). */
  thigh: number;
  /** Trunk lean forward from vertical (deg). */
  trunk: number;
  /** Extra lift of the whole foot above the ankle's ground position (px, up = positive). */
  footLift?: number;
  /** Override the second foot (defaults to the same as the first). */
  otherAnkle?: Px;
  otherFootLift?: number;
  /** Wrist offsets from shoulder in x, per side (default hanging). */
  wristDx?: { left: number; right: number };
}

export const SEG = { shank: 250, thigh: 250, trunk: 300 };
export const BL = SEG.shank + SEG.thigh + SEG.trunk;

const rad = (d: number) => (d * Math.PI) / 180;

export function chain(ankle: Px, shin: number, thigh: number, trunk: number) {
  const knee = { x: ankle.x + SEG.shank * Math.sin(rad(shin)), y: ankle.y - SEG.shank * Math.cos(rad(shin)) };
  const hip = { x: knee.x - SEG.thigh * Math.sin(rad(thigh)), y: knee.y - SEG.thigh * Math.cos(rad(thigh)) };
  const shoulder = { x: hip.x + SEG.trunk * Math.sin(rad(trunk)), y: hip.y - SEG.trunk * Math.cos(rad(trunk)) };
  return { knee, hip, shoulder };
}

/** Landmarks in pixels for a pose. Both sides share positions unless `otherAnkle` is set. */
export function landmarksPx(p: BodyPose): Record<string, Px & { visibility: number }> {
  const out: Record<string, Px & { visibility: number }> = {};
  const lift = p.footLift ?? 0;
  const a1 = { x: p.ankle.x, y: p.ankle.y - lift };
  const { knee, hip, shoulder } = chain(a1, p.shin, p.thigh, p.trunk);
  const a2 = p.otherAnkle ? { x: p.otherAnkle.x, y: p.otherAnkle.y - (p.otherFootLift ?? 0) } : a1;
  // Keep a single hip/shoulder: the second leg is drawn from the same hip.
  const knee2 = p.otherAnkle ? { x: (hip.x + a2.x) / 2 + 20, y: (hip.y + a2.y) / 2 } : knee;
  const sides: Array<["left" | "right", number, Px, Px]> = [
    ["left", 0.95, a1, knee],
    ["right", 0.7, a2, knee2],
  ];
  for (const [side, vis, ankle, k] of sides) {
    out[`${side}_ankle`] = { ...ankle, visibility: vis };
    out[`${side}_heel`] = { x: ankle.x - 30, y: ankle.y + 20, visibility: vis };
    out[`${side}_foot_index`] = { x: ankle.x + 60, y: ankle.y + 20, visibility: vis };
    out[`${side}_knee`] = { ...k, visibility: vis };
    out[`${side}_hip`] = { ...hip, visibility: vis };
    out[`${side}_shoulder`] = { ...shoulder, visibility: vis };
    const dx = p.wristDx?.[side] ?? 0;
    out[`${side}_elbow`] = { x: shoulder.x + dx / 2, y: shoulder.y + 140, visibility: vis };
    out[`${side}_wrist`] = { x: shoulder.x + dx, y: shoulder.y + 280, visibility: vis };
  }
  out.nose = { x: shoulder.x + 30, y: shoulder.y - 120, visibility: 0.99 };
  return out;
}

export interface SessionOpts {
  width?: number;
  height?: number;
  view?: CameraView;
  /** Override per-frame landmarks after building (e.g. hide a joint). */
  mutate?: (t: number, lm: Record<string, Px & { visibility: number }>) => void;
  partial?: (t: number) => boolean;
}

export function times(startMs: number, endMs: number, hz: number, jitterMs = 0): number[] {
  const out: number[] = [];
  const step = 1000 / hz;
  let i = 0;
  for (let t = startMs; t <= endMs + 1e-9; t = startMs + ++i * step) {
    // Deterministic jitter.
    const j = jitterMs ? jitterMs * Math.sin(i * 12.9898) : 0;
    out.push(Math.round((t + j) * 1000) / 1000);
  }
  return out;
}

export function buildSession(ts: number[], poseAt: (t: number) => BodyPose, opts: SessionOpts = {}): MotionCaptureSession {
  const width = opts.width ?? 1080;
  const height = opts.height ?? 1920;
  const frames: MotionFrame[] = ts.map((t, i) => {
    const px = landmarksPx(poseAt(t));
    opts.mutate?.(t, px);
    const landmarks: MotionFrame["landmarks"] = {};
    for (const [k, v] of Object.entries(px)) landmarks[k] = { x: v.x / width, y: v.y / height, visibility: v.visibility };
    const partial = opts.partial?.(t) ?? false;
    return {
      frameIndex: i,
      requestedTimestampMs: t,
      timestampMs: t,
      timestampSource: "presented_media_time",
      pass: "dense",
      poseCount: 1,
      otherPeopleCount: 0,
      framing: partial ? "partial" : "full",
      ...(partial ? { cutOffLandmarks: ["left_ankle"] } : {}),
      landmarks,
      trackingConfidence: 0.9,
      inferenceMs: 10,
    };
  });
  const durationMs = ts[ts.length - 1]! - ts[0]!;
  return {
    schemaVersion: MOTION_CAPTURE_SCHEMA_VERSION,
    createdAt: "2026-12-13T00:00:00.000Z",
    captureTargetId: "test",
    declaredView: opts.view ?? "sagittal",
    coordinateSystems: { landmarks: "image_normalized", worldLandmarks: null },
    provider: { id: "synthetic", model: "stick", modelVersion: "1", runtimeVersion: "1", runningMode: "VIDEO", delegate: "CPU", license: "test", landmarkSchema: "blazepose_33" },
    video: {
      mimeType: "video/mp4",
      byteSize: 1,
      durationMs,
      displayWidth: width,
      displayHeight: height,
      orientation: width > height ? "landscape" : width < height ? "portrait" : "square",
      analysisWidth: width,
      analysisHeight: height,
      sourceFrameRateHz: 60,
      frameRateSource: "measured_presented_frames",
      sourceFrameCountEstimate: ts.length,
    },
    sampling: { captureTargetId: "test", motionClass: "dynamic", coarseRateHz: 6, denseRateHz: 60, denseWindows: [], maxProcessedFrames: 999, deviceTier: "high", budgetTruncated: false },
    frames,
    missingFrames: [],
    regionCoverage: [],
    equipment: [],
  };
}

/** Piecewise-linear interpolation of a keyframed value. */
export function keyed(keys: Array<[number, number]>): (t: number) => number {
  return (t) => {
    if (t <= keys[0]![0]) return keys[0]![1];
    for (let i = 1; i < keys.length; i++) {
      const [t1, v1] = keys[i]!;
      const [t0, v0] = keys[i - 1]!;
      if (t <= t1) return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
    }
    return keys[keys.length - 1]![1];
  };
}
