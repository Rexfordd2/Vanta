/**
 * Synthetic pose clips for Movement Lab tests. A stick figure in a 1000 x 1000
 * frame at 12 frames a second. These check the grader's logic only; they say
 * nothing about real-world accuracy.
 */
import type { LandmarkFrame, LandmarkPoint } from "@/modules/analysis-adapters/types";

export const SIZE = { width: 1000, height: 1000 };
const HZ = 12;

export interface BodyState {
  /** Forward travel of each knee (squat depth), share of frame. */
  leftKnee?: number;
  rightKnee?: number;
  /** Whole body raised, share of frame. */
  rise?: number;
  /** Small drift, share of frame. */
  jitter?: number;
}

export function body(state: BodyState = {}): Record<string, LandmarkPoint> {
  const up = state.rise ?? 0;
  const j = state.jitter ?? 0;
  const p = (x: number, y: number): LandmarkPoint => ({ x: x + j, y: y - up, visibility: 0.95 });
  return {
    nose: p(0.5, 0.2),
    left_shoulder: p(0.45, 0.3),
    right_shoulder: p(0.55, 0.3),
    left_elbow: p(0.43, 0.42),
    right_elbow: p(0.57, 0.42),
    left_wrist: p(0.42, 0.52),
    right_wrist: p(0.58, 0.52),
    left_hip: p(0.46, 0.55),
    right_hip: p(0.54, 0.55),
    left_knee: p(0.46 + (state.leftKnee ?? 0), 0.75),
    right_knee: p(0.54 + (state.rightKnee ?? 0), 0.75),
    left_ankle: p(0.46, 0.95),
    right_ankle: p(0.54, 0.95),
  };
}

export function makeClip(seconds: number, at: (tSec: number) => BodyState | null): LandmarkFrame[] {
  const frames: LandmarkFrame[] = [];
  const n = Math.round(seconds * HZ);
  for (let i = 0; i < n; i++) {
    const t = i / HZ;
    const state = at(t);
    frames.push({ frameIndex: i, timestampMs: Math.round(t * 1000), landmarks: state ? body(state) : {} });
  }
  return frames;
}

/** Both knees bend together, `period` seconds a rep. */
export function squats(seconds: number, period: number, depth = 0.15): LandmarkFrame[] {
  return makeClip(seconds, (t) => {
    const d = depth * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / period));
    return { leftKnee: d, rightKnee: d };
  });
}

/** Knees take turns, like high knees or lunges. */
export function alternating(seconds: number, period: number, depth = 0.15): LandmarkFrame[] {
  return makeClip(seconds, (t) => {
    const phase = (2 * Math.PI * t) / period;
    return { leftKnee: depth * (0.5 - 0.5 * Math.cos(phase)), rightKnee: depth * (0.5 + 0.5 * Math.cos(phase)) };
  });
}

/** Standing still with a tiny drift. */
export function hold(seconds: number): LandmarkFrame[] {
  return makeClip(seconds, (t) => ({ jitter: 0.001 * Math.sin(t) }));
}

/** Stand, one jump at 2 s lasting 0.5 s, then stand. */
export function jump(seconds: number, height = 0.15): LandmarkFrame[] {
  return makeClip(seconds, (t) => {
    if (t < 2 || t > 2.5) return {};
    return { rise: height * Math.sin(((t - 2) / 0.5) * Math.PI) };
  });
}
