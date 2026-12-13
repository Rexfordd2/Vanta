/**
 * Pose sidecar serialization, integrity checks, and count acknowledgment helpers.
 * Never logs landmark payloads.
 */

import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { POSE_SIDECAR_MAX_BYTES } from "@/lib/capture/pose-stage-budgets";
import { areTimestampsMonotonic } from "@/lib/capture/pose-timestamps";

export interface PoseSidecarValidation {
  ok: boolean;
  frameCount: number;
  serializedFrameCount: number;
  byteSize: number;
  category?:
    | "empty_frames"
    | "invalid_structure"
    | "non_finite_values"
    | "non_monotonic_timestamps"
    | "payload_too_large"
    | "count_mismatch";
  /** Non-sensitive correlation token (length + timestamp span hash). */
  digest?: string;
  payload?: string;
  frames?: LandmarkFrame[];
}

function isFiniteNumber(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

function validateFrame(frame: LandmarkFrame): boolean {
  if (!frame || typeof frame !== "object") return false;
  if (!isFiniteNumber(frame.frameIndex) || !isFiniteNumber(frame.timestampMs)) return false;
  if (!frame.landmarks || typeof frame.landmarks !== "object") return false;
  for (const point of Object.values(frame.landmarks)) {
    if (!point || typeof point !== "object") return false;
    if (!isFiniteNumber(point.x) || !isFiniteNumber(point.y)) return false;
    if (point.z != null && !isFiniteNumber(point.z)) return false;
    if (point.visibility != null && !isFiniteNumber(point.visibility)) return false;
  }
  return true;
}

/** Non-cryptographic digest for count correlation (not for security). */
export function poseSidecarDigest(frames: readonly LandmarkFrame[]): string {
  const count = frames.length;
  const first = frames[0]?.timestampMs ?? 0;
  const last = frames[count - 1]?.timestampMs ?? 0;
  const keyCount = frames.reduce((acc, f) => acc + Object.keys(f.landmarks ?? {}).length, 0);
  return `c${count}_k${keyCount}_t${Math.round(first)}-${Math.round(last)}`;
}

/**
 * Validate and serialize landmark frames for the pose sidecar.
 * Returns the exact payload string to upload (or a failure category).
 */
export function preparePoseSidecarPayload(
  frames: readonly LandmarkFrame[],
  opts?: { requireNonEmpty?: boolean; maxBytes?: number }
): PoseSidecarValidation {
  const requireNonEmpty = opts?.requireNonEmpty !== false;
  const maxBytes = opts?.maxBytes ?? POSE_SIDECAR_MAX_BYTES;

  if (requireNonEmpty && frames.length === 0) {
    return {
      ok: false,
      frameCount: 0,
      serializedFrameCount: 0,
      byteSize: 0,
      category: "empty_frames",
    };
  }

  for (const frame of frames) {
    if (!validateFrame(frame)) {
      return {
        ok: false,
        frameCount: frames.length,
        serializedFrameCount: 0,
        byteSize: 0,
        category: "invalid_structure",
      };
    }
  }

  const timestamps = frames.map((f) => f.timestampMs);
  if (timestamps.length > 1 && !areTimestampsMonotonic(timestamps)) {
    return {
      ok: false,
      frameCount: frames.length,
      serializedFrameCount: 0,
      byteSize: 0,
      category: "non_monotonic_timestamps",
    };
  }

  // Deep-clone via JSON to prove serialization preserves count.
  let payload: string;
  try {
    payload = JSON.stringify(frames);
  } catch {
    return {
      ok: false,
      frameCount: frames.length,
      serializedFrameCount: 0,
      byteSize: 0,
      category: "invalid_structure",
    };
  }

  const byteSize = new TextEncoder().encode(payload).length;
  if (byteSize > maxBytes) {
    return {
      ok: false,
      frameCount: frames.length,
      serializedFrameCount: 0,
      byteSize,
      category: "payload_too_large",
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return {
      ok: false,
      frameCount: frames.length,
      serializedFrameCount: 0,
      byteSize,
      category: "invalid_structure",
    };
  }

  if (!Array.isArray(parsed) || parsed.length !== frames.length) {
    return {
      ok: false,
      frameCount: frames.length,
      serializedFrameCount: Array.isArray(parsed) ? parsed.length : 0,
      byteSize,
      category: "count_mismatch",
    };
  }

  return {
    ok: true,
    frameCount: frames.length,
    serializedFrameCount: parsed.length,
    byteSize,
    digest: poseSidecarDigest(frames),
    payload,
    frames: frames as LandmarkFrame[],
  };
}

export function poseHandoffCountsMatch(input: {
  clientFrameCount: number;
  serializedFrameCount: number;
  serverReceivedFrameCount: number;
}): boolean {
  return (
    input.clientFrameCount > 0 &&
    input.clientFrameCount === input.serializedFrameCount &&
    input.serializedFrameCount === input.serverReceivedFrameCount
  );
}

/**
 * Strict read of a stored pose sidecar for replay overlays: every frame must be well
 * formed and timestamps strictly increasing, or nothing is returned. A replay must not
 * draw samples it can't trust.
 */
export function parseStoredPoseSamples(raw: string, maxBytes = POSE_SIDECAR_MAX_BYTES): LandmarkFrame[] | null {
  if (new TextEncoder().encode(raw).length > maxBytes) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return null;
  const frames: LandmarkFrame[] = [];
  let last = -Infinity;
  for (const item of parsed as LandmarkFrame[]) {
    if (!validateFrame(item)) return null;
    if (!(item.timestampMs > last)) return null;
    last = item.timestampMs;
    frames.push({ frameIndex: item.frameIndex, timestampMs: item.timestampMs, landmarks: item.landmarks });
  }
  return frames;
}
