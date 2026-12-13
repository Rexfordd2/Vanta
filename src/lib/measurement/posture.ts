/** Posture readings on one frame, in display pixels. */

import type { MotionFrame } from "@/lib/motion-capture/types";
import { betterSide, hipCentre, point, shoulderCentre, type Side } from "./body";
import { angleAt, inclinationFromVertical, type FrameSize } from "./geometry";

/** Hip-centre → shoulder-centre angle from vertical, positive toward `direction`. */
export function trunkInclination(f: MotionFrame, size: FrameSize, direction: 1 | -1 = 1): number | null {
  const h = hipCentre(f, size);
  const s = shoulderCentre(f, size);
  return h && s ? inclinationFromVertical(h, s, direction) : null;
}

/** Ankle → knee angle from vertical on the better-seen leg, positive toward `direction`. */
export function shinAngle(f: MotionFrame, size: FrameSize, direction: 1 | -1 = 1): number | null {
  const side = betterSide(f, ["knee", "ankle"]);
  const a = point(f, `${side}_ankle`, size);
  const k = point(f, `${side}_knee`, size);
  return a && k ? inclinationFromVertical(a, k, direction) : null;
}

/** Interior angle at the joint's vertex on the given or better-seen side. */
export function jointAngle(f: MotionFrame, size: FrameSize, joint: readonly [string, string, string], side?: Side): number | null {
  const s = side ?? betterSide(f, joint);
  const a = point(f, `${s}_${joint[0]}`, size);
  const b = point(f, `${s}_${joint[1]}`, size);
  const c = point(f, `${s}_${joint[2]}`, size);
  return a && b && c ? angleAt(a, b, c) : null;
}

export const KNEE: readonly [string, string, string] = ["hip", "knee", "ankle"];
export const HIP: readonly [string, string, string] = ["shoulder", "hip", "knee"];
export const ELBOW: readonly [string, string, string] = ["shoulder", "elbow", "wrist"];

/**
 * Signed frontal-plane projection angle: positive when the knee sits medial to the
 * hip–ankle line (closer to the body's midline than the line is at knee height).
 */
export function kneeMedialAngle(f: MotionFrame, size: FrameSize, side: Side): number | null {
  const hip = point(f, `${side}_hip`, size);
  const knee = point(f, `${side}_knee`, size);
  const ankle = point(f, `${side}_ankle`, size);
  const mid = hipCentre(f, size);
  if (!hip || !knee || !ankle || !mid || ankle.y === hip.y) return null;
  const a = angleAt(hip, knee, ankle);
  if (a == null) return null;
  const lineX = hip.x + ((ankle.x - hip.x) * (knee.y - hip.y)) / (ankle.y - hip.y);
  const medial = Math.abs(knee.x - mid.x) < Math.abs(lineX - mid.x);
  return medial ? 180 - a : -(180 - a);
}

/** Thigh (hip→knee) angle from horizontal: positive = hip above knee. Null if either is hidden. */
export function thighAboveHorizontal(f: MotionFrame, size: FrameSize, side: Side): number | null {
  const hip = point(f, `${side}_hip`, size);
  const knee = point(f, `${side}_knee`, size);
  if (!hip || !knee) return null;
  const dx = Math.abs(knee.x - hip.x);
  const dy = knee.y - hip.y; // positive when the hip is above the knee (image y grows down)
  if (dx === 0 && dy === 0) return null;
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

export const BODY_LINE: readonly [string, string, string] = ["shoulder", "hip", "ankle"];

/** Frontal-plane projection angle at the knee: 180° − hip–knee–ankle angle. */
export function kneeFppa(f: MotionFrame, size: FrameSize, side: Side): number | null {
  const a = jointAngle(f, size, KNEE, side);
  return a == null ? null : 180 - a;
}
