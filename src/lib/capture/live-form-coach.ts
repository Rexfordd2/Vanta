/**
 * Live form coach (beta): short on-screen cues during a live Grade set.
 *
 * What it does:
 * - Keeps the last couple of seconds of live pose landmarks in memory only.
 * - About once a second it runs Vanta's existing rule engine (the same
 *   production adapter that grades uploaded clips) over that window.
 * - When the engine names a primary fault with a cue, and its own confidence
 *   routing would show the result to the athlete, the cue text is shown.
 *
 * What it does not do:
 * - It adds no new fault rules, joint-angle limits or score thresholds. Every
 *   fault, cue and confidence gate comes from the existing registries.
 * - It never saves, uploads or logs landmarks, frames or cues, and it never
 *   touches the recorded clip, its manifest or the official grade.
 * - No sound. Vanta keeps the microphone blocked and this coach is text only.
 *
 * The timing values below are display pacing, not physiology, and are
 * provisional until adult phone tests (see docs/camera/live-form-coach.md).
 */

import { productionHybridAdapter } from "@/modules/analysis-adapters/production-adapter";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import type { LandmarkFrame, LandmarkPoint } from "@/modules/analysis-adapters/types";
import type { LivePoseLandmarks } from "@/lib/capture/capture-joint-map";
import type { AnalysisCameraAngle, MovementScoringResult } from "@/types/analysis";
import type { MovementId } from "@/types/movements";

export const LIVE_FORM_COACH_VERSION = "live-form-coach-v1";

export interface LiveFormCoachTiming {
  /** How much recent live pose history the engine looks at. */
  windowMs: number;
  /** How often the engine runs over that window. */
  evaluateEveryMs: number;
  /** How long one cue stays on screen before another may replace it. */
  cueHoldMs: number;
  /** The same cue is not shown again until this long after it was first shown. */
  sameCueCooldownMs: number;
  /** A pose gap longer than this clears the window so a set is never judged across a dropout. */
  maxFrameGapMs: number;
}

/** Provisional display pacing. Not physiological thresholds. */
export const LIVE_FORM_COACH_TIMING: LiveFormCoachTiming = {
  windowMs: 2000,
  evaluateEveryMs: 1000,
  cueHoldMs: 3000,
  sameCueCooldownMs: 8000,
  maxFrameGapMs: 500,
};

/** Live pose landmarks below this visibility are left out of the window (same floor as the live joint map). */
const LANDMARK_VISIBILITY_FLOOR = 0.35;

export interface LiveFormCoachCue {
  cueId: string;
  faultId: string;
  faultName: string;
  text: string;
  shownAtMs: number;
}

export type LiveFormCoachStatus =
  /** Not enough recent pose to judge yet. */
  | "warming_up"
  /** Engine ran and found nothing to cue. */
  | "watching"
  /** A cue is on screen. */
  | "cue"
  /** The engine's own capture or confidence gates said the view is not good enough. */
  | "needs_better_view";

export interface LiveFormCoachState {
  status: LiveFormCoachStatus;
  cue: LiveFormCoachCue | null;
  evaluations: number;
}

export type LiveFormCoachAnalyze = (input: {
  movementId: MovementId;
  cameraAngle: AnalysisCameraAngle;
  frames: LandmarkFrame[];
}) => MovementScoringResult;

const defaultAnalyze: LiveFormCoachAnalyze = ({ movementId, cameraAngle, frames }) =>
  productionHybridAdapter.analyze({
    repId: "live-form-coach",
    movementId,
    cameraAngle,
    rawPayload: { poseFrames: frames },
  });

export function toLandmarkFrame(
  landmarks: LivePoseLandmarks,
  frameIndex: number,
  timestampMs: number
): LandmarkFrame | null {
  const out: Record<string, LandmarkPoint> = {};
  let count = 0;
  for (const [name, point] of Object.entries(landmarks)) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    if ((point.visibility ?? 1) < LANDMARK_VISIBILITY_FLOOR) continue;
    out[name] = { x: point.x, y: point.y, visibility: point.visibility };
    count += 1;
  }
  return count > 0 ? { frameIndex, timestampMs, landmarks: out } : null;
}

