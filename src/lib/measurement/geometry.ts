/**
 * Geometry in display pixels.
 *
 * Landmarks arrive normalized to the image (x across, y down, both 0–1). On a portrait
 * 1080x1920 clip one unit of x is 1080 px and one unit of y is 1920 px, so angles taken
 * straight from normalized coordinates are distorted: a true 45° trunk lean reads as
 * about 61°. Every angle and distance here is computed after scaling to display pixels.
 */

export interface Pt {
  x: number;
  y: number;
}

export interface FrameSize {
  width: number;
  height: number;
}

export function toPixels(p: { x: number; y: number }, size: FrameSize): Pt {
  return { x: p.x * size.width, y: p.y * size.height };
}

export function distance(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Midpoint of two observed points. A derived point: callers must label it derived. */
export function midpoint(a: Pt, b: Pt): Pt {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Interior angle at b between b→a and b→c, 0–180°. Null when a segment has no length. */
export function angleAt(a: Pt, b: Pt, c: Pt): number | null {
  const ux = a.x - b.x;
  const uy = a.y - b.y;
  const vx = c.x - b.x;
  const vy = c.y - b.y;
  const mu = Math.hypot(ux, uy);
  const mv = Math.hypot(vx, vy);
  if (mu === 0 || mv === 0) return null;
  const cos = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (mu * mv)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Angle of the segment lower→upper from the upward vertical, in degrees, signed so that
 * leaning toward `direction` (+1 = image right, −1 = image left) is positive.
 */
export function inclinationFromVertical(lower: Pt, upper: Pt, direction: 1 | -1 = 1): number | null {
  const dx = (upper.x - lower.x) * direction;
  const dy = lower.y - upper.y; // image y grows downward
  if (dx === 0 && dy === 0) return null;
  return (Math.atan2(dx, dy) * 180) / Math.PI;
}
