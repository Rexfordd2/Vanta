import {
  PLYOMETRIC_ONSET_DECAY_FRACTION,
  PLYOMETRIC_ONSET_WINDOW_FRACTION,
} from "@/lib/game/beat-sync";
import type { LiveBeatTarget } from "@/lib/game/live-beat-clock";
import type { LiveBeatMovementId, LiveBeatRejection, LiveBeatRep } from "@/lib/game/live-beat-movements";

/**
 * Live Beat judge: matches each rep's beat anchor to a target beat and keeps
 * the running numbers for the screen and the results.
 *
 * The on-time window is the same share of a beat that beat-sync's plyometric
 * scoring gives full credit (8%), on either side of the beat; credit then
 * falls to zero over the next 22%. Every number is labelled an estimate: the
 * camera adds its own delay, which this judge does not guess at.
 */

export const LIVE_BEAT_JUDGE_VERSION = "live-beat-judge-v1";

export type LiveBeatTimingCall = "on_time" | "early" | "late";

export type LiveBeatJudgement =
  | {
      kind: "scored";
      call: LiveBeatTimingCall;
      /** Rep anchor minus beat time, ms. Negative is early. */
      deviationMs: number;
      /** 0 to 100 for this rep. */
      accuracy: number;
      beatNumber: number;
      streak: number;
    }
  | {
      kind: "unscored";
      reason:
        /** Tracking was only just good enough when the rep happened. */
        | "low_tracking"
        /** No beat near enough: during the count-in, a pause or after the set. */
        | "off_grid"
        /** The nearest beat already has a rep. */
        | "duplicate";
    };

export type LiveBeatRepRecord = {
  rep: LiveBeatRep;
  judgement: LiveBeatJudgement;
};

export type LiveBeatResults = {
  version: typeof LIVE_BEAT_JUDGE_VERSION;
  movement: LiveBeatMovementId;
  bpm: number;
  /** Reps seen finished in the scoring time, timed or not. */
  completedReps: number;
  /** Reps timed against a beat. */
  scoredReps: number;
  onTime: number;
  early: number;
  late: number;
  /** Mean of each timed rep's 0 to 100 credit, or null with no timed reps. */
  timingAccuracy: number | null;
  /** Mean distance from the beat, ms, or null with no timed reps. */
  meanAbsDeviationMs: number | null;
  /** Mean signed distance, ms: below zero leans early, above leans late. */
  meanSignedDeviationMs: number | null;
  meanEarlyMs: number | null;
  meanLateMs: number | null;
  bestStreak: number;
  /** Target beats that passed with no rep. */
  missedBeats: number;
  targetBeats: number;
  /**
   * Spread of rep times (ms between the beat anchor and being back at the
   * start). It describes how even the reps' timing was, not how well they
   * were done. Null with fewer than three reps.
   */
  repPaceSpreadMs: number | null;
  rejected: {
    partial: number;
    duplicate: number;
    sameSide: number;
    lowTracking: number;
    offGrid: number;
    /** Reps dropped because tracking was lost partway through. */
    trackingLost: number;
  };
  /** Times tracking was lost during scoring time (screen-side count). */
  trackingInterruptions: number;
  /** Largest drift seen between the audio and camera clocks, ms. */
  clockDriftMs: number;
  pauses: number;
  /** True when the set ended early (stopped, camera lost, screen hidden). */
  endedEarly: boolean;
  estimate: true;
};

export type LiveBeatJudge = {
  /** A rep from the phase machine. */
  addRep(rep: LiveBeatRep): LiveBeatJudgement;
  /** What addRep would say for a rep still in progress, without counting it. For on-the-beat feedback. */
  preview(rep: Pick<LiveBeatRep, "anchorMs" | "trackingQuality">): LiveBeatJudgement;
  addRejection(rejection: LiveBeatRejection): void;
  addTrackingInterruption(): void;
  /** Marks every target whose window ended before nowMs and has no rep as missed. Returns how many were newly missed. */
  closeUpTo(nowMs: number): number;
  readonly streak: number;
  readonly lastJudgement: LiveBeatJudgement | null;
  records(): readonly LiveBeatRepRecord[];
  results(extra: { clockDriftMs: number; pauses: number; endedEarly: boolean }): LiveBeatResults;
};

export function timingCreditForDeviation(deviationMs: number, beatIntervalMs: number): number {
  const window = beatIntervalMs * PLYOMETRIC_ONSET_WINDOW_FRACTION;
  const decay = beatIntervalMs * PLYOMETRIC_ONSET_DECAY_FRACTION;
  const distance = Math.abs(deviationMs);
  if (distance <= window) return 100;
  return Math.max(0, Math.round((100 - ((distance - window) / decay) * 100) * 10) / 10);
}

export function timingCallForDeviation(deviationMs: number, beatIntervalMs: number): LiveBeatTimingCall {
  const window = beatIntervalMs * PLYOMETRIC_ONSET_WINDOW_FRACTION;
  if (Math.abs(deviationMs) <= window) return "on_time";
  return deviationMs < 0 ? "early" : "late";
}

const mean = (values: readonly number[]) =>
  values.length === 0 ? null : Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;

function spread(values: readonly number[]): number | null {
  if (values.length < 3) return null;
  const m = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - m) ** 2, 0) / (values.length - 1);
  return Math.round(Math.sqrt(variance) * 10) / 10;
}

