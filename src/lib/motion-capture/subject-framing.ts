/**
 * Is the whole athlete inside the picture?
 *
 * MediaPipe returns all 33 landmarks even when part of the body is outside the image:
 * the missing parts are extrapolated past the edge, and the visible parts are often
 * misplaced. Measured on the sled-pull clip: while the athlete walked in or out of
 * shot the model still drew a full skeleton at confidence 0.4–0.6 with the limbs in the
 * wrong places. Those frames are kept in the session for review but are not passed on
 * as measurements.
 *
 * The check is about position in the picture, not visibility: a far-side limb hidden
 * behind the body in a side view still lies inside the image and does not fail it.
 */

import type { MotionFrame, MotionLandmark } from "@/lib/motion-capture/types";

/** The body's outline: if any of these lies outside the picture, part of the athlete is cut off. */
export const BODY_ENVELOPE_LANDMARKS = [
  "nose",
  "left_shoulder",
  "right_shoulder",
  "left_hip",
  "right_hip",
  "left_knee",
  "right_knee",
  "left_ankle",
  "right_ankle",
] as const;

/** How far past the edge (as a share of the image) a landmark may sit and still count as inside. */
export const FRAME_EDGE_TOLERANCE = 0;

export type SubjectFraming = "full" | "partial";

export interface FramingAssessment {
  framing: SubjectFraming;
  /** Envelope landmarks the provider placed outside the picture. */
  outside: string[];
  /** Envelope landmarks the provider did not return at all. */
  absent: string[];
}

export function assessSubjectFraming(
  landmarks: Readonly<Record<string, MotionLandmark>>,
  envelope: readonly string[] = BODY_ENVELOPE_LANDMARKS,
  tolerance = FRAME_EDGE_TOLERANCE
): FramingAssessment {
  const outside: string[] = [];
  const absent: string[] = [];
  const lo = -tolerance;
  const hi = 1 + tolerance;
  for (const name of envelope) {
    const p = landmarks[name];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      absent.push(name);
      continue;
    }
    if (p.x < lo || p.x > hi || p.y < lo || p.y > hi) outside.push(name);
  }
  return { framing: outside.length === 0 && absent.length === 0 ? "full" : "partial", outside, absent };
}

/**
 * A skeleton far smaller than the athlete's usual size in the clip has collapsed: on the
 * sled clip, with the athlete mostly outside the right edge, the model squeezed all
 * landmarks into a small blob that still sat inside the picture. Such frames pass the
 * edge check, so they are caught by size against the clip's other whole-body frames.
 */
export const COLLAPSED_POSE_SHARE = 0.5;
export const MIN_FRAMES_FOR_SIZE_CHECK = 5;

/** Diagonal of the body outline in picture-height units (x scaled by width ÷ height). */
export function poseExtent(landmarks: Readonly<Record<string, MotionLandmark>>, aspectRatio: number): number | null {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  let n = 0;
  for (const name of BODY_ENVELOPE_LANDMARKS) {
    const p = landmarks[name];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const x = p.x * aspectRatio;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
    n += 1;
  }
  return n >= 2 ? Math.hypot(maxX - minX, maxY - minY) : null;
}

/** Marks whole-body frames whose outline is under half the clip's median size as partial. Returns how many. */
export function markCollapsedPoses(frames: MotionFrame[], aspectRatio: number, share = COLLAPSED_POSE_SHARE): number {
  const full = frames.filter((f) => f.framing === "full");
  if (full.length < MIN_FRAMES_FOR_SIZE_CHECK) return 0;
  const sizes = full.map((f) => poseExtent(f.landmarks, aspectRatio)).filter((v): v is number => v != null).sort((a, b) => a - b);
  if (sizes.length < MIN_FRAMES_FOR_SIZE_CHECK) return 0;
  const mid = Math.floor(sizes.length / 2);
  const median = sizes.length % 2 ? sizes[mid]! : (sizes[mid - 1]! + sizes[mid]!) / 2;
  let marked = 0;
  for (const f of full) {
    const e = poseExtent(f.landmarks, aspectRatio);
    if (e != null && e < share * median) {
      f.framing = "partial";
      f.partialReason = "collapsed";
      f.cutOffLandmarks = [];
      marked += 1;
    }
  }
  return marked;
}
