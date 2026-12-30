/**
 * Pixel-space geometry for Rep Analysis.
 *
 * Pose landmarks are normalized to the frame (0 to 1 on each axis). Angles and
 * distances are worked out after scaling by the video's pixel size, so a
 * portrait clip does not stretch them. Every value is 2D: what the camera
 * sees, not a 3D joint angle.
 */

import type { LandmarkFrame, LandmarkPoint } from "@/modules/analysis-adapters/types";

/** A landmark below this visibility is treated as not seen. Tracking bookkeeping, not physiology. */
export const MIN_POINT_VISIBILITY = 0.5;

export interface VideoSize {
  width: number;
  height: number;
}

export interface PxPoint {
  x: number;
  y: number;
}

export function seenPoint(frame: LandmarkFrame, name: string): LandmarkPoint | null {
  const point = frame.landmarks[name];
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  if (point.visibility != null && point.visibility < MIN_POINT_VISIBILITY) return null;
  return point;
}

export function toPx(point: LandmarkPoint, size: VideoSize): PxPoint {
  return { x: point.x * size.width, y: point.y * size.height };
}

/** Mean of the named points, or null when any is not seen. */
export function centrePoint(frame: LandmarkFrame, names: readonly string[]): LandmarkPoint | null {
  let x = 0;
  let y = 0;
  for (const name of names) {
    const point = seenPoint(frame, name);
    if (!point) return null;
    x += point.x;
    y += point.y;
  }
  return { x: x / names.length, y: y / names.length };
}

/** Angle in degrees at b, between a and c, in pixel space. */
export function angleAt(a: PxPoint, b: PxPoint, c: PxPoint): number | null {
  const ba = { x: a.x - b.x, y: a.y - b.y };
  const bc = { x: c.x - b.x, y: c.y - b.y };
  const mag = Math.hypot(ba.x, ba.y) * Math.hypot(bc.x, bc.y);
  if (mag === 0) return null;
  const cos = Math.max(-1, Math.min(1, (ba.x * bc.x + ba.y * bc.y) / mag));
  return (Math.acos(cos) * 180) / Math.PI;
}

/** Unsigned angle in degrees between the segment bottom to top and straight up. */
export function leanFromUpright(top: PxPoint, bottom: PxPoint): number | null {
  const dx = top.x - bottom.x;
  const dy = bottom.y - top.y;
  if (dx === 0 && dy === 0) return null;
  return Math.abs((Math.atan2(dx, dy) * 180) / Math.PI);
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

/** The frame nearest to a time, by binary search over sorted frames. */
export function frameAt(frames: readonly LandmarkFrame[], timestampMs: number): LandmarkFrame | null {
  if (frames.length === 0) return null;
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid]!.timestampMs < timestampMs) lo = mid + 1;
    else hi = mid;
  }
  const after = frames[lo]!;
  const before = lo > 0 ? frames[lo - 1]! : after;
  return Math.abs(before.timestampMs - timestampMs) <= Math.abs(after.timestampMs - timestampMs) ? before : after;
}
