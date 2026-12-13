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

/** Frontal-plane projection angle at the knee: 180° − hip–knee–ankle angle. */
export function kneeFppa(f: MotionFrame, size: FrameSize, side: Side): number | null {
  const a = jointAngle(f, size, KNEE, side);
  return a == null ? null : 180 - a;
}
