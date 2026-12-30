import { effectiveBeatIntervalMs } from "@/lib/game/beat-sync";

/**
 * Live Beat clock: the click track's beats on the same clock as the camera.
 *
 * The click track is scheduled in audio time (AudioContext seconds). The
 * movement engine stamps reps in monotonic time (performance.now ms). The two
 * are tied together by a clock sample: one audio time and the monotonic time
 * at which that audio sample reaches the speaker. Every beat's monotonic time
 * comes from the newest sample, taken just before the beat is scheduled, so
 * slow drift between the two clocks can't build up over a set.
 *
 * A BPM alone never sets where the beats fall. The beats are the clicks this
 * clock schedules itself, so their phase is known exactly. Songs are not
 * played or aligned: a track's BPM can choose the tempo, but the click is the
 * timing source.
 */

export const LIVE_BEAT_CLOCK_VERSION = "live-beat-clock-v1";

/** One audio time and the monotonic time it is heard. */
export type AudioClockSample = {
  contextTimeS: number;
  performanceTimeMs: number;
};

export type AudioClockLike = {
  currentTime: number;
  baseLatency?: number;
  outputLatency?: number;
  getOutputTimestamp?: () => { contextTime?: number; performanceTime?: number };
};

/**
 * Reads a clock sample. getOutputTimestamp gives the pair for the sample being
 * heard now. Without it, the sample being written now is heard after the
 * reported output latency.
 */
export function readAudioClockSample(context: AudioClockLike, nowMs: number): AudioClockSample {
  const stamp = context.getOutputTimestamp?.();
  if (
    stamp &&
    typeof stamp.contextTime === "number" &&
    typeof stamp.performanceTime === "number" &&
    Number.isFinite(stamp.contextTime) &&
    Number.isFinite(stamp.performanceTime) &&
    stamp.performanceTime > 0
  ) {
    return { contextTimeS: stamp.contextTime, performanceTimeMs: stamp.performanceTime };
  }
  const latencyS = (context.outputLatency || 0) + (context.baseLatency || 0);
  return { contextTimeS: context.currentTime, performanceTimeMs: nowMs + latencyS * 1000 };
}

/** Monotonic time (ms) at which audio time t is heard, by a clock sample. */
export function audioTimeToPerformanceMs(audioTimeS: number, sample: AudioClockSample): number {
  return sample.performanceTimeMs + (audioTimeS - sample.contextTimeS) * 1000;
}

/** Offset between the two clocks; its change over time is the drift. */
export function clockOffsetMs(sample: AudioClockSample): number {
  return sample.performanceTimeMs - sample.contextTimeS * 1000;
}

export type LiveBeatTickKind = "count_in" | "beat" | "sub";

export type LiveBeatTick = {
  id: number;
  kind: LiveBeatTickKind;
  /** Audio time the click starts. */
  audioTimeS: number;
  /** Monotonic time the click is heard. */
  performanceMs: number;
  /** Scored beat number from the start of the set (0, 1, 2 …), or null for count-in and subdivision ticks. */
  beatNumber: number | null;
  /** True when a rep is expected on this beat. */
  target: boolean;
  /** First beat of a bar of four, for a stronger click. */
  accent: boolean;
  segment: number;
};

export type LiveBeatTarget = {
  beatNumber: number;
  performanceMs: number;
  segment: number;
};

export type LiveBeatTimelineOptions = {
  bpm: number;
  /** Count-in clicks before scoring starts, and again after each resume. */
  countInBeats: number;
  /** Scored beats in the set (pauses don't use any up). */
  scoredBeats: number;
  /** A rep on every beat (1) or every other beat (2). */
  targetEveryBeats?: 1 | 2;
  /** Extra clicks between beats: none (1) or one halfway (2). Never targets. */
  subdivision?: 1 | 2;
};

export type LiveBeatTimeline = {
  readonly beatIntervalMs: number;
  /** Time between target beats. */
  readonly targetIntervalMs: number;
  /** Starts a segment: the first count-in click plays at audioTimeS. */
  start(audioTimeS: number): void;
  /** Ticks to schedule with audio time before untilAudioS, each placed by the sample. */
  pull(untilAudioS: number, sample: AudioClockSample): LiveBeatTick[];
  /** Pauses at audioTimeS. Returns the ids of ticks already scheduled after it, to cancel. */
  pause(audioTimeS: number): number[];
  /** Resumes with a new count-in starting at audioTimeS. Beat numbers carry on. */
  resume(audioTimeS: number): void;
  readonly running: boolean;
  /** Target beats scheduled so far, in order. Beats cancelled by a pause are removed. */
  targets(): readonly LiveBeatTarget[];
  /** Monotonic time after the last scored beat, once every scored beat is scheduled. */
  endsAtMs(): number | null;
  /** Monotonic ranges in which reps are scored: from half a target interval before a segment's first target to half after its last. */
  scoringRanges(): readonly { fromMs: number; toMs: number; segment: number }[];
  /** Largest change in the clock offset seen since start, in ms. */
  maxDriftMs(): number;
  segments(): number;
};

/**
 * The click track's schedule. Pure: no audio calls, so it runs the same in a
 * test with a made-up clock as in the browser.
 */
