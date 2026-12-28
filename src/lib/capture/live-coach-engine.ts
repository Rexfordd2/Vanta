/**
 * Live coach engine (experimental): one actionable cue at a time during a live
 * Grade set, built on the existing rule engine.
 *
 * It sits behind the same live pose stream as the v1 form coach. It runs no
 * pose model of its own: the Grade camera's existing tracker pushes landmarks
 * in, and this engine only decides whether a cue is warranted.
 *
 * For each exercise it checks, in order:
 * 1. Is live feedback available for this exercise and camera angle?
 *    (live-coach-exercises.ts; unvalidated exercises need the experimental switch)
 * 2. Is tracking good enough? (the existing joint-map capture assessment, plus
 *    the contract's required landmarks)
 * 3. Has a full rep been seen? (the existing phase segmentation)
 * 4. What did the existing analyzer find on that rep, and would its own
 *    confidence routing show the result to the athlete?
 * 5. Has the same fault shown on enough reps in a row to be worth a cue?
 * Only then does one cue go out, chosen by the fault registry's severity and
 * the cue library's priority, with a cooldown between cues, a cap on repeats
 * and a resolution state when the fault stops showing.
 *
 * What it does not do:
 * - No new fault rules, joint-angle limits or score thresholds. Faults, cues,
 *   explanations and confidence gates all come from the existing registries.
 * - No diagnosis, injury prediction or biomechanical claim beyond what the
 *   existing cue library already says.
 * - It never saves, uploads or logs landmarks or frames. The set summary holds
 *   counts and cue ids only, and lives in memory until the athlete closes it.
 * - It never touches the recorded clip, its manifest or the official grade.
 *
 * Every number in LIVE_COACH_TIMING is display pacing or tracking bookkeeping,
 * not physiology, and is provisional until adult phone tests
 * (docs/camera/live-coach-engine.md).
 */

import { productionHybridAdapter } from "@/modules/analysis-adapters/production-adapter";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { getPrimaryCueForFault } from "@/modules/cues/library";
import { getFaultById } from "@/modules/faults/registry";
import { assessJointMapCapture } from "@/modules/joint-map/observability";
import { segmentMovementPhases } from "@/modules/joint-map/phase-segmentation";
import type {
  JointMapCaptureAssessment,
  JointMapCaptureInput,
  JointMapPhaseSegmentationResult,
} from "@/modules/joint-map/types";
import type { LivePoseLandmarks } from "@/lib/capture/capture-joint-map";
import { toLandmarkFrame } from "@/lib/capture/live-form-coach";
import {
  getLiveCoachAvailability,
  getLiveCoachRequiredLandmarks,
  type LiveCoachAvailability,
} from "@/lib/capture/live-coach-exercises";
import type { AnalysisCameraAngle, MovementScoringResult } from "@/types/analysis";
import type { DetectedFault, FaultSeverity } from "@/types/faults";
import type { MovementId } from "@/types/movements";

export const LIVE_COACH_ENGINE_VERSION = "live-coach-engine-v1";

export interface LiveCoachTiming {
  /** Recent live pose history kept for one rep. */
  windowMs: number;
  /** How often the engine looks at the window. */
  evaluateEveryMs: number;
  /** A pose gap longer than this drops the window so no rep is judged across a dropout. */
  maxFrameGapMs: number;
  /** A required point seen in fewer than this share of window frames counts as missing. */
  requiredLandmarkShare: number;
  /** A fault must show on this many analyzed reps in a row before it is cued. */
  repsBeforeCue: number;
  /** A cued fault absent for this many analyzed reps in a row counts as resolved. */
  repsToResolve: number;
  /** How long a cue stays on screen. */
  cueHoldMs: number;
  /** How long the resolved note stays on screen. */
  resolvedHoldMs: number;
  /** Least time between any two cues. */
  minCueGapMs: number;
  /** The same cue is not shown again until this long after it was last shown. */
  sameCueCooldownMs: number;
  /** After this many showings in one set, a cue is suppressed for the rest of the set. */
  maxShowsPerCue: number;
}