export interface LiveFormCoach {
  push(landmarks: LivePoseLandmarks | null, timestampMs: number): void;
  tick(timestampMs: number): LiveFormCoachState;
  state(): LiveFormCoachState;
  reset(): void;
}

export function createLiveFormCoach(options: {
  movementId: MovementId;
  cameraAngle: AnalysisCameraAngle;
  timing?: Partial<LiveFormCoachTiming>;
  analyze?: LiveFormCoachAnalyze;
}): LiveFormCoach {
  const timing: LiveFormCoachTiming = { ...LIVE_FORM_COACH_TIMING, ...options.timing };
  const analyze = options.analyze ?? defaultAnalyze;
  let frames: LandmarkFrame[] = [];
  let frameIndex = 0;
  let lastPoseMs: number | null = null;
  let lastEvalMs: number | null = null;
  let evaluations = 0;
  let current: LiveFormCoachState = { status: "warming_up", cue: null, evaluations: 0 };
  const lastShownByCue = new Map<string, number>();

  function clearWindow() {
    frames = [];
    lastPoseMs = null;
  }

  function push(landmarks: LivePoseLandmarks | null, timestampMs: number) {
    if (!Number.isFinite(timestampMs)) return;
    if (!landmarks) {
      // Tracking lost: drop the window rather than judge across the gap.
      clearWindow();
      return;
    }
    if (lastPoseMs != null && (timestampMs <= lastPoseMs || timestampMs - lastPoseMs > timing.maxFrameGapMs)) {
      clearWindow();
    }
    const frame = toLandmarkFrame(landmarks, frameIndex, timestampMs);
    frameIndex += 1;
    if (!frame) {
      clearWindow();
      return;
    }
    frames.push(frame);
    lastPoseMs = timestampMs;
    const cutoff = timestampMs - timing.windowMs;
    while (frames.length > 0 && frames[0].timestampMs < cutoff) frames.shift();
  }

  function tick(timestampMs: number): LiveFormCoachState {
    const cueStillHeld =
      current.cue != null && timestampMs - current.cue.shownAtMs < timing.cueHoldMs;
    if (lastEvalMs != null && timestampMs - lastEvalMs < timing.evaluateEveryMs) {
      if (!cueStillHeld && current.cue) {
        current = { status: "watching", cue: null, evaluations };
      }
      return current;
    }
    lastEvalMs = timestampMs;

    if (frames.length < MIN_FRAMES_REQUIRED) {
      current = cueStillHeld
        ? current
        : { status: "warming_up", cue: null, evaluations };
      return current;
    }

    let result: MovementScoringResult;
    try {
      result = analyze({
        movementId: options.movementId,
        cameraAngle: options.cameraAngle,
        frames: frames.slice(),
      });
    } catch {
      current = cueStillHeld ? current : { status: "needs_better_view", cue: null, evaluations };
      return current;
    }
    evaluations += 1;

    // The engine's own routing: results it would not publish are not cued.
    const publishable = result.publishedToAthlete && result.metricScores.length > 0;
    const primary = publishable ? result.primaryCue : null;

    if (cueStillHeld) {
      current = { ...current, evaluations };
      return current;
    }

    if (!publishable) {
      current = { status: "needs_better_view", cue: null, evaluations };
      return current;
    }

    if (primary) {
      const lastShown = lastShownByCue.get(primary.cueId);
      const coolingDown = lastShown != null && timestampMs - lastShown < timing.sameCueCooldownMs;
      if (!coolingDown) {
        lastShownByCue.set(primary.cueId, timestampMs);
        current = {
          status: "cue",
          cue: {
            cueId: primary.cueId,
            faultId: primary.faultId,
            faultName: result.primaryFault?.name ?? "",
            text: primary.shortCue ?? primary.athleteCue,
            shownAtMs: timestampMs,
          },
          evaluations,
        };
        return current;
      }
    }

    current = { status: "watching", cue: null, evaluations };
    return current;
  }

  return {
    push,
    tick,
    state: () => current,
    reset() {
      clearWindow();
      frameIndex = 0;
      lastEvalMs = null;
      evaluations = 0;
      lastShownByCue.clear();
      current = { status: "warming_up", cue: null, evaluations: 0 };
    },
  };
}
