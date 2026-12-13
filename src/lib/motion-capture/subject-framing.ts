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

import type { MotionLandmark } from "@/lib/motion-capture/types";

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
