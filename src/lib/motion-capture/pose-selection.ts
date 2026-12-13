/**
 * Choosing the athlete's pose when the provider returns more than one, and telling a
 * second person apart from a duplicate detection of the same athlete.
 *
 * Measured on a single-athlete sled-pull clip (pose_landmarker_lite, numPoses 2): the
 * model returned a second pose on 31 of 119 frames, and every one of them sat at least
 * 63% inside the first pose's box — a partial duplicate of the same athlete, not another
 * person. On 7 of those frames the provider listed the small duplicate first, so taking
 * poses[0] blindly recorded the wrong landmarks. See docs/VANTA_V2_PHASE1_CAPTURE_REPORT.md.
 */

import type { MotionLandmark } from "@/lib/motion-capture/types";

/** Landmarks below this visibility don't count toward a pose's extent. */
export const POSE_EXTENT_MIN_VISIBILITY = 0.3;

/**
 * A second pose whose box lies at least this much inside the other pose's box (measured
 * on the smaller of the two) is treated as the same athlete detected twice.
 */
export const SAME_SUBJECT_CONTAINMENT = 0.5;

export interface PoseBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function poseBox(landmarks: readonly MotionLandmark[]): PoseBox | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let n = 0;
  for (const l of landmarks) {
    if ((l.visibility ?? 1) < POSE_EXTENT_MIN_VISIBILITY) continue;
    if (!Number.isFinite(l.x) || !Number.isFinite(l.y)) continue;
    x0 = Math.min(x0, l.x);
    y0 = Math.min(y0, l.y);
    x1 = Math.max(x1, l.x);
    y1 = Math.max(y1, l.y);
    n += 1;
  }
  return n > 0 ? { x0, y0, x1, y1 } : null;
}

export function boxArea(b: PoseBox): number {
  return Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
}

/** Share of the smaller box that lies inside the larger one (0–1). */
export function containment(a: PoseBox, b: PoseBox): number {
  const inter = boxArea({
    x0: Math.max(a.x0, b.x0),
    y0: Math.max(a.y0, b.y0),
    x1: Math.min(a.x1, b.x1),
    y1: Math.min(a.y1, b.y1),
  });
  const smaller = Math.min(boxArea(a), boxArea(b));
  return smaller > 0 ? inter / smaller : 0;
}

export interface PoseSelection {
  /** Index of the pose taken as the athlete, or -1 when no pose has landmarks. */
  primaryIndex: number;
  /** Other poses that look like a separate person. */
  otherPeople: number;
  /** Other poses that look like the same athlete detected again. */
  duplicates: number;
}

/**
 * Take the pose with the largest visible extent as the athlete. Every other pose is
 * either a duplicate (mostly inside the athlete's box) or another person.
 */
export function selectPrimaryPose(
  poses: ReadonlyArray<{ landmarks: readonly MotionLandmark[] }>
): PoseSelection {
  const boxes = poses.map((p) => (p.landmarks.length ? poseBox(p.landmarks) : null));
  let primaryIndex = -1;
  let best = -1;
  boxes.forEach((b, i) => {
    if (poses[i].landmarks.length === 0) return;
    const a = b ? boxArea(b) : 0;
    if (a > best) {
      best = a;
      primaryIndex = i;
    }
  });
  if (primaryIndex < 0) return { primaryIndex, otherPeople: 0, duplicates: 0 };
  const primary = boxes[primaryIndex];
  let otherPeople = 0;
  let duplicates = 0;
  boxes.forEach((b, i) => {
    if (i === primaryIndex || poses[i].landmarks.length === 0) return;
    if (primary && b && containment(primary, b) >= SAME_SUBJECT_CONTAINMENT) duplicates += 1;
    else otherPeople += 1;
  });
  return { primaryIndex, otherPeople, duplicates };
}