/** Provisional display pacing and tracking bookkeeping. Not physiological thresholds. */
export const LIVE_COACH_TIMING: LiveCoachTiming = {
  windowMs: 4000,
  evaluateEveryMs: 500,
  maxFrameGapMs: 500,
  requiredLandmarkShare: 0.8,
  repsBeforeCue: 2,
  repsToResolve: 2,
  cueHoldMs: 3000,
  resolvedHoldMs: 2000,
  minCueGapMs: 5000,
  sameCueCooldownMs: 15000,
  maxShowsPerCue: 2,
};

const SEVERITY_WEIGHT: Record<FaultSeverity, number> = { critical: 3, major: 2, minor: 1 };

/** The existing adapter publishes medium confidence and up; below this the view is called uncertain. */
const UNCERTAIN_CAP = 55;

export type LiveCoachStatus =
  /** Feedback is off for this exercise or angle; the reason is in `availability`. */
  | "unavailable"
  /** The camera stopped, the page was hidden, or the set ended. */
  | "paused"
  /** Not enough recent pose to judge yet. */
  | "warming_up"
  /** Required points are missing or the capture gate said recapture. */
  | "tracking_unreliable"
  /** Tracking is fine; waiting for a full rep. */
  | "waiting_for_rep"
  /** A rep was analyzed and nothing needs a cue. */
  | "watching"
  /** One cue is showing. */
  | "cue"
  /** The last cued fault has not shown for a few reps. */
  | "resolved"
  /** The analyzer or capture gate was not confident enough to say anything. */
  | "uncertain";

export interface LiveCoachCue {
  cueId: string;
  faultId: string;
  faultName: string;
  severity: FaultSeverity;
  priority: number;
  text: string;
  shownAtMs: number;
}

export interface LiveCoachSignal {
  /** The capture gate's confidence cap, 0 to 100, for the current window. */
  confidence: number;
  /** Required points from the movement contract that are missing in this window. */
  missingLandmarks: string[];
  frames: number;
}

export interface LiveCoachState {
  movementId: MovementId;
  cameraAngle: AnalysisCameraAngle;
  availability: LiveCoachAvailability;
  status: LiveCoachStatus;
  /** Last phase the existing segmentation found in the window, if any. */
  phase: string | null;
  signal: LiveCoachSignal | null;
  /** The fault currently building evidence, with how many reps in a row it has shown. */
  pattern: { faultId: string; faultName: string; reps: number } | null;
  cue: LiveCoachCue | null;
  resolved: { faultId: string; faultName: string; atMs: number } | null;
  /** Short reasons when status is uncertain or tracking_unreliable. */
  uncertainty: string[];
  repsAnalyzed: number;
}

export type LiveCoachEventType =
  | "cue_shown"
  | "cue_suppressed"
  | "cue_resolved"
  | "rep_scored"
  | "rep_unscored"
  | "interrupted"
  | "exercise_changed";

export interface LiveCoachEvent {
  type: LiveCoachEventType;
  atMs: number;
  movementId: MovementId;
  cueId?: string;
  faultId?: string;
  reason?: string;
}

export type LiveCoachAnalyze = (input: {
  movementId: MovementId;
  cameraAngle: AnalysisCameraAngle;
  frames: LandmarkFrame[];
}) => MovementScoringResult;

export type LiveCoachSegment = (input: JointMapCaptureInput) => JointMapPhaseSegmentationResult;
export type LiveCoachAssess = (input: JointMapCaptureInput) => JointMapCaptureAssessment;

const defaultAnalyze: LiveCoachAnalyze = ({ movementId, cameraAngle, frames }) =>
  productionHybridAdapter.analyze({
    repId: "live-coach-engine",
    movementId,
    cameraAngle,
    rawPayload: { poseFrames: frames },
  });

