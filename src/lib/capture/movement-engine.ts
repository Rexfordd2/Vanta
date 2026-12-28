/**
 * Movement engine v2: one reader, one move detector and one event shape for
 * camera games in Vanta and GameSpeed.
 *
 * Keep this file the same in both apps apart from the import line below.
 * Vanta: src/lib/capture/movement-engine.ts. GameSpeed: src/input/movementEngine.ts.
 * The rules are in docs/camera/movement-contract-v2.md, and both apps run the
 * same cases from src/tests/fixtures/movement-engine-v2.json.
 *
 * Privacy: the engine sees one frame of landmarks at a time and keeps only
 * running averages (a still reading and a smoothed position). It never keeps
 * camera frames or a landmark history, and nothing here sends data anywhere.
 *
 * The thresholds are game thresholds carried over from the Movement lab and
 * movement contract v1. They are body-relative (shoulder widths and torso
 * lengths), not physiological measures, and they say nothing about how well a
 * person moves.
 */
import type {
  LiveMovementSensitivity,
  LiveMovementState,
  MovementLane,
  PoseLandmarkLike,
} from "@/lib/capture/live-movement";

export const MOVEMENT_ENGINE_VERSION = "movement-v2";
/** Version of the event shape below. Bump it when a field changes meaning. */
export const MOVEMENT_EVENT_SCHEMA = 2;

/** Movements the engine detects today. */
export type MovementType = "lean" | "jump" | "squat";
export const SUPPORTED_MOVEMENT_TYPES: readonly MovementType[] = ["lean", "jump", "squat"];
/**
 * Names kept for later work so the event shape can grow without a rename.
 * The engine has no detector for these and never emits them.
 */
export const PLANNED_MOVEMENT_TYPES = ["step", "arm_raise", "turn", "hop"] as const;

export type MovementDirection = "left" | "right" | "up" | "down";
export type MovementInputSource = "camera" | "keyboard" | "touch";
/** good: all four points clearly seen. low: seen, but some only just. lost: not enough in view. */
export type TrackingQuality = "good" | "low" | "lost";
export type CalibrationState = "uncalibrated" | "calibrating" | "calibrated";
export type RecalibrationReason = "manual" | "orientation" | "distance" | "restart";

export type MovementEventV2 = {
  schema: typeof MOVEMENT_EVENT_SCHEMA;
  /** Unique within one engine run, for example "mv-3". */
  id: string;
  type: MovementType;
  direction: MovementDirection;
  /** Monotonic clock (performance.now) time when the move began. Reaction times use this. */
  startedAtMs: number;
  /** Monotonic clock time when the engine was sure of the move. */
  detectedAtMs: number;
  /** Tracking confidence, 0 to 1: the lowest visibility of the four body points. Not an accuracy score. */
  confidence: number;
  calibration: CalibrationState;
  inputSource: MovementInputSource;
  trackingQuality: TrackingQuality;
  engineVersion: typeof MOVEMENT_ENGINE_VERSION;
};

export type MovementEngineState = LiveMovementState & {
  trackingQuality: TrackingQuality;
  confidence: number;
  calibration: CalibrationState;
  /** True once a still reading has taken longer than the timeout. The game can show a hint. */
  calibrationStuck: boolean;
};

export type MovementEngineStats = {
  framesRead: number;
  framesWithBody: number;
  calibrationResets: number;
  calibrationTimeouts: number;
  autoRecalibrations: number;
  manualRecalibrations: number;
  eventsEmitted: number;
  duplicatesSuppressed: number;
  outOfFrameMs: number;
  meanConfidence: number;
};

