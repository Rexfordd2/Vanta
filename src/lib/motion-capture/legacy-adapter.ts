/**
 * V2 session → legacy `LandmarkFrame[]` for the existing pose sidecar and scoring path.
 *
 * Keeps the V1 contract: strictly increasing timestamps, re-indexed frames, only
 * observed landmarks, and a serialized size under the sidecar cap. When the dense
 * capture is larger than the cap allows, frames are thinned evenly in time — never
 * synthesized.
 */

import { POSE_SIDECAR_MAX_BYTES } from "@/lib/capture/pose-stage-budgets";
import type { LandmarkFrame, LandmarkPoint } from "@/modules/analysis-adapters/types";
import type { MotionCaptureSession } from "@/lib/motion-capture/types";

/** Leave headroom under the hard sidecar cap for JSON variance. */
export const LEGACY_SIDECAR_TARGET_BYTES = Math.floor(POSE_SIDECAR_MAX_BYTES * 0.8);

function toLegacyPoint(p: { x: number; y: number; z?: number; visibility?: number }): LandmarkPoint {
  return {
    x: p.x,
    y: p.y,
    ...(p.z != null ? { z: p.z } : {}),
    ...(p.visibility != null ? { visibility: p.visibility } : {}),
  };
}

export function toLegacyLandmarkFrames(
  session: Pick<MotionCaptureSession, "frames">,
  opts: { maxBytes?: number } = {}
): LandmarkFrame[] {
  const maxBytes = opts.maxBytes ?? LEGACY_SIDECAR_TARGET_BYTES;
  const ordered = [...session.frames].sort((a, b) => a.timestampMs - b.timestampMs);
  const strict: LandmarkFrame[] = [];
  let lastTs = -Infinity;
  for (const f of ordered) {
    // Frames with part of the body outside the picture carry misplaced limbs: not passed on.
    if (f.framing === "partial") continue;
    // Integer ms like V1; if two decoded frames round to the same ms, keep the first.
    const ts = Math.round(f.timestampMs);
    if (ts <= lastTs) continue;
    lastTs = ts;
    const landmarks: Record<string, LandmarkPoint> = {};
    for (const [name, p] of Object.entries(f.landmarks)) landmarks[name] = toLegacyPoint(p);
    strict.push({ frameIndex: strict.length, timestampMs: ts, landmarks });
  }
  if (strict.length === 0) return strict;

  const bytes = new TextEncoder().encode(JSON.stringify(strict)).length;
  if (bytes <= maxBytes) return strict;

  const keepEvery = Math.ceil(bytes / maxBytes);
  const thinned = strict
    .filter((_, i) => i % keepEvery === 0)
    .map((f, i) => ({ ...f, frameIndex: i }));
  return thinned;
}
