/**
 * Sound level only (loudness-v1): the owner's Step 7 pick on 2026-12-28.
 *
 * This file turns a stream of loudness numbers into "a loud sound started
 * here". It never sees words, never keeps audio, and has no way to open the
 * microphone. A level source is anything that calls back with one number per
 * frame. Today the only source is the fake one below, used by tests and the
 * preview voice lab. A real microphone source is deliberately not written
 * yet: it waits for the owner's review of this drill, a permission header
 * change and LIVE_MICROPHONE_APPROVED, all listed in
 * docs/camera/voice-commands.md.
 *
 * What a real source may pass in: the level of one short frame, worked out on
 * the phone and thrown away straight after. No samples, no recording, nothing
 * uploaded.
 *
 * Timing is an estimate. Phones add their own audio delay before the page
 * sees a frame, and it is never subtracted, so times are labelled
 * "sound-level-estimated" and are not reaction times.
 *
 * The same file lives in both apps (GameSpeed src/input/soundLevel.ts, Vanta src/lib/voice/sound-level.ts). Keep them identical.
 */

export const LOUDNESS_VERSION = "loudness-v1";

/** Quietest level reported, so silence is a number and not minus infinity. */
export const LEVEL_FLOOR_DBFS = -100;

/** One frame from a level source. */
export type LevelFrame = {
  /** Milliseconds on the page clock (performance.now). */
  atMs: number;
  /** Loudness of the frame in dBFS: 0 is the loudest, more negative is quieter. */
  dbfs: number;
};

/** Root mean square of one frame of samples in the -1 to 1 range. */
export function rmsOf(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const value = samples[i]!;
    sum += value * value;
  }
  return Math.sqrt(sum / samples.length);
}

export function dbfsOf(rms: number): number {
  if (!(rms > 0)) return LEVEL_FLOOR_DBFS;
  return Math.max(LEVEL_FLOOR_DBFS, Math.min(0, 20 * Math.log10(rms)));
}

/**
 * Product rules for the drill, not measurements of people. Each one needs a
 * phone test and the owner's sign-off before live use.
 */
export type LoudnessRules = {
  /** How far above the room's level a sound must rise to count. */
  marginDb: number;
  /** How long it must stay up, so a click or a bump does not count. */
  holdMs: number;
  /** After a sound ends, how long before another can start. */
  refractoryMs: number;
  /** A room louder than this is too noisy to play in. */
  maxRoomDbfs: number;
  /** Quiet listening needed to learn the room level. */
  calibrationMs: number;
};

export const PROPOSED_LOUDNESS_RULES: LoudnessRules = {
  marginDb: 15,
  holdMs: 40,
  refractoryMs: 300,
  maxRoomDbfs: -30,
  calibrationMs: 1_500,
};

export type RoomCalibration =
  | { status: "ready"; roomDbfs: number; thresholdDbfs: number }
  | { status: "too_noisy"; roomDbfs: number }
  | { status: "not_enough"; heardMs: number };

/** Room level is the median frame level while the player stays quiet. */
export function calibrateRoom(frames: readonly LevelFrame[], rules: LoudnessRules = PROPOSED_LOUDNESS_RULES): RoomCalibration {
  if (frames.length < 2) return { status: "not_enough", heardMs: 0 };
  const heardMs = frames[frames.length - 1]!.atMs - frames[0]!.atMs;
  if (heardMs < rules.calibrationMs) return { status: "not_enough", heardMs };
  const sorted = frames.map(frame => frame.dbfs).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const roomDbfs = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  if (roomDbfs > rules.maxRoomDbfs) return { status: "too_noisy", roomDbfs };
  return { status: "ready", roomDbfs, thresholdDbfs: Math.min(0, roomDbfs + rules.marginDb) };
}

export type SoundOnset = { startedAtMs: number; peakDbfs: number };

/**
 * Finds where loud sounds start. The start is the first frame above the
 * threshold, once the sound has stayed up for holdMs.
 */