export interface LiveCoachEngine {
  push(landmarks: LivePoseLandmarks | null, timestampMs: number): void;
  tick(timestampMs: number): LiveCoachState;
  /** Camera stopped, page hidden or set ended: clear the window and any cue. */
  interrupt(reason: string, timestampMs: number): LiveCoachState;
  /** The athlete picked another exercise or angle. Cue memory starts over. */
  changeExercise(movementId: MovementId, cameraAngle: AnalysisCameraAngle, timestampMs: number): LiveCoachState;
  state(): LiveCoachState;
  events(): readonly LiveCoachEvent[];
  /** Time spent in each status since the set started, for the summary. */
  statusTime(): Readonly<Record<LiveCoachStatus, number>>;
  /** How many scored reps each fault showed on, for the current exercise. */
  faultRepCounts(): ReadonlyMap<string, number>;
  reset(): void;
}

function emptyStatusTime(): Record<LiveCoachStatus, number> {
  return {
    unavailable: 0,
    paused: 0,
    warming_up: 0,
    tracking_unreliable: 0,
    waiting_for_rep: 0,
    watching: 0,
    cue: 0,
    resolved: 0,
    uncertain: 0,
  };
}

function missingRequiredLandmarks(
  frames: LandmarkFrame[],
  required: readonly string[],
  share: number
): string[] {
  if (frames.length === 0) return [...required];
  const missing: string[] = [];
  for (const name of required) {
    let seen = 0;
    for (const frame of frames) if (frame.landmarks[name]) seen += 1;
    if (seen / frames.length < share) missing.push(name);
  }
  return missing;
}

