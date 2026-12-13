/**
 * Reading body points from a captured frame, in display pixels.
 *
 * A point is used only when the provider marked it visible (≥ MIN_VISIBILITY). In a side
 * view the far-side limbs are usually hidden, so chains (shoulder→hip→knee→ankle) are
 * read from whichever side is better seen in that frame, and the side used is reported.
 */

import type { MotionFrame } from "@/lib/motion-capture/types";
import { distance, midpoint, toPixels, type FrameSize, type Pt } from "./geometry";
import { median } from "./series";

export const MIN_VISIBILITY = 0.5;

export type Side = "left" | "right";

export function point(frame: MotionFrame, name: string, size: FrameSize, minVis = MIN_VISIBILITY): Pt | null {
  const p = frame.landmarks[name];
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  if ((p.visibility ?? 0) < minVis) return null;
  return toPixels(p, size);
}

function vis(frame: MotionFrame, name: string): number {
  return frame.landmarks[name]?.visibility ?? 0;
}

/** The side whose named joints are better seen in this frame. */
export function betterSide(frame: MotionFrame, joints: readonly string[]): Side {
  const score = (side: Side) => joints.reduce((a, j) => a + vis(frame, `${side}_${j}`), 0);
  return score("left") >= score("right") ? "left" : "right";
}

export interface Chain {
  side: Side;
  shoulder: Pt;
  hip: Pt;
  knee: Pt;
  ankle: Pt;
}

/** Shoulder, hip, knee and ankle on one side, all visible; or null. */
export function legChain(frame: MotionFrame, size: FrameSize, side?: Side): Chain | null {
  const s = side ?? betterSide(frame, ["shoulder", "hip", "knee", "ankle"]);
  const shoulder = point(frame, `${s}_shoulder`, size);
  const hip = point(frame, `${s}_hip`, size);
  const knee = point(frame, `${s}_knee`, size);
  const ankle = point(frame, `${s}_ankle`, size);
  if (!shoulder || !hip || !knee || !ankle) return null;
  return { side: s, shoulder, hip, knee, ankle };
}

/**
 * Body length in pixels for one frame: shoulder→hip + hip→knee + knee→ankle on the
 * better-seen side. Summing segments keeps it steady when the athlete bends.
 */
export function bodyLengthInFrame(frame: MotionFrame, size: FrameSize): number | null {
  const c = legChain(frame, size);
  if (!c) return null;
  return distance(c.shoulder, c.hip) + distance(c.hip, c.knee) + distance(c.knee, c.ankle);
}

/** Median body length over the frames; the clip's unit for uncalibrated distances. */
export function bodyLengthPx(frames: readonly MotionFrame[], size: FrameSize): number | null {
  const v = frames.map((f) => bodyLengthInFrame(f, size)).filter((x): x is number => x != null && x > 0);
  if (v.length < 3) return null;
  return median(v);
}

/** Hip centre: midpoint of both hips when both are visible, else the visible one. Derived. */
export function hipCentre(frame: MotionFrame, size: FrameSize): Pt | null {
  const l = point(frame, "left_hip", size);
  const r = point(frame, "right_hip", size);
  if (l && r) return midpoint(l, r);
  return l ?? r;
}

export function shoulderCentre(frame: MotionFrame, size: FrameSize): Pt | null {
  const l = point(frame, "left_shoulder", size);
  const r = point(frame, "right_shoulder", size);
  if (l && r) return midpoint(l, r);
  return l ?? r;
}

/** Lowest visible point of a foot (ankle, heel or toe): largest image y. */
export function footLowPoint(frame: MotionFrame, side: Side, size: FrameSize): Pt | null {
  const pts = ["ankle", "heel", "foot_index"]
    .map((n) => point(frame, `${side}_${n}`, size))
    .filter((p): p is Pt => p != null);
  if (!pts.length) return null;
  return pts.reduce((a, b) => (b.y > a.y ? b : a));
}