export type MovementTuning = {
  /** A point counts only above this visibility. */
  minVisibility: number;
  /** All four points above this is good tracking; below it is low. */
  goodVisibility: number;
  /** Stillness needed for the still reading. */
  calibrationMs: number;
  minCalibrationFrames: number;
  /** Stillness allowance, as a share of shoulder width, measured from the running average. */
  stillTolerance: number;
  /** Single wobbly frames ignored in a row before the still reading starts over. */
  calibrationOutliers: number;
  calibrationTimeoutMs: number;
  /** Share of the way to the new position per 33 ms; scaled for other frame gaps. */
  smoothing: number;
  smoothingReferenceMs: number;
  laneEnter: number;
  laneLeave: number;
  jumpShoulderEnter: number;
  jumpHipEnter: number;
  jumpShoulderStay: number;
  jumpHipStay: number;
  squatEnter: number;
  squatStay: number;
  squatHoldMs: number;
  cooldownMs: number;
  /** A body lost for less than this keeps its moves, so a blink in tracking can't fire a move twice. */
  trackingGraceMs: number;
  /** How fast the still reading follows slow drift while standing in the middle (share per second). */
  driftRatePerSec: number;
  driftLateralLimit: number;
  driftVerticalLimit: number;
  /** Shoulder width change (share) that means the player moved nearer or farther. */
  distanceChangeRatio: number;
  distanceChangeMs: number;
};

export const MOVEMENT_V2_TUNING: Readonly<MovementTuning> = Object.freeze({
  minVisibility: 0.55,
  goodVisibility: 0.7,
  calibrationMs: 900,
  minCalibrationFrames: 8,
  stillTolerance: 0.08,
  calibrationOutliers: 1,
  calibrationTimeoutMs: 8000,
  smoothing: 0.55,
  smoothingReferenceMs: 1000 / 30,
  laneEnter: 0.42,
  laneLeave: 0.25,
  jumpShoulderEnter: 0.2,
  jumpHipEnter: 0.14,
  jumpShoulderStay: 0.12,
  jumpHipStay: 0.08,
  squatEnter: 0.3,
  squatStay: 0.22,
  squatHoldMs: 200,
  cooldownMs: 250,
  trackingGraceMs: 250,
  driftRatePerSec: 0.5,
  driftLateralLimit: 0.12,
  driftVerticalLimit: 0.08,
  distanceChangeRatio: 0.25,
  distanceChangeMs: 700,
});

export const MOVEMENT_V2_SENSITIVITY_SCALE: Record<LiveMovementSensitivity, number> = {
  low: 1.25,
  medium: 1,
  high: 0.75,
};

const SHOULDER_LEFT = 11;
const SHOULDER_RIGHT = 12;
const HIP_LEFT = 23;
const HIP_RIGHT = 24;
const REQUIRED_POINTS = [SHOULDER_LEFT, SHOULDER_RIGHT, HIP_LEFT, HIP_RIGHT] as const;

export type BodyReadingV2 = {
  /** Shoulder centre x, in the player's own left-to-right direction. */
  sx: number;
  sy: number;
  hy: number;
  sw: number;
  /** Lowest visibility of the four points. */
  confidence: number;
};

/**
 * Reads shoulders and hips from one frame, or null when any of them is not
 * clearly in view. With mirrored (the front camera shown as a selfie), x is
 * flipped so a lean to the player's right is a positive change. A rear camera
 * or an already flipped picture passes mirrored false.
 */
export function readBodyV2(
  landmarks: readonly PoseLandmarkLike[] | null | undefined,
  options: { mirrored?: boolean; minVisibility?: number } = {}
): BodyReadingV2 | null {
  if (!landmarks || landmarks.length === 0) return null;
  const minVisibility = options.minVisibility ?? MOVEMENT_V2_TUNING.minVisibility;
  let confidence = 1;
  for (const index of REQUIRED_POINTS) {
    const point = landmarks[index];
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
    const visibility = point.visibility ?? 0;
    if (!(visibility > minVisibility)) return null;
    confidence = Math.min(confidence, visibility);
  }
  const mirrored = options.mirrored ?? true;
  const x = (index: number) => (mirrored ? 1 - landmarks[index]!.x : landmarks[index]!.x);
  return {
    sx: (x(SHOULDER_LEFT) + x(SHOULDER_RIGHT)) / 2,
    sy: (landmarks[SHOULDER_LEFT]!.y + landmarks[SHOULDER_RIGHT]!.y) / 2,
    hy: (landmarks[HIP_LEFT]!.y + landmarks[HIP_RIGHT]!.y) / 2,
    sw: Math.abs(x(SHOULDER_LEFT) - x(SHOULDER_RIGHT)),
    confidence,
  };
}