export function createLiveBeatTimeline(options: LiveBeatTimelineOptions): LiveBeatTimeline {
  const beatIntervalMs = effectiveBeatIntervalMs(options.bpm);
  const beatS = beatIntervalMs / 1000;
  const targetEvery = options.targetEveryBeats ?? 1;
  const subdivision = options.subdivision ?? 1;
  const countIn = Math.max(0, Math.round(options.countInBeats));
  const totalScored = Math.max(1, Math.round(options.scoredBeats));

  let running = false;
  let segment = -1;
  /** Audio time of the segment's first count-in click. */
  let segmentStartS = 0;
  /** Scored beats placed before this segment. */
  let scoredBefore = 0;
  /** Next whole-beat slot in this segment (count-in slots first). */
  let nextSlot = 0;
  let nextId = 1;
  let firstOffset: number | null = null;
  let maxDrift = 0;
  const scheduled: LiveBeatTick[] = [];
  const targetList: LiveBeatTarget[] = [];
  let lastScoredPerfMs: number | null = null;

  const scoredPlaced = () => scoredBefore + Math.max(0, nextSlot - countIn);

  function place(audioTimeS: number, sample: AudioClockSample, fields: Omit<LiveBeatTick, "id" | "audioTimeS" | "performanceMs" | "segment">) {
    const tick: LiveBeatTick = {
      id: nextId++,
      audioTimeS,
      performanceMs: audioTimeToPerformanceMs(audioTimeS, sample),
      segment,
      ...fields,
    };
    scheduled.push(tick);
    return tick;
  }

  return {
    beatIntervalMs,
    targetIntervalMs: beatIntervalMs * targetEvery,
    get running() {
      return running;
    },
    start(audioTimeS) {
      segment = 0;
      segmentStartS = audioTimeS;
      scoredBefore = 0;
      nextSlot = 0;
      running = true;
      firstOffset = null;
      maxDrift = 0;
      scheduled.length = 0;
      targetList.length = 0;
      lastScoredPerfMs = null;
    },
    pull(untilAudioS, sample) {
      if (!running) return [];
      const offset = clockOffsetMs(sample);
      firstOffset ??= offset;
      maxDrift = Math.max(maxDrift, Math.abs(offset - firstOffset));
      const out: LiveBeatTick[] = [];
      while (scoredPlaced() < totalScored) {
        const slotS = segmentStartS + nextSlot * beatS;
        if (slotS >= untilAudioS) break;
        const inCountIn = nextSlot < countIn;
        if (inCountIn) {
          out.push(place(slotS, sample, { kind: "count_in", beatNumber: null, target: false, accent: nextSlot === 0 }));
        } else {
          const beatNumber = scoredPlaced();
          const target = beatNumber % targetEvery === 0;
          const tick = place(slotS, sample, { kind: "beat", beatNumber, target, accent: beatNumber % 4 === 0 });
          out.push(tick);
          lastScoredPerfMs = tick.performanceMs;
          if (target) targetList.push({ beatNumber, performanceMs: tick.performanceMs, segment });
        }
        // A halfway click between beats, never on the count-in and never after the last beat.
        if (subdivision === 2 && !inCountIn && scoredPlaced() + 1 < totalScored) {
          const subS = slotS + beatS / 2;
          out.push(place(subS, sample, { kind: "sub", beatNumber: null, target: false, accent: false }));
        }
        nextSlot += 1;
      }
      return out;
    },
    pause(audioTimeS) {
      if (!running) return [];
      running = false;
      const cancelled = scheduled.filter((tick) => tick.audioTimeS >= audioTimeS);
      const cancelledIds = new Set(cancelled.map((tick) => tick.id));
      for (let i = scheduled.length - 1; i >= 0; i -= 1) {
        if (cancelledIds.has(scheduled[i]!.id)) scheduled.splice(i, 1);
      }
      // Beats that never played are given back to the set.
      const keptScored = scheduled.filter((tick) => tick.kind === "beat").length;
      scoredBefore = keptScored;
      nextSlot = 0;
      for (let i = targetList.length - 1; i >= 0; i -= 1) {
        if (targetList[i]!.beatNumber >= keptScored) targetList.splice(i, 1);
      }
      const lastBeat = [...scheduled].reverse().find((tick) => tick.kind === "beat");
      lastScoredPerfMs = lastBeat?.performanceMs ?? null;
      return [...cancelledIds];
    },
    resume(audioTimeS) {
      if (running || segment < 0) return;
      segment += 1;
      segmentStartS = audioTimeS;
      nextSlot = 0;
      running = true;
    },
    targets: () => targetList,
    endsAtMs() {
      if (scoredPlaced() < totalScored || lastScoredPerfMs == null) return null;
      return lastScoredPerfMs + (beatIntervalMs * targetEvery) / 2;
    },
    scoringRanges() {
      const half = (beatIntervalMs * targetEvery) / 2;
      const ranges = new Map<number, { fromMs: number; toMs: number; segment: number }>();
      for (const target of targetList) {
        const range = ranges.get(target.segment);
        if (!range) ranges.set(target.segment, { fromMs: target.performanceMs - half, toMs: target.performanceMs + half, segment: target.segment });
        else range.toMs = target.performanceMs + half;
      }
      return [...ranges.values()];
    },
    maxDriftMs: () => Math.round(maxDrift * 10) / 10,
    segments: () => segment + 1,
  };
}
