import {
  MOVEMENT_V2_TUNING,
  type MovementDirection,
  type MovementEngineState,
  type MovementEventV2,
} from "@/lib/capture/movement-engine";

/**
 * Live Beat movements: which moves the live camera can count, and the phase
 * machine that turns movement engine v2 frames into reps.
 *
 * Movement engine v2 reads four points only (both shoulders and both hips), so
 * it can see a squat (shoulders drop), a jump (shoulders and hips rise) and a
 * side shift (shoulders move left or right). Anything that needs arms, knees
 * or feet is not supported, and the registry says so instead of guessing.
 *
 * No new body thresholds are added here. Each phase comes from the engine's
 * own flags and events (movement contract v2); the only timing used is the
 * engine's own cooldown, as the "back to start" hold.
 */

export const LIVE_BEAT_MOVEMENTS_VERSION = "live-beat-movements-v1";

export type LiveBeatMovementId = "squat" | "jump" | "side_step";

export type LiveBeatMovementDefinition = {
  id: LiveBeatMovementId;
  label: string;
  /** What the athlete does, in one line. */
  instruction: string;
  /** The moment Vanta times against the beat. */
  anchor: string;
  /** What the camera actually sees, said plainly. */
  limits: string;
};

export const LIVE_BEAT_MOVEMENTS: Readonly<Record<LiveBeatMovementId, LiveBeatMovementDefinition>> = Object.freeze({
  squat: {
    id: "squat",
    label: "Bodyweight squat",
    instruction: "Squat down on the beat, then stand all the way up.",
    anchor: "The moment your shoulders drop past the squat line on the way down.",
    limits: "Counted from your shoulders dropping. It can't see your knees or how deep you go below the line.",
  },
  jump: {
    id: "jump",
    label: "Jump in place",
    instruction: "Jump on the beat and land back where you started.",
    anchor: "Take-off: the moment your shoulders and hips rise together.",
    limits: "Counted from your shoulders and hips rising. It can't see your feet or how high you jump.",
  },
  side_step: {
    id: "side_step",
    label: "Alternating side step",
    instruction: "Step out to one side on the beat, come back to the middle, then step to the other side.",
    anchor: "The moment your shoulders move past the side line.",
    limits: "Counted from your shoulders moving sideways, so a lean counts too. Steps must alternate sides.",
  },
});

export type LiveBeatUnsupportedMovement = { id: string; label: string; reason: string };

/** Asked for, but not countable with four body points. Listed so the screen can say why. */
export const LIVE_BEAT_UNSUPPORTED_MOVEMENTS: readonly LiveBeatUnsupportedMovement[] = Object.freeze([
  {
    id: "jumping_jack",
    label: "Jumping jack",
    reason: "Needs arms and feet. The live camera reads shoulders and hips only.",
  },
  {
    id: "push_up",
    label: "Push-up",
    reason: "Needs a side view and the arms. The live camera is set up for a front view of shoulders and hips.",
  },
  {
    id: "lunge",
    label: "Lunge",
    reason: "From the front, a lunge drops the shoulders just like a squat, so the two can't be told apart.",
  },
]);

export function isLiveBeatMovementId(value: unknown): value is LiveBeatMovementId {
  return value === "squat" || value === "jump" || value === "side_step";
}

/**
 * Just Lift exercise types that map onto a live movement. Every other exercise
 * keeps the uploaded clip path only.
 */
export function liveBeatMovementForExercise(exerciseType: string): LiveBeatMovementId | null {
  if (exerciseType === "squat") return "squat";
  if (exerciseType === "jump") return "jump";
  return null;
}

export type LiveBeatPhase =
  /** Not ready: no body, still reading, or tracking lost. */
  | "not_ready"
  /** Ready, waiting to see the starting position held. */
  | "waiting_start"
  /** In the starting position. */
  | "start"
  /** Moving, but the required phase isn't reached yet (squat only; the other moves start with their event). */
  | "initiated"
  /** Required phase reached: the beat anchor is recorded. */
  | "required"
  /** Required phase over, waiting to see the start position held again. */
  | "returning";

export type LiveBeatRep = {
  movement: LiveBeatMovementId;
  /** Monotonic time (performance.now) of the beat anchor. Timed against the beat. */
  anchorMs: number;
  /** Monotonic time the rep was seen finished (back in the start position). */
  completedAtMs: number;
  direction: MovementDirection;
  /** Engine tracking quality at the anchor. Only "good" reps are timed. */
  trackingQuality: MovementEventV2["trackingQuality"];
  confidence: number;
};

export type LiveBeatRejection = {
  reason:
    /** Moved, but never reached the required phase. */
    | "partial"
    /** A second detection inside the same rep. */
    | "duplicate"
    /** Tracking lost after the rep started; the rep is dropped. */
    | "tracking_lost"
    /** Side step to the same side twice in a row. */
    | "same_side";
  atMs: number;
};

export type LiveBeatMachineOutput = {
  phase: LiveBeatPhase;
  rep: LiveBeatRep | null;
  rejection: LiveBeatRejection | null;
};

export type LiveBeatFrameInput = {
  state: MovementEngineState;
  event: MovementEventV2 | null;
  now: number;
};

