import {
  aggregateBeatSyncAccuracy,
  averageBeatPhaseMissMs,
  effectiveBeatIntervalMs,
  type BeatSyncConfig,
} from "@/lib/game/beat-sync";

/**
 * Live Beat: squats counted from the live camera while a click track plays,
 * scored with the same beat maths as Beat Drop. A live estimate for practice;
 * an uploaded clip stays the official Beat Drop grade.
 */
export const LIVE_BEAT_BPMS = [60, 72, 80, 90, 100] as const;
export type LiveBeatBpm = (typeof LIVE_BEAT_BPMS)[number];
export const LIVE_BEAT_SET_SECONDS = 30;
/** The first clicks are a count-in and are not scored. */
export const LIVE_BEAT_COUNT_IN_BEATS = 4;
/**
 * The camera sees a squat a little after it happens (a frame or two plus the
 * tracker's smoothing). Rep times are moved back by this much before scoring.
 */
export const LIVE_BEAT_CAMERA_DELAY_MS = 80;

export function liveBeatConfig(bpm: number, originMs: number): BeatSyncConfig {
  return { bpm, startTimestampMs: originMs, movementType: "plyometric" };
}

/**
 * Counts one rep each time the squat flag turns on, after the athlete has
 * stood back up, and not faster than about half a beat apart.
 */
export function createLiveRepCounter(bpm: number) {
  const minGapMs = effectiveBeatIntervalMs(bpm) * 0.5;
  let wasSquat = false;
  let lastRepMs = -Infinity;
  return {
    update(squat: boolean, atMs: number): number | null {
      const rising = squat && !wasSquat;
      wasSquat = squat;
      if (!rising || atMs - lastRepMs < minGapMs) return null;
      lastRepMs = atMs;
      return atMs - LIVE_BEAT_CAMERA_DELAY_MS;
    },
  };
}

export type LiveBeatSummary = {
  reps: number;
  /** 0 to 100, from the shared beat maths. */
  onBeatScore: number;
  /** Average distance from the nearest beat, in ms. */
  averageMissMs: number | null;
};

export function summarizeLiveBeat(repTimesMs: readonly number[], cfg: BeatSyncConfig): LiveBeatSummary {
  const reps = [...repTimesMs];
  return {
    reps: reps.length,
    onBeatScore: reps.length === 0 ? 0 : Math.round(aggregateBeatSyncAccuracy(reps, cfg)),
    averageMissMs: reps.length === 0 ? null : averageBeatPhaseMissMs(reps, cfg),
  };
}