type Baseline = { sx: number; sy: number; hy: number; sw: number; torso: number };
type Smoothed = { sx: number; sy: number; hy: number; sw: number };
type Calibration = {
  frames: number;
  sx: number;
  sy: number;
  hy: number;
  sw: number;
  stillMs: number;
  outliers: number;
  visibleMs: number;
  timedOut: boolean;
};

const freshCalibration = (): Calibration => ({
  frames: 0,
  sx: 0,
  sy: 0,
  hy: 0,
  sw: 0,
  stillMs: 0,
  outliers: 0,
  visibleMs: 0,
  timedOut: false,
});

export type MovementEngineUpdate = {
  state: MovementEngineState;
  event: MovementEventV2 | null;
};

export type MovementEngine = {
  /** Feed one frame of landmarks (null when nobody was found) at a monotonic time. */
  update(landmarks: readonly PoseLandmarkLike[] | null | undefined, nowMs: number): MovementEngineUpdate;
  /** Drop the still reading and take a new one. */
  recalibrate(reason?: RecalibrationReason): void;
  setSensitivity(level: LiveMovementSensitivity): void;
  /** An event from a backup control (arrow keys, touch) with the same shape as a camera move. */
  manualEvent(direction: MovementDirection, nowMs: number, inputSource: Exclude<MovementInputSource, "camera">): MovementEventV2;
  getState(): MovementEngineState;
  getStats(): MovementEngineStats;
};

const TYPE_FOR_DIRECTION: Record<MovementDirection, MovementType> = {
  left: "lean",
  right: "lean",
  up: "jump",
  down: "squat",
};

const round2 = (value: number) => Math.round(value * 100) / 100;