export function createLiveBeatJudge(options: {
  movement: LiveBeatMovementId;
  bpm: number;
  beatIntervalMs: number;
  targetIntervalMs: number;
  /** The clock's target beats; read live, so targets scheduled later count too. */
  targets: () => readonly LiveBeatTarget[];
  /** Subtracted from each anchor before timing. 0 unless a measured value is given. */
  cameraDelayMs?: number;
}): LiveBeatJudge {
  const half = options.targetIntervalMs / 2;
  const delay = options.cameraDelayMs ?? 0;
  const claimed = new Set<number>();
  const missed = new Set<number>();
  const recordsList: LiveBeatRepRecord[] = [];
  const rejected = { partial: 0, duplicate: 0, sameSide: 0, lowTracking: 0, offGrid: 0, trackingLost: 0 };
  let interruptions = 0;
  let streak = 0;
  let bestStreak = 0;
  let last: LiveBeatJudgement | null = null;
  let closedUpTo = Number.NEGATIVE_INFINITY;

  function nearest(atMs: number): LiveBeatTarget | null {
    let best: LiveBeatTarget | null = null;
    for (const target of options.targets()) {
      const distance = Math.abs(atMs - target.performanceMs);
      if (distance > half) continue;
      if (!best || distance < Math.abs(atMs - best.performanceMs)) best = target;
    }
    return best;
  }

  return {
    get streak() {
      return streak;
    },
    get lastJudgement() {
      return last;
    },
    preview(rep) {
      const at = rep.anchorMs - delay;
      const target = nearest(at);
      if (!target) return { kind: "unscored", reason: "off_grid" };
      if (claimed.has(target.beatNumber) || missed.has(target.beatNumber)) return { kind: "unscored", reason: "duplicate" };
      if (rep.trackingQuality !== "good") return { kind: "unscored", reason: "low_tracking" };
      const deviationMs = Math.round((at - target.performanceMs) * 10) / 10;
      const call = timingCallForDeviation(deviationMs, options.beatIntervalMs);
      return {
        kind: "scored",
        call,
        deviationMs,
        accuracy: timingCreditForDeviation(deviationMs, options.beatIntervalMs),
        beatNumber: target.beatNumber,
        streak: call === "on_time" ? streak + 1 : 0,
      };
    },
    addRep(rep) {
      const at = rep.anchorMs - delay;
      const target = nearest(at);
      let judgement: LiveBeatJudgement;
      if (!target) {
        rejected.offGrid += 1;
        judgement = { kind: "unscored", reason: "off_grid" };
        recordsList.push({ rep, judgement });
        last = judgement;
        return judgement;
      }
      if (claimed.has(target.beatNumber) || missed.has(target.beatNumber)) {
        rejected.duplicate += 1;
        judgement = { kind: "unscored", reason: "duplicate" };
      } else if (rep.trackingQuality !== "good") {
        // The beat is used up, so a shaky rep can't be followed by a second try.
        claimed.add(target.beatNumber);
        rejected.lowTracking += 1;
        judgement = { kind: "unscored", reason: "low_tracking" };
      } else {
        claimed.add(target.beatNumber);
        const deviationMs = Math.round((at - target.performanceMs) * 10) / 10;
        const call = timingCallForDeviation(deviationMs, options.beatIntervalMs);
        streak = call === "on_time" ? streak + 1 : 0;
        bestStreak = Math.max(bestStreak, streak);
        judgement = {
          kind: "scored",
          call,
          deviationMs,
          accuracy: timingCreditForDeviation(deviationMs, options.beatIntervalMs),
          beatNumber: target.beatNumber,
          streak,
        };
      }
      recordsList.push({ rep, judgement });
      last = judgement;
      return judgement;
    },
    addRejection(rejection) {
      if (rejection.reason === "partial") rejected.partial += 1;
      else if (rejection.reason === "duplicate") rejected.duplicate += 1;
      else if (rejection.reason === "same_side") rejected.sameSide += 1;
      else rejected.trackingLost += 1;
    },
    addTrackingInterruption() {
      interruptions += 1;
    },
    closeUpTo(nowMs) {
      if (nowMs <= closedUpTo) return 0;
      closedUpTo = nowMs;
      let newly = 0;
      for (const target of options.targets()) {
        if (target.performanceMs + half >= nowMs) continue;
        if (claimed.has(target.beatNumber) || missed.has(target.beatNumber)) continue;
        missed.add(target.beatNumber);
        newly += 1;
      }
      if (newly > 0) streak = 0;
      return newly;
    },
    records: () => recordsList,
    results(extra) {
      const scored = recordsList.flatMap((r) => (r.judgement.kind === "scored" ? [{ rep: r.rep, j: r.judgement }] : []));
      const deviations = scored.map((s) => s.j.deviationMs);
      const early = scored.filter((s) => s.j.call === "early").map((s) => Math.abs(s.j.deviationMs));
      const late = scored.filter((s) => s.j.call === "late").map((s) => s.j.deviationMs);
      const completed = recordsList.filter((r) => !(r.judgement.kind === "unscored" && r.judgement.reason === "off_grid"));
      return {
        version: LIVE_BEAT_JUDGE_VERSION,
        movement: options.movement,
        bpm: options.bpm,
        completedReps: completed.length,
        scoredReps: scored.length,
        onTime: scored.filter((s) => s.j.call === "on_time").length,
        early: early.length,
        late: late.length,
        timingAccuracy: mean(scored.map((s) => s.j.accuracy)),
        meanAbsDeviationMs: mean(deviations.map(Math.abs)),
        meanSignedDeviationMs: mean(deviations),
        meanEarlyMs: mean(early),
        meanLateMs: mean(late),
        bestStreak,
        missedBeats: missed.size,
        targetBeats: options.targets().length,
        repPaceSpreadMs: spread(completed.map((r) => r.rep.completedAtMs - r.rep.anchorMs)),
        rejected: { ...rejected },
        trackingInterruptions: interruptions,
        clockDriftMs: extra.clockDriftMs,
        pauses: extra.pauses,
        endedEarly: extra.endedEarly,
        estimate: true,
      };
    },
  };
}
