/**
 * Anatomical regions → BlazePose landmark names.
 *
 * Torso is represented by its observed corners (shoulders + hips). No synthetic
 * midpoint landmark is stored; downstream code may derive one and must label it derived.
 */

import type { AnatomicalRegion, MotionFrame, RegionCoverage } from "@/lib/motion-capture/types";

export const ANATOMICAL_REGIONS: Record<AnatomicalRegion, readonly string[]> = {
  head_neck: ["nose", "left_ear", "right_ear"],
  shoulders: ["left_shoulder", "right_shoulder"],
  elbows: ["left_elbow", "right_elbow"],
  wrists_hands: [
    "left_wrist",
    "right_wrist",
    "left_index",
    "right_index",
    "left_pinky",
    "right_pinky",
    "left_thumb",
    "right_thumb",
  ],
  torso: ["left_shoulder", "right_shoulder", "left_hip", "right_hip"],
  hips: ["left_hip", "right_hip"],
  knees: ["left_knee", "right_knee"],
  ankles: ["left_ankle", "right_ankle"],
  heels_toes: ["left_heel", "right_heel", "left_foot_index", "right_foot_index"],
};

export const ALL_REGIONS = Object.keys(ANATOMICAL_REGIONS) as AnatomicalRegion[];

/** Visibility floor for a landmark to count as observed in coverage statistics. */
export const LANDMARK_VISIBILITY_FLOOR = 0.5;

export function landmarksForRegions(regions: readonly AnatomicalRegion[]): string[] {
  const set = new Set<string>();
  for (const r of regions) for (const name of ANATOMICAL_REGIONS[r]) set.add(name);
  return [...set];
}

/**
 * Mean visibility of the named landmarks in one frame. A landmark that the provider
 * did not return counts as 0 — absence is never treated as visible.
 */
export function meanVisibility(
  landmarks: Record<string, { visibility?: number }>,
  names: readonly string[]
): number {
  if (names.length === 0) return 0;
  let sum = 0;
  for (const name of names) {
    const v = landmarks[name]?.visibility;
    sum += typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
  }
  return sum / names.length;
}

/**
 * Per-region coverage across processed frames. `processedFrameCount` includes frames
 * where no pose was found, so missing detections lower coverage instead of vanishing.
 */
export function computeRegionCoverage(
  observed: readonly Pick<MotionFrame, "landmarks">[],
  processedFrameCount: number,
  floor = LANDMARK_VISIBILITY_FLOOR
): RegionCoverage[] {
  return ALL_REGIONS.map((region) => {
    if (processedFrameCount <= 0) return { region, coverage: 0 };
    const names = ANATOMICAL_REGIONS[region];
    let hits = 0;
    for (const frame of observed) {
      const ok = names.every((n) => {
        const v = frame.landmarks[n]?.visibility;
        return typeof v === "number" && v >= floor;
      });
      if (ok) hits += 1;
    }
    return { region, coverage: hits / processedFrameCount };
  });
}