export function createMovementEngine(
  options: {
    sensitivity?: LiveMovementSensitivity;
    mirrored?: boolean;
    tuning?: Partial<MovementTuning>;
  } = {}
): MovementEngine {
  const tuning: MovementTuning = { ...MOVEMENT_V2_TUNING, ...options.tuning };
  const mirrored = options.mirrored ?? true;
  let scale = MOVEMENT_V2_SENSITIVITY_SCALE[options.sensitivity ?? "medium"];

  let calibration: Calibration | null = freshCalibration();
  let baseline: Baseline | null = null;
  let smoothed: Smoothed | null = null;
  let lane: MovementLane = 0;
  let jump = false;
  let squat = false;
  let lastFrameAt: number | null = null;
  let lostSince: number | null = null;
  let distanceOffSince: number | null = null;

  // Detector memory.
  let previousLane: MovementLane = 0;
  let previousJump = false;
  let squatSince: number | null = null;
  let squatFired = false;
  let lastEventAt = Number.NEGATIVE_INFINITY;
  let eventCount = 0;
  /** After a still reading or a long tracking gap, moves count only once the player is back in the middle. */
  let awaitingNeutral = true;

  const stats: MovementEngineStats = {
    framesRead: 0,
    framesWithBody: 0,
    calibrationResets: 0,
    calibrationTimeouts: 0,
    autoRecalibrations: 0,
    manualRecalibrations: 0,
    eventsEmitted: 0,
    duplicatesSuppressed: 0,
    outOfFrameMs: 0,
    meanConfidence: 0,
  };
  let confidenceSum = 0;

  let state: MovementEngineState = {
    status: "no_body",
    calibrationProgress: 0,
    lane: 0,
    jump: false,
    squat: false,
    trackingQuality: "lost",
    confidence: 0,
    calibration: "calibrating",
    calibrationStuck: false,
  };

  const calibrationState = (): CalibrationState =>
    baseline && !calibration ? "calibrated" : calibration ? "calibrating" : "uncalibrated";

  const calibrationProgress = (): number => {
    if (!calibration) return baseline ? 1 : 0;
    const byTime = calibration.stillMs / tuning.calibrationMs;
    const byFrames = calibration.frames / tuning.minCalibrationFrames;
    return Math.max(0, Math.min(1, byTime, byFrames));
  };

  const resetDetector = () => {
    previousLane = 0;
    previousJump = false;
    squatSince = null;
    squatFired = false;
  };

  const resetMotion = () => {
    awaitingNeutral = true;
    smoothed = null;
    lane = 0;
    jump = false;
    squat = false;
    distanceOffSince = null;
    resetDetector();
  };

  const startCalibration = () => {
    calibration = freshCalibration();
    baseline = null;
    resetMotion();
  };

  const notReady = (status: MovementEngineState["status"], quality: TrackingQuality, confidence: number) => {
    state = {
      status,
      calibrationProgress: calibrationProgress(),
      lane: 0,
      jump: false,
      squat: false,
      trackingQuality: quality,
      confidence: round2(confidence),
      calibration: calibrationState(),
      calibrationStuck: Boolean(calibration?.timedOut),
    };
    return state;
  };

  function calibrate(body: BodyReadingV2, dt: number, quality: TrackingQuality): MovementEngineState {
    const sum = calibration ?? freshCalibration();
    calibration = sum;
    sum.visibleMs += dt;
    if (!sum.timedOut && sum.visibleMs > tuning.calibrationTimeoutMs) {
      sum.timedOut = true;
      stats.calibrationTimeouts += 1;
    }
    if (sum.frames > 0) {
      const meanSx = sum.sx / sum.frames;
      const meanSy = sum.sy / sum.frames;
      const meanSw = sum.sw / sum.frames;
      const allowance = tuning.stillTolerance * Math.max(0.05, meanSw);
      const still = Math.abs(body.sx - meanSx) < allowance && Math.abs(body.sy - meanSy) < allowance;
      if (!still) {
        sum.outliers += 1;
        if (sum.outliers > tuning.calibrationOutliers) {
          stats.calibrationResets += 1;
          const timedOut = sum.timedOut;
          const visibleMs = sum.visibleMs;
          calibration = { ...freshCalibration(), timedOut, visibleMs };
          calibration.frames = 1;
          calibration.sx = body.sx;
          calibration.sy = body.sy;
          calibration.hy = body.hy;
          calibration.sw = body.sw;
        }
        return notReady("calibrating", quality, body.confidence);
      }
      sum.outliers = 0;
      sum.stillMs += dt;
    }
    sum.frames += 1;
    sum.sx += body.sx;
    sum.sy += body.sy;
    sum.hy += body.hy;
    sum.sw += body.sw;
    if (sum.stillMs < tuning.calibrationMs || sum.frames < tuning.minCalibrationFrames) {
      return notReady("calibrating", quality, body.confidence);
    }
    const sy = sum.sy / sum.frames;
    const hy = sum.hy / sum.frames;
    baseline = {
      sx: sum.sx / sum.frames,
      sy,
      hy,
      sw: Math.max(0.05, sum.sw / sum.frames),
      torso: Math.max(0.08, hy - sy),
    };
    calibration = null;
    resetMotion();
    smoothed = { sx: body.sx, sy: body.sy, hy: body.hy, sw: body.sw };
    state = {
      status: "ready",
      calibrationProgress: 1,
      lane: 0,
      jump: false,
      squat: false,
      trackingQuality: quality,
      confidence: round2(body.confidence),
      calibration: "calibrated",
      calibrationStuck: false,
    };
    return state;
  }

  /** Returns false when the player moved nearer or farther and a new still reading started. */
  function read(body: BodyReadingV2, base: Baseline, dt: number, nowMs: number): boolean {
    const share = 1 - Math.pow(1 - tuning.smoothing, dt / tuning.smoothingReferenceMs);
    const s = smoothed ?? { sx: body.sx, sy: body.sy, hy: body.hy, sw: body.sw };
    s.sx += (body.sx - s.sx) * share;
    s.sy += (body.sy - s.sy) * share;
    s.hy += (body.hy - s.hy) * share;
    s.sw += (body.sw - s.sw) * share;
    smoothed = s;

    const lateral = (s.sx - base.sx) / base.sw;
    const shoulderRise = (base.sy - s.sy) / base.torso;
    const hipRise = (base.hy - s.hy) / base.torso;
    const enter = tuning.laneEnter * scale;
    const leave = tuning.laneLeave * scale;

    // A buffer zone between enter and leave keeps the lane from flickering.
    if (lane === 0) {
      if (lateral > enter) lane = 1;
      else if (lateral < -enter) lane = -1;
    } else if (Math.abs(lateral) < leave) {
      lane = 0;
    } else if (lane === 1 && lateral < -enter) {
      lane = -1;
    } else if (lane === -1 && lateral > enter) {
      lane = 1;
    }

    // Jump and squat each have a lower bar to stay in than to get in, so a
    // reading near the line can't switch on and off every frame.
    jump = jump
      ? shoulderRise > tuning.jumpShoulderStay * scale && hipRise > tuning.jumpHipStay * scale
      : shoulderRise > tuning.jumpShoulderEnter * scale && hipRise > tuning.jumpHipEnter * scale;
    squat = squat ? shoulderRise < -tuning.squatStay * scale : shoulderRise < -tuning.squatEnter * scale;

    const neutral = lane === 0 && !jump && !squat;
    // Standing in the middle, the still reading follows slow drift (a step
    // forward, the phone settling). A real move is far past these limits.
    if (
      neutral &&
      Math.abs(lateral) < tuning.driftLateralLimit &&
      Math.abs(shoulderRise) < tuning.driftVerticalLimit &&
      Math.abs(hipRise) < tuning.driftVerticalLimit
    ) {
      const k = Math.min(1, (tuning.driftRatePerSec * dt) / 1000);
      base.sx += (s.sx - base.sx) * k;
      base.sy += (s.sy - base.sy) * k;
      base.hy += (s.hy - base.hy) * k;
    }

    // Shoulders much wider or narrower than at the still reading means the
    // player moved nearer or farther, so every limit is off. Take a new reading.
    if (neutral && Math.abs(s.sw / base.sw - 1) > tuning.distanceChangeRatio) {
      distanceOffSince ??= nowMs;
      if (nowMs - distanceOffSince >= tuning.distanceChangeMs) {
        stats.autoRecalibrations += 1;
        startCalibration();
        return false;
      }
    } else {
      distanceOffSince = null;
    }
    return true;
  }

  function nextEvent(
    direction: MovementDirection,
    startedAtMs: number,
    detectedAtMs: number,
    confidence: number,
    inputSource: MovementInputSource,
    quality: TrackingQuality
  ): MovementEventV2 {
    eventCount += 1;
    return {
      schema: MOVEMENT_EVENT_SCHEMA,
      id: `mv-${eventCount}`,
      type: TYPE_FOR_DIRECTION[direction],
      direction,
      startedAtMs,
      detectedAtMs,
      confidence: round2(confidence),
      calibration: calibrationState(),
      inputSource,
      trackingQuality: quality,
      engineVersion: MOVEMENT_ENGINE_VERSION,
    };
  }

  function detect(nowMs: number, confidence: number, quality: TrackingQuality): MovementEventV2 | null {
    if (awaitingNeutral) {
      if (lane === 0 && !jump && !squat) awaitingNeutral = false;
      previousLane = lane;
      previousJump = jump;
      squatSince = null;
      squatFired = false;
      return null;
    }
    let found: { direction: MovementDirection; startedAt: number } | null = null;
    if (lane !== previousLane && lane !== 0) {
      found = { direction: lane === -1 ? "left" : "right", startedAt: nowMs };
    } else if (jump && !previousJump) {
      found = { direction: "up", startedAt: nowMs };
    }
    if (squat) {
      squatSince ??= nowMs;
      if (!squatFired && nowMs - squatSince >= tuning.squatHoldMs) {
        squatFired = true;
        found ??= { direction: "down", startedAt: squatSince };
      }
    } else {
      squatSince = null;
      squatFired = false;
    }
    previousLane = lane;
    previousJump = jump;
    if (!found) return null;
    if (nowMs - lastEventAt < tuning.cooldownMs) {
      stats.duplicatesSuppressed += 1;
      return null;
    }
    lastEventAt = nowMs;
    stats.eventsEmitted += 1;
    return nextEvent(found.direction, found.startedAt, nowMs, confidence, "camera", quality);
  }

  return {
    update(landmarks, nowMs) {
      const dt =
        lastFrameAt === null
          ? tuning.smoothingReferenceMs
          : Math.min(250, Math.max(1, nowMs - lastFrameAt));
      lastFrameAt = nowMs;
      stats.framesRead += 1;

      const body = readBodyV2(landmarks, { mirrored, minVisibility: tuning.minVisibility });
      if (!body) {
        stats.outOfFrameMs += dt;
        lostSince ??= nowMs;
        if (calibration) calibration.outliers = 0;
        // A short gap keeps the moves held, so the same lean can't count twice
        // when tracking comes back. A longer gap starts the moves from scratch.
        if (nowMs - lostSince > tuning.trackingGraceMs) resetMotion();
        const status = landmarks && landmarks.length > 0 ? "partial_body" : "no_body";
        return { state: notReady(status, "lost", 0), event: null };
      }

      if (lostSince !== null && nowMs - lostSince > tuning.trackingGraceMs) resetMotion();
      lostSince = null;
      stats.framesWithBody += 1;
      confidenceSum += body.confidence;
      stats.meanConfidence = round2(confidenceSum / stats.framesWithBody);
      const quality: TrackingQuality = body.confidence >= tuning.goodVisibility ? "good" : "low";

      if (!baseline || calibration) {
        return { state: calibrate(body, dt, quality), event: null };
      }
      if (!read(body, baseline, dt, nowMs)) {
        return { state: notReady("calibrating", quality, body.confidence), event: null };
      }
      const event = detect(nowMs, body.confidence, quality);
      state = {
        status: "ready",
        calibrationProgress: 1,
        lane,
        jump,
        squat,
        trackingQuality: quality,
        confidence: round2(body.confidence),
        calibration: "calibrated",
        calibrationStuck: false,
      };
      return { state, event };
    },
    recalibrate(reason = "manual") {
      if (reason === "manual") stats.manualRecalibrations += 1;
      else stats.autoRecalibrations += 1;
      startCalibration();
      lostSince = null;
      state = notReady("calibrating", state.trackingQuality, state.confidence);
    },
    setSensitivity(level) {
      scale = MOVEMENT_V2_SENSITIVITY_SCALE[level];
    },
    manualEvent(direction, nowMs, inputSource) {
      return nextEvent(direction, nowMs, nowMs, 1, inputSource, "good");
    },
    getState() {
      return state;
    },
    getStats() {
      return { ...stats };
    },
  };
}

/** The same move in the movement contract v1 shape, for code that still reads v1. */
export function toContractV1Event(event: MovementEventV2): {
  move: MovementDirection;
  atMs: number;
  confirmedAtMs: number;
} {
  return { move: event.direction, atMs: event.startedAtMs, confirmedAtMs: event.detectedAtMs };
}
