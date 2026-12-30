/**
 * Movement contract v1: the move events shared by Vanta's live games and
 * GameSpeed's body play. The rules are in docs/camera/movement-contract-v1.md.
 * GameSpeed keeps an equal copy in src/input/movementContract.ts, and both apps
 * run the same cases from src/tests/fixtures/movement-contract-v1.json.
 */
import {
  LIVE_MOVEMENT_MIN_VISIBILITY,
  type LiveMovementState,
  type MovementLane,
  type PoseLandmarkLike,
} from "@/lib/capture/live-movement";

export const MOVEMENT_CONTRACT_VERSION = "movement-v1";

export type MovementMove = "left" | "right" | "up" | "down";

export type MovementEvent = {
  move: MovementMove;
  /** When the move started. Reaction times use this. */
  atMs: number;
  /** When the detector was sure of the move. */
  confirmedAtMs: number;
};

/** A squat counts once it has been held this long. */
export const MOVEMENT_SQUAT_HOLD_MS = 200;
/** After a move, no other move fires for this long. */
export const MOVEMENT_EVENT_COOLDOWN_MS = 250;

export type MovementEventDetector = {
  /** Feed the reader's latest state; returns a move once, as it is confirmed. */
  update(state: LiveMovementState, nowMs: number): MovementEvent | null;
  reset(): void;
};

export function createMovementEventDetector(
  options: { squatHoldMs?: number; cooldownMs?: number } = {}
): MovementEventDetector {
  const squatHoldMs = options.squatHoldMs ?? MOVEMENT_SQUAT_HOLD_MS;
  const cooldownMs = options.cooldownMs ?? MOVEMENT_EVENT_COOLDOWN_MS;
  let previousLane: MovementLane = 0;
  let previousJump = false;
  let squatSince: number | null = null;
  let squatFired = false;
  let lastEventAt = Number.NEGATIVE_INFINITY;

  const reset = () => {
    previousLane = 0;
    previousJump = false;
    squatSince = null;
    squatFired = false;
  };

  return {
    update(state, nowMs) {
      if (state.status !== "ready") {
        reset();
        return null;
      }
      let event: MovementEvent | null = null;
      if (state.lane !== previousLane && state.lane !== 0) {
        event = { move: state.lane === -1 ? "left" : "right", atMs: nowMs, confirmedAtMs: nowMs };
      } else if (state.jump && !previousJump) {
        event = { move: "up", atMs: nowMs, confirmedAtMs: nowMs };
      }
      if (state.squat) {
        if (squatSince === null) squatSince = nowMs;
        if (!squatFired && nowMs - squatSince >= squatHoldMs) {
          squatFired = true;
          event = event ?? { move: "down", atMs: squatSince, confirmedAtMs: nowMs };
        }
      } else {
        squatSince = null;
        squatFired = false;
      }
      previousLane = state.lane;
      previousJump = state.jump;
      if (event && nowMs - lastEventAt < cooldownMs) return null;
      if (event) lastEventAt = nowMs;
      return event;
    },
    reset,
  };
}

function shoulderVisible(point: PoseLandmarkLike | undefined): point is PoseLandmarkLike {
  return Boolean(
    point &&
      Number.isFinite(point.x) &&
      Number.isFinite(point.y) &&
      (point.visibility ?? 0) > LIVE_MOVEMENT_MIN_VISIBILITY
  );
}

/**
 * Picks the player when the tracker found more than one person: the one with
 * the widest visible shoulders, which is the one closest to the camera. With
 * nobody's shoulders in view it falls back to the first person found.
 */
export function selectPrimaryPose<T extends PoseLandmarkLike>(
  poses: readonly (readonly T[])[] | null | undefined
): readonly T[] | null {
  if (!poses || poses.length === 0) return null;
  let best: readonly T[] | null = null;
  let bestWidth = -1;
  for (const pose of poses) {
    const left = pose[11];
    const right = pose[12];
    if (!shoulderVisible(left) || !shoulderVisible(right)) continue;
    const width = Math.abs(left.x - right.x);
    if (width > bestWidth) {
      best = pose;
      bestWidth = width;
    }
  }
  return best ?? poses[0] ?? null;
}