export function createLiveCoachEngine(options: {
  movementId: MovementId;
  cameraAngle: AnalysisCameraAngle;
  experimentalAllowed: boolean;
  timing?: Partial<LiveCoachTiming>;
  analyze?: LiveCoachAnalyze;
  segment?: LiveCoachSegment;
  assess?: LiveCoachAssess;
}): LiveCoachEngine {
  const timing: LiveCoachTiming = { ...LIVE_COACH_TIMING, ...options.timing };
  const analyze = options.analyze ?? defaultAnalyze;
  const segment = options.segment ?? segmentMovementPhases;
  const assess = options.assess ?? assessJointMapCapture;

  let movementId = options.movementId;
  let cameraAngle = options.cameraAngle;
  let availability = getLiveCoachAvailability({
    movementId,
    cameraAngle,
    experimentalAllowed: options.experimentalAllowed,
  });

  let frames: LandmarkFrame[] = [];
  let frameIndex = 0;
  let lastPoseMs: number | null = null;
  let lastEvalMs: number | null = null;
  let lastRepEndMs: number | null = null;
  let lastCueAtMs: number | null = null;
  let repsAnalyzed = 0;
  /** faultId -> reps in a row it has shown on. */
  let streaks = new Map<string, number>();
  let faultTotals = new Map<string, number>();
  /** The cue the athlete was last told, waiting to see whether it resolves. */
  let openCue: { cueId: string; faultId: string; faultName: string; absentReps: number } | null = null;
  const lastShownByCue = new Map<string, number>();
  const showsByCue = new Map<string, number>();
  const suppressed = new Set<string>();
  let log: LiveCoachEvent[] = [];
  let timeIn = emptyStatusTime();
  let lastStatusMs: number | null = null;

  function initialState(): LiveCoachState {
    return {
      movementId,
      cameraAngle,
      availability,
      status: availability.available ? "warming_up" : "unavailable",
      phase: null,
      signal: null,
      pattern: null,
      cue: null,
      resolved: null,
      uncertainty: [],
      repsAnalyzed,
    };
  }

  let current: LiveCoachState = initialState();

  function record(event: Omit<LiveCoachEvent, "movementId">) {
    log.push({ ...event, movementId });
  }

  function accrue(timestampMs: number) {
    if (lastStatusMs != null && timestampMs > lastStatusMs) {
      timeIn[current.status] += timestampMs - lastStatusMs;
    }
    lastStatusMs = timestampMs;
  }

  function clearWindow() {
    frames = [];
    lastPoseMs = null;
  }

  /** Tracking dropped: the window goes, and so does any run of reps in a row. */
  function dropTracking() {
    clearWindow();
    streaks = new Map();
    if (openCue) openCue.absentReps = 0;
  }

  function clearCueMemory() {
    streaks = new Map();
    openCue = null;
    lastRepEndMs = null;
  }

  function set(next: Partial<LiveCoachState>): LiveCoachState {
    current = { ...current, ...next, movementId, cameraAngle, availability, repsAnalyzed };
    return current;
  }

  function push(landmarks: LivePoseLandmarks | null, timestampMs: number) {
    if (!Number.isFinite(timestampMs) || !availability.available) return;
    if (!landmarks) {
      if (frames.length > 0) dropTracking();
      return;
    }
    if (
      lastPoseMs != null &&
      (timestampMs <= lastPoseMs || timestampMs - lastPoseMs > timing.maxFrameGapMs)
    ) {
      dropTracking();
    }
    const frame = toLandmarkFrame(landmarks, frameIndex, timestampMs);
    frameIndex += 1;
    if (!frame) {
      if (frames.length > 0) dropTracking();
      return;
    }
    frames.push(frame);
    lastPoseMs = timestampMs;
    const cutoff = timestampMs - timing.windowMs;
    while (frames.length > 0 && frames[0].timestampMs < cutoff) frames.shift();
  }

  /** Keep a showing cue or resolved note on screen until its hold runs out. */
  function heldDisplay(timestampMs: number): Partial<LiveCoachState> | null {
    if (current.status === "cue" && current.cue && timestampMs - current.cue.shownAtMs < timing.cueHoldMs) {
      return { status: "cue", cue: current.cue };
    }
    if (
      current.status === "resolved" &&
      current.resolved &&
      timestampMs - current.resolved.atMs < timing.resolvedHoldMs
    ) {
      return { status: "resolved", resolved: current.resolved };
    }
    return null;
  }

  /** Pick one fault worth a cue now, or null. */
  function pickCue(faults: DetectedFault[], timestampMs: number): LiveCoachCue | null {
    if (lastCueAtMs != null && timestampMs - lastCueAtMs < timing.minCueGapMs) return null;
    const ranked = faults
      .filter((fault) => (streaks.get(fault.faultId) ?? 0) >= timing.repsBeforeCue)
      .map((fault) => {
        const cue = getPrimaryCueForFault(movementId, fault.faultId);
        const definition = getFaultById(movementId, fault.faultId);
        return cue ? { fault, cue, severity: definition?.severity ?? fault.severity } : null;
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry != null)
      .sort(
        (a, b) =>
          SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity] ||
          a.cue.priority - b.cue.priority ||
          a.fault.faultId.localeCompare(b.fault.faultId)
      );

    for (const { fault, cue, severity } of ranked) {
      if (suppressed.has(cue.id)) continue;
      const lastShown = lastShownByCue.get(cue.id);
      if (lastShown != null && timestampMs - lastShown < timing.sameCueCooldownMs) continue;
      const shows = showsByCue.get(cue.id) ?? 0;
      if (shows >= timing.maxShowsPerCue) {
        suppressed.add(cue.id);
        record({ type: "cue_suppressed", atMs: timestampMs, cueId: cue.id, faultId: fault.faultId });
        continue;
      }
      return {
        cueId: cue.id,
        faultId: fault.faultId,
        faultName: fault.name,
        severity,
        priority: cue.priority,
        text: cue.shortCue ?? cue.athleteCue,
        shownAtMs: timestampMs,
      };
    }
    return null;
  }

  function evaluate(timestampMs: number): LiveCoachState {
    const held = heldDisplay(timestampMs);

    if (frames.length < MIN_FRAMES_REQUIRED) {
      return set(held ?? { status: "warming_up", cue: null, resolved: null, signal: null, uncertainty: [] });
    }

    const input: JointMapCaptureInput = { movementId, cameraAngle, frames: frames.slice() };
    const required = getLiveCoachRequiredLandmarks(movementId);
    const missing = missingRequiredLandmarks(frames, required, timing.requiredLandmarkShare);
    const assessment = assess(input);
    const signal: LiveCoachSignal = {
      confidence: assessment.confidenceCap,
      missingLandmarks: missing,
      frames: frames.length,
    };

    // Silent when tracking is unreliable: drop any showing cue rather than hold it.
    if (missing.length > 0 || assessment.decision === "recapture") {
      return set({
        status: "tracking_unreliable",
        cue: null,
        resolved: null,
        signal,
        uncertainty:
          missing.length > 0
            ? [`Some body points are out of view: ${missing.map(readableLandmark).join(", ")}.`]
            : assessment.reasons.slice(0, 2),
      });
    }
    if (assessment.confidenceCap < UNCERTAIN_CAP) {
      return set({
        status: "uncertain",
        cue: null,
        resolved: null,
        signal,
        uncertainty: assessment.reasons.slice(0, 2),
      });
    }

    const phases = segment(input);
    const phase = phases.events.length > 0 ? phases.events[phases.events.length - 1]!.label : null;
    if (!phases.complete || phases.events.length === 0) {
      return set({ ...(held ?? { status: "waiting_for_rep", cue: null, resolved: null }), phase, signal, uncertainty: [] });
    }
    const repEndMs = phases.events[phases.events.length - 1]!.timestampMs;
    if (lastRepEndMs != null && repEndMs <= lastRepEndMs) {
      return set({ ...(held ?? { status: "waiting_for_rep", cue: null, resolved: null }), phase, signal, uncertainty: [] });
    }
    lastRepEndMs = repEndMs;

    let result: MovementScoringResult;
    try {
      result = analyze({ movementId, cameraAngle, frames: input.frames });
    } catch {
      record({ type: "rep_unscored", atMs: timestampMs, reason: "analysis_error" });
      return set({ status: "uncertain", cue: null, resolved: null, phase, signal, uncertainty: ["The rep could not be read."] });
    }
    // Only fresh motion goes into the next rep.
    frames = frames.filter((frame) => frame.timestampMs > repEndMs);

    const publishable = result.publishedToAthlete && result.metricScores.length > 0;
    if (!publishable) {
      record({ type: "rep_unscored", atMs: timestampMs, reason: "low_confidence" });
      return set({
        status: "uncertain",
        cue: null,
        resolved: null,
        phase,
        signal,
        uncertainty: result.confidenceRating.reasons.slice(0, 2),
      });
    }

    repsAnalyzed += 1;
    record({ type: "rep_scored", atMs: timestampMs });

    // Update rep streaks. A fault that misses a rep starts over.
    const seen = new Set(result.detectedFaults.map((fault) => fault.faultId));
    const nextStreaks = new Map<string, number>();
    for (const faultId of seen) {
      nextStreaks.set(faultId, (streaks.get(faultId) ?? 0) + 1);
      faultTotals.set(faultId, (faultTotals.get(faultId) ?? 0) + 1);
    }
    streaks = nextStreaks;

    // Resolution: the last cued fault has stopped showing.
    let resolved: LiveCoachState["resolved"] = null;
    if (openCue) {
      if (seen.has(openCue.faultId)) {
        openCue.absentReps = 0;
      } else {
        openCue.absentReps += 1;
        if (openCue.absentReps >= timing.repsToResolve) {
          resolved = { faultId: openCue.faultId, faultName: openCue.faultName, atMs: timestampMs };
          record({ type: "cue_resolved", atMs: timestampMs, cueId: openCue.cueId, faultId: openCue.faultId });
          openCue = null;
        }
      }
    }

    const building = result.detectedFaults
      .map((fault) => ({ fault, reps: streaks.get(fault.faultId) ?? 0 }))
      .sort((a, b) => b.reps - a.reps || SEVERITY_WEIGHT[b.fault.severity] - SEVERITY_WEIGHT[a.fault.severity])[0];
    const pattern = building
      ? { faultId: building.fault.faultId, faultName: building.fault.name, reps: building.reps }
      : null;

    if (resolved) {
      return set({ status: "resolved", cue: null, resolved, phase, signal, pattern, uncertainty: [] });
    }
    if (held && held.status === "cue") {
      return set({ ...held, phase, signal, pattern, uncertainty: [] });
    }

    const cue = pickCue(result.detectedFaults, timestampMs);
    if (cue) {
      lastCueAtMs = timestampMs;
      lastShownByCue.set(cue.cueId, timestampMs);
      showsByCue.set(cue.cueId, (showsByCue.get(cue.cueId) ?? 0) + 1);
      openCue = { cueId: cue.cueId, faultId: cue.faultId, faultName: cue.faultName, absentReps: 0 };
      record({ type: "cue_shown", atMs: timestampMs, cueId: cue.cueId, faultId: cue.faultId });
      return set({ status: "cue", cue, resolved: null, phase, signal, pattern, uncertainty: [] });
    }
    return set({ ...(held ?? { status: "watching", cue: null, resolved: null }), phase, signal, pattern, uncertainty: [] });
  }

  function tick(timestampMs: number): LiveCoachState {
    if (!Number.isFinite(timestampMs)) return current;
    accrue(timestampMs);
    if (!availability.available) return set({ status: "unavailable", cue: null, resolved: null });
    if (current.status === "paused" && frames.length === 0) {
      // Stay paused until pose comes back.
      return current;
    }
    if (lastEvalMs != null && timestampMs - lastEvalMs < timing.evaluateEveryMs) {
      const held = heldDisplay(timestampMs);
      if (!held && (current.status === "cue" || current.status === "resolved")) {
        return set({ status: "watching", cue: null, resolved: null });
      }
      return current;
    }
    lastEvalMs = timestampMs;
    return evaluate(timestampMs);
  }

  function interrupt(reason: string, timestampMs: number): LiveCoachState {
    accrue(timestampMs);
    clearWindow();
    clearCueMemory();
    if (!availability.available) return current;
    record({ type: "interrupted", atMs: timestampMs, reason });
    return set({ status: "paused", cue: null, resolved: null, pattern: null, signal: null, phase: null, uncertainty: [] });
  }

  function changeExercise(
    nextMovementId: MovementId,
    nextAngle: AnalysisCameraAngle,
    timestampMs: number
  ): LiveCoachState {
    if (nextMovementId === movementId && nextAngle === cameraAngle) return current;
    accrue(timestampMs);
    record({ type: "exercise_changed", atMs: timestampMs, reason: `${nextMovementId}:${nextAngle}` });
    movementId = nextMovementId;
    cameraAngle = nextAngle;
    availability = getLiveCoachAvailability({
      movementId,
      cameraAngle,
      experimentalAllowed: options.experimentalAllowed,
    });
    clearWindow();
    clearCueMemory();
    faultTotals = new Map();
    repsAnalyzed = 0;
    lastEvalMs = null;
    current = initialState();
    return current;
  }

  return {
    push,
    tick,
    interrupt,
    changeExercise,
    state: () => current,
    events: () => log,
    statusTime: () => timeIn,
    faultRepCounts: () => faultTotals,
    reset() {
      faultTotals = new Map();
      clearWindow();
      clearCueMemory();
      frameIndex = 0;
      lastEvalMs = null;
      lastCueAtMs = null;
      repsAnalyzed = 0;
      lastShownByCue.clear();
      showsByCue.clear();
      suppressed.clear();
      log = [];
      timeIn = emptyStatusTime();
      lastStatusMs = null;
      current = initialState();
    },
  };
}

function readableLandmark(name: string): string {
  return name.replace(/_/g, " ");
}