export function createOnsetDetector(thresholdDbfs: number, rules: LoudnessRules = PROPOSED_LOUDNESS_RULES) {
  let candidateAt: number | null = null;
  let peak = LEVEL_FLOOR_DBFS;
  let inSound = false;
  let lastEndAt = Number.NEGATIVE_INFINITY;

  return {
    /** Feed one frame; returns an onset the moment one is confirmed. */
    push(frame: LevelFrame): SoundOnset | null {
      const loud = frame.dbfs >= thresholdDbfs;
      if (inSound) {
        if (!loud) {
          inSound = false;
          lastEndAt = frame.atMs;
        }
        return null;
      }
      if (!loud) {
        candidateAt = null;
        peak = LEVEL_FLOOR_DBFS;
        return null;
      }
      if (candidateAt == null) {
        if (frame.atMs - lastEndAt < rules.refractoryMs) return null;
        candidateAt = frame.atMs;
      }
      peak = Math.max(peak, frame.dbfs);
      if (frame.atMs - candidateAt >= rules.holdMs) {
        inSound = true;
        const onset = { startedAtMs: candidateAt, peakDbfs: peak };
        candidateAt = null;
        return onset;
      }
      return null;
    },
  };
}

/* ---------- level sources ---------- */

export type LevelSource = {
  start(onFrame: (frame: LevelFrame) => void): void;
  stop(): void;
  readonly kind: "fake";
};

/** A scripted step: hold this level for this long. */
export type FakeLevelStep = { dbfs: number; forMs: number };

/**
 * Plays scripted levels, one frame per frameMs, on a clock you give it. Used
 * by tests and the voice lab; it never touches the microphone.
 */
export function createFakeLevelSource(
  steps: readonly FakeLevelStep[],
  options: { startAtMs?: number; frameMs?: number } = {},
): LevelSource & { frames(): LevelFrame[] } {
  const frameMs = options.frameMs ?? 20;
  const startAt = options.startAtMs ?? 0;
  const frames: LevelFrame[] = [];
  let t = startAt;
  for (const step of steps) {
    const end = t + step.forMs;
    for (; t < end; t += frameMs) frames.push({ atMs: t, dbfs: step.dbfs });
  }
  let stopped = false;
  return {
    kind: "fake",
    frames: () => frames.slice(),
    start(onFrame) {
      stopped = false;
      for (const frame of frames) {
        if (stopped) break;
        onFrame(frame);
      }
    },
    stop() {
      stopped = true;
    },
  };
}

/* ---------- Shout on Cue drill ---------- */

export const SHOUT_CUE_VERSION = "shout-cue-v1";

/** Reuses the Call It numbers already in the app; not new thresholds. */
export const SHOUT_CUE_RULES = { responseWindowMs: 3_000, minPlausibleMs: 150 } as const;

export type ShoutOutcome =
  | { status: "hit"; elapsedMs: number; peakDbfs: number }
  | { status: "early"; elapsedMs: number }
  | { status: "missed" };

/**
 * Judges one round from the cue time and the onsets heard. A sound before
 * the cue, or too soon after it to be an answer, is early. The first onset
 * inside the window is the answer.
 */
export function judgeShoutRound(cueAtMs: number, onsets: readonly SoundOnset[]): ShoutOutcome {
  for (const onset of onsets) {
    const elapsedMs = onset.startedAtMs - cueAtMs;
    if (elapsedMs < SHOUT_CUE_RULES.minPlausibleMs) {
      // Sounds well before the cue (more than a window back) are room noise
      // from an earlier moment, not a jump start.
      if (elapsedMs > -SHOUT_CUE_RULES.responseWindowMs) return { status: "early", elapsedMs };
      continue;
    }
    if (elapsedMs <= SHOUT_CUE_RULES.responseWindowMs) {
      return { status: "hit", elapsedMs, peakDbfs: onset.peakDbfs };
    }
    break;
  }
  return { status: "missed" };
}

export type ShoutSummary = {
  version: typeof SHOUT_CUE_VERSION;
  rounds: number;
  hits: number;
  early: number;
  missed: number;
  /** Median of hits; null with fewer than three. */
  medianMs: number | null;
  label: "sound-level-estimated";
};

export function summarizeShout(outcomes: readonly ShoutOutcome[]): ShoutSummary {
  const hits = outcomes.flatMap(outcome => (outcome.status === "hit" ? [outcome.elapsedMs] : []));
  const sorted = [...hits].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const medianMs =
    sorted.length < 3 ? null : sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
  return {
    version: SHOUT_CUE_VERSION,
    rounds: outcomes.length,
    hits: hits.length,
    early: outcomes.filter(outcome => outcome.status === "early").length,
    missed: outcomes.filter(outcome => outcome.status === "missed").length,
    medianMs,
    label: "sound-level-estimated",
  };
}