export type LiveBeatMovementMachine = {
  readonly movement: LiveBeatMovementId;
  update(frame: LiveBeatFrameInput): LiveBeatMachineOutput;
  /** Drop any rep in progress, for pause or stop. */
  reset(): void;
  /**
   * Beat anchor of a rep still in progress (for a squat, the time it started
   * dropping past the line), or null. The judge must not close that rep's beat
   * as missed while the rep can still finish.
   */
  pendingAnchorMs(): number | null;
  /** The rep in progress, once its required phase is reached, for early feedback. */
  pendingRep(): Omit<LiveBeatRep, "completedAtMs"> | null;
  getPhase(): LiveBeatPhase;
};

/** The start position must be held this long. Reuses the engine's own cooldown between moves. */
export const LIVE_BEAT_START_HOLD_MS = MOVEMENT_V2_TUNING.cooldownMs;

const EVENT_DIRECTION: Record<LiveBeatMovementId, readonly MovementDirection[]> = {
  squat: ["down"],
  jump: ["up"],
  side_step: ["left", "right"],
};

function neutral(state: MovementEngineState): boolean {
  return state.lane === 0 && !state.jump && !state.squat;
}

function trackingOk(state: MovementEngineState): boolean {
  return state.status === "ready" && state.trackingQuality !== "lost";
}

/**
 * One phase machine per movement. Feed it every frame on which the tracker ran.
 * It emits at most one rep per start → required → start cycle.
 */
export function createLiveBeatMovementMachine(movement: LiveBeatMovementId): LiveBeatMovementMachine {
  const directions = EVENT_DIRECTION[movement];
  let phase: LiveBeatPhase = "not_ready";
  let neutralSince: number | null = null;
  let pending: Omit<LiveBeatRep, "completedAtMs"> | null = null;
  let lastSide: MovementDirection | null = null;
  let initiatedAt: number | null = null;

  const out = (rep: LiveBeatRep | null = null, rejection: LiveBeatRejection | null = null): LiveBeatMachineOutput => ({
    phase,
    rep,
    rejection,
  });

  function startRep(event: MovementEventV2) {
    pending = {
      movement,
      anchorMs: event.startedAtMs,
      direction: event.direction,
      trackingQuality: event.trackingQuality,
      confidence: event.confidence,
    };
    phase = "required";
    neutralSince = null;
    initiatedAt = null;
  }

  function finishRep(atMs: number): LiveBeatMachineOutput {
    const rep = pending ? { ...pending, completedAtMs: atMs } : null;
    pending = null;
    if (!rep) return out();
    if (movement === "side_step") {
      const sameSide = lastSide != null && rep.direction === lastSide;
      lastSide = rep.direction;
      if (sameSide) return out(null, { reason: "same_side", atMs: rep.anchorMs });
    }
    return out(rep);
  }

  return {
    movement,
    getPhase: () => phase,
    pendingAnchorMs: () => pending?.anchorMs ?? (phase === "initiated" ? initiatedAt : null),
    // A side step to the same side again won't count, so it gets no early call.
    pendingRep: () => (pending && movement === "side_step" && pending.direction === lastSide ? null : pending),
    reset() {
      phase = "not_ready";
      neutralSince = null;
      pending = null;
      lastSide = null;
      initiatedAt = null;
    },
    update({ state, event, now }) {
      const relevant = event && directions.includes(event.direction) ? event : null;

      if (!trackingOk(state)) {
        const lost = phase === "initiated" || phase === "required" || phase === "returning";
        pending = null;
        initiatedAt = null;
        phase = "not_ready";
        neutralSince = null;
        return out(null, lost ? { reason: "tracking_lost", atMs: now } : null);
      }

      if (phase === "not_ready") phase = "waiting_start";

      if (phase === "waiting_start") {
        if (!neutral(state)) {
          neutralSince = null;
          return out();
        }
        neutralSince ??= now;
        if (now - neutralSince >= LIVE_BEAT_START_HOLD_MS) phase = "start";
        return out();
      }

      if (phase === "start") {
        if (relevant) {
          startRep(relevant);
          return out();
        }
        if (movement === "squat" && state.squat) {
          phase = "initiated";
          initiatedAt = now;
        }
        return out();
      }

      if (phase === "initiated") {
        if (relevant) {
          startRep(relevant);
          return out();
        }
        if (!state.squat) {
          // Dipped past the squat line but came back up before the engine
          // confirmed the squat: a partial rep.
          phase = "start";
          initiatedAt = null;
          return out(null, { reason: "partial", atMs: now });
        }
        return out();
      }

      // required or returning
      if (relevant) {
        if (movement === "side_step" && pending && relevant.direction !== pending.direction) {
          // Straight from one side to the other without the middle being seen:
          // the first step is done, the second starts now.
          const finished = finishRep(now);
          startRep(relevant);
          return { ...finished, phase };
        }
        return out(null, { reason: "duplicate", atMs: now });
      }
      if (!neutral(state)) {
        neutralSince = null;
        phase = "required";
        return out();
      }
      phase = "returning";
      neutralSince ??= now;
      if (now - neutralSince < LIVE_BEAT_START_HOLD_MS) return out();
      phase = "start";
      return finishRep(now);
    },
  };
}
