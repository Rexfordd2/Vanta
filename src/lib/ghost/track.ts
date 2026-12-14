/**
 * A ghost track: for any athlete media time, the reference pose to draw (retargeted
 * onto the athlete's proportions and position), or a reason it isn't drawn.
 */

import type { MeasurementRecord } from "@/lib/measurement/types";
import { poseAt, type VisionSource } from "@/lib/vision/source";
import { referenceTimeAt, type GhostAlignment } from "./align";
import type { CorrectionGhost } from "./correction";
import { estimateSegmentLengths, facingDirection, framePoints, HIP_CENTRE, observedRoot, retargetPose, bodyScale, type Pt, type SegmentLengths } from "./skeleton";

export type GhostAnchor = "hips" | "travel";

export interface GhostPose {
  /** Ghost joints in normalized athlete video coordinates. */
  points: Record<string, Pt>;
  /** The reference sample was observed within a frame of the mapped time. */
  exact: boolean;
  referenceTMs: number | null;
  estimatedSegments: string[];
  caption?: string;
}

export type GhostAt = { pose: GhostPose } | { pose: null; reason: string };

export interface GhostTrack {
  at(tMs: number): GhostAt;
  mirrored: boolean;
  /** Ghost reference has fewer than the needed samples to estimate proportions. */
  proportionsEstimated: boolean;
}

export interface ReferenceTrackInput {
  athlete: { source: VisionSource; record: MeasurementRecord | null };
  reference: { source: VisionSource; record: MeasurementRecord | null };
  alignment: GhostAlignment;
  anchor: GhostAnchor;
  /** Only side-on views can be mirrored to match facing. */
  sideOn: boolean;
}

function normalize(points: Record<string, Pt>, w: number, h: number): Record<string, Pt> {
  const out: Record<string, Pt> = {};
  for (const [n, p] of Object.entries(points)) out[n] = { x: p.x / w, y: p.y / h };
  return out;
}

export function buildReferenceTrack(input: ReferenceTrackInput, lengths?: { athlete: SegmentLengths; reference: SegmentLengths }): GhostTrack {
  const athleteLengths = lengths?.athlete ?? estimateSegmentLengths(input.athlete.source);
  const referenceLengths = lengths?.reference ?? estimateSegmentLengths(input.reference.source);
  const aFace = input.sideOn ? facingDirection(input.athlete.source) : null;
  const rFace = input.sideOn ? facingDirection(input.reference.source) : null;
  const mirror = aFace != null && rFace != null && aFace !== rFace;
  const { displayWidth: aw, displayHeight: ah } = input.athlete.source.video;
  const { displayWidth: rw, displayHeight: rh } = input.reference.source.video;
  const aScale = bodyScale(athleteLengths);
  const rScale = bodyScale(referenceLengths);
  const ratio = aScale && rScale ? aScale / rScale : null;

  const refRootAt = (t: number): Pt | null => {
    const m = poseAt(input.reference.source, t);
    return m.kind === "none" ? null : (framePoints(m.frame, rw, rh)[HIP_CENTRE] ?? null);
  };

  return {
    mirrored: mirror,
    proportionsEstimated: aScale == null || rScale == null,
    at(tMs) {
      if (input.alignment.unavailable) return { pose: null, reason: input.alignment.unavailable };
      const refT = referenceTimeAt(input.alignment, tMs);
      if (refT == null) return { pose: null, reason: "The reference isn't lined up with this moment." };
      const rm = poseAt(input.reference.source, refT);
      if (rm.kind === "none") return { pose: null, reason: "The reference has no pose observed at the matching moment." };
      const refPts = framePoints(rm.frame, rw, rh);

      let root: Pt | null = null;
      if (input.anchor === "hips") {
        root = observedRoot(input.athlete.source, tMs);
        if (!root) return { pose: null, reason: "Your hips weren't observed here, so the ghost has nothing to stand on." };
      } else {
        // Follow the reference's own travel from the pair's first event, scaled to your size.
        const pair = input.alignment.pairs.find((p) => tMs >= p.spanMs[0] - 300 && tMs <= p.spanMs[1] + 300) ?? input.alignment.pairs[0];
        const a0 = pair?.athlete[0];
        const r0 = pair?.reference[0];
        const aRoot0 = a0 ? observedRoot(input.athlete.source, a0.tMs) : null;
        const rRoot0 = r0 ? refRootAt(r0.tMs) : null;
        const rRoot = refPts[HIP_CENTRE];
        if (!aRoot0 || !rRoot0 || !rRoot || ratio == null) return { pose: null, reason: "The start positions weren't both observed, so travel can't be followed." };
        const sx = mirror ? -1 : 1;
        root = { x: aRoot0.x + (rRoot.x - rRoot0.x) * ratio * sx, y: aRoot0.y + (rRoot.y - rRoot0.y) * ratio };
      }
      const rt = retargetPose(refPts, { referenceLengths, athleteLengths, root, mirror });
      if (!rt) return { pose: null, reason: "The reference's hips weren't observed at the matching moment." };
      return { pose: { points: normalize(rt.points, aw, ah), exact: rm.kind === "exact", referenceTMs: refT, estimatedSegments: rt.estimatedSegments } };
    },
  };
}

/** A correction still, shown around the moment of the miss. */
export function buildCorrectionTrack(c: CorrectionGhost): GhostTrack {
  return {
    mirrored: false,
    proportionsEstimated: false,
    at(tMs) {
      if (Math.abs(tMs - c.tMs) > c.holdMs) return { pose: null, reason: "The correction is shown around the moment it was measured." };
      return { pose: { points: c.points, exact: true, referenceTMs: null, estimatedSegments: [], caption: c.caption } };
    },
  };
}
