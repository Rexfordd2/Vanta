/**
 * Throttling helpers for live capture overlays.
 *
 * The joint map and readiness loops produce a fresh snapshot object on every
 * tick (4–8 per second). Pushing each one into React state re-renders the
 * whole capture panel even when nothing the athlete sees has changed. These
 * helpers let the panel keep the latest snapshot in a ref and only commit to
 * state when the visible summary changes, or after a maximum interval.
 */

import type { JointMapPoseSnapshot } from "@/lib/capture/capture-joint-map";
import type { CaptureReadinessSnapshot } from "@/lib/capture/capture-readiness";

/** Summary of the fields the panel shows or scores; landmarks are ignored. */
export function jointMapSnapshotKey(snapshot: JointMapPoseSnapshot | null): string {
  if (!snapshot) return "none";
  return [
    snapshot.quality,
    snapshot.visibleJointCount,
    snapshot.fullBodyVisible ? 1 : 0,
    snapshot.headTorsoHipsVisible ? 1 : 0,
    snapshot.anklesVisible ? 1 : 0,
    snapshot.centered ? 1 : 0,
    snapshot.tooClose ? 1 : 0,
    snapshot.landmarks ? 1 : 0,
    snapshot.helperText ?? "",
  ].join("|");
}

export function readinessSnapshotKey(snapshot: CaptureReadinessSnapshot | null): string {
  if (!snapshot) return "none";
  const indicators = snapshot.indicators
    .map((i) => `${i.id}:${i.status}:${i.helperText ?? ""}`)
    .join(",");
  return [
    snapshot.overall,
    snapshot.isExtremelyBad ? 1 : 0,
    snapshot.poorReasons.join(","),
    indicators,
  ].join("|");
}

export interface SnapshotGate<T> {
  /** True when this snapshot should be committed to React state. */
  shouldPublish(snapshot: T, nowMs: number): boolean;
  reset(): void;
}

/**
 * Publishes when the snapshot's key changes, or when `maxIntervalMs` has
 * passed since the last publish (so slowly drifting values still refresh).
 */
export function createSnapshotGate<T>(
  keyOf: (snapshot: T) => string,
  maxIntervalMs: number
): SnapshotGate<T> {
  let lastKey: string | null = null;
  let lastPublishMs = Number.NEGATIVE_INFINITY;
  return {
    shouldPublish(snapshot, nowMs) {
      const key = keyOf(snapshot);
      if (key !== lastKey || nowMs - lastPublishMs >= maxIntervalMs) {
        lastKey = key;
        lastPublishMs = nowMs;
        return true;
      }
      return false;
    },
    reset() {
      lastKey = null;
      lastPublishMs = Number.NEGATIVE_INFINITY;
    },
  };
}
