/**
 * Lift-to-beat timing: pure functions for beat grids, phase windows, and accuracy.
 * No Spotify or audio APIs — works with manually entered BPM and wall-clock timestamps.
 */

export type BeatSyncMovementType = "concentric" | "eccentric" | "isometric" | "plyometric";

/** Metronome "full_rep" uses a forgiving window across almost the entire beat span. */
export type BeatSyncScoringMovement = BeatSyncMovementType | "full_rep";

/** Felt tempo relative to labelled BPM — scales the pulse interval used for scoring. */
export type BeatTempoRelation = "normal" | "half_time" | "double_time";

export type BeatSyncSubdivision = 1 | 2 | 4 | 8;

export type BeatSyncConfig = {
  bpm: number;
  /** Wall-clock epoch ms marking beat index 0 (e.g. metronome / track start). */
  startTimestampMs: number;
  movementType: BeatSyncScoringMovement;
  /** Calibration: positive delays the beat grid (song feels late → increase offset). Applied as Δ to startTimestampMs when computing elapsed. */
  offsetMs?: number;
  subdivisionsPerBeat?: BeatSyncSubdivision;
  tempoRelation?: BeatTempoRelation;
};

export type BeatSyncSnapshot = {
  beat_interval_ms: number;
  /** beat_interval_ms / subdivisionsPerBeat when subdivision is configured; otherwise equals beat_interval_ms. */
  subdivision_interval_ms: number;
  /** Quarter-note beat index from origin (floor). May be negative before the session start. */
  current_beat_index: number;
  /** Next quarter-note boundary strictly after `atTimestampMs`. */
  next_beat_timestamp: number;
  /** Recommended movement window within the beat that contains `atTimestampMs` (absolute epoch ms). */
  phase_window_start: number;
  phase_window_end: number;
  /** How well `atTimestampMs` sits inside that phase window, 0–100. */
  timing_accuracy_score: number;
};

const BPM_MIN = 20;
const BPM_MAX = 240;

function clampBpm(bpm: number): number {
  if (typeof bpm !== "number" || !Number.isFinite(bpm) || bpm <= 0) return 60;
  return Math.min(Math.max(bpm, BPM_MIN), BPM_MAX);
}

function roundMs(value: number): number {
  return Math.round(value * 10) / 10;
}

export function sanitizeBeatSyncSubdivision(value: unknown): BeatSyncSubdivision {
  const n =
    typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 1;
  if (n === 1 || n === 2 || n === 4 || n === 8) return n;
  return 1;
}

/** Maps metronome UI labels (`1/1`, …) to subdivisions per quarter-note beat (1–8). */
export function subdivisionsPerBeatFromMetronomeLabel(label: unknown): BeatSyncSubdivision {
  if (label === "1/8") return 8;
  if (label === "1/4") return 4;
  if (label === "1/2") return 2;
  return 1;
}

export function sanitizeMovementType(value: unknown): BeatSyncMovementType | null {
  if (
    value === "concentric" ||
    value === "eccentric" ||
    value === "isometric" ||
    value === "plyometric"
  ) {
    return value;
  }
  return null;
}

export function sanitizeBeatSyncScoringMovement(value: unknown): BeatSyncScoringMovement | null {
  if (value === "full_rep") return "full_rep";
  return sanitizeMovementType(value);
}

export function sanitizeTempoRelation(value: unknown): BeatTempoRelation {
  if (value === "half_time" || value === "double_time") return value;
  return "normal";
}

/** Raw quarter-note interval before tempo relation scaling. */
export function baseBeatIntervalMsFromBpm(bpm: number): number {
  const safe = clampBpm(bpm);
  return roundMs(60000 / safe);
}

/**
 * Effective pulse interval after half-time / double-time.
 * - half_time → interval doubles vs nominal BPM pulse
 * - double_time → interval halves
 */
export function effectiveBeatIntervalMs(
  bpm: number,
  tempoRelation: BeatTempoRelation = "normal"
): number {
  const base = baseBeatIntervalMsFromBpm(bpm);
  switch (tempoRelation) {
    case "half_time":
      return roundMs(base * 2);
    case "double_time":
      return roundMs(base / 2);
    default:
      return base;
  }
}

export function beatSyncOriginMs(config: BeatSyncConfig): number {
  const offset =
    typeof config.offsetMs === "number" && Number.isFinite(config.offsetMs)
      ? config.offsetMs
      : 0;
  return config.startTimestampMs + offset;
}

/** Phase window expressed as fractions of one beat interval [0,1). */
function phaseFraction(movementType: BeatSyncScoringMovement): { start: number; end: number } {
  switch (movementType) {
    case "concentric":
      return { start: 0, end: 0.44 };
    case "eccentric":
      return { start: 0.44, end: 1 };
    case "isometric":
      return { start: 0.34, end: 0.66 };
    case "plyometric":
      return { start: 0.44, end: 0.56 };
    case "full_rep":
      return { start: 0.07, end: 0.93 };
    default:
      return { start: 0, end: 1 };
  }
}

function phaseWindowAbsolute(
  beatStartMs: number,
  beatIntervalMs: number,
  movementType: BeatSyncScoringMovement
): { start: number; end: number } {
  const frac = phaseFraction(movementType);
  return {
    start: beatStartMs + frac.start * beatIntervalMs,
    end: beatStartMs + frac.end * beatIntervalMs,
  };
}

/** Beat containing timestamp `ts` relative to canonical quarter-note anchors. */
function beatContaining(
  ts: number,
  originMs: number,
  beatIntervalMs: number
): { beatIndex: number; beatStartMs: number } {
  const elapsed = ts - originMs;
  if (!Number.isFinite(elapsed)) {
    return { beatIndex: 0, beatStartMs: originMs };
  }
  const beatIndex = Math.floor(elapsed / beatIntervalMs + 1e-9);
  return {
    beatIndex,
    beatStartMs: originMs + beatIndex * beatIntervalMs,
  };
}

function nextQuarterBoundary(ts: number, originMs: number, beatIntervalMs: number): number {
  const elapsed = ts - originMs;
  if (!Number.isFinite(elapsed)) return originMs;
  const i = Math.floor(elapsed / beatIntervalMs + 1e-9);
  let boundary = originMs + (i + 1) * beatIntervalMs;
  if (boundary <= ts + 1e-6) {
    boundary += beatIntervalMs;
  }
  return roundMs(boundary);
}

/** 0 inside [start,end]; decays linearly with distance beyond window (full bleed over `decayHalfWidth`). */
function scoreAgainstWindow(movementTs: number, windowStart: number, windowEnd: number, decayWidth: number): number {
  if (movementTs >= windowStart && movementTs <= windowEnd) return 100;
  const dist =
    movementTs < windowStart ? windowStart - movementTs : movementTs - windowEnd;
  if (!(decayWidth > 0) || !(dist > 0)) return dist <= 0 ? 100 : 0;
  return Math.max(0, Math.round((100 - (dist / decayWidth) * 100) * 10) / 10);
}

/**
 * Plyometric (contact) scoring credits a marker fully within this share of a
 * beat after the onset, then decays to zero over the next share. Live Beat
 * uses the same two numbers for its on-time window.
 */
export const PLYOMETRIC_ONSET_WINDOW_FRACTION = 0.08;
export const PLYOMETRIC_ONSET_DECAY_FRACTION = 0.22;

/**
 * Accuracy for a discrete movement marker (rep tap): compare against the nearest occurrence
 * of the movement-type phase window ±1 beat away.
 */
export function timingAccuracyScoreForMovementMarker(
  movementTimestampMs: number,
  cfg: BeatSyncConfig
): number {
  const originMs = beatSyncOriginMs(cfg);
  const beatLen = effectiveBeatIntervalMs(cfg.bpm, cfg.tempoRelation ?? "normal");
  const frac = phaseFraction(cfg.movementType);
  const centerFrac = Math.min(0.995, Math.max(0, (frac.start + frac.end) / 2));
  const targetCenterFrac = frac.start === 0 && frac.end >= 0.999 ? 0 : centerFrac;

  const approxIndex = Math.round((movementTimestampMs - originMs) / beatLen);
  let best = 0;
  for (const delta of [-1, 0, 1]) {
    const k = approxIndex + delta;
    const beatStartMs = originMs + k * beatLen;
    const win = phaseWindowAbsolute(beatStartMs, beatLen, cfg.movementType);
    const decayWidth = beatLen * 0.35;
    const s = scoreAgainstWindow(movementTimestampMs, win.start, win.end, decayWidth);
    if (s > best) best = s;

    // Downbeat-centric scoring for plyometric/contact — prefer tight cluster on beat onset.
    if (cfg.movementType === "plyometric") {
      const onset = beatStartMs;
      const plyDecay = beatLen * PLYOMETRIC_ONSET_DECAY_FRACTION;
      const ply = scoreAgainstWindow(
        movementTimestampMs,
        onset - 0.0001,
        onset + beatLen * PLYOMETRIC_ONSET_WINDOW_FRACTION,
        plyDecay
      );
      if (ply > best) best = ply;
    } else if (cfg.movementType === "concentric" && targetCenterFrac < 1) {
      const desired = beatStartMs + targetCenterFrac * beatLen;
      const miss = Math.abs(movementTimestampMs - desired);
      const denom = beatLen * 0.42;
      const linear = Math.max(
        0,
        Math.round((100 - (miss / denom) * 100) * 10) / 10
      );
      if (linear > best) best = linear;
    }
  }
  return Math.min(100, Math.max(0, best));
}

function phaseIdealCenterMs(
  beatStartMs: number,
  beatIntervalMs: number,
  movementType: BeatSyncScoringMovement
): number {
  const win = phaseWindowAbsolute(beatStartMs, beatIntervalMs, movementType);
  return (win.start + win.end) / 2;
}

/**
 * Mean absolute distance between each marker and its nearest plausible phase centroid (±1 beat).
 */
export function averageBeatPhaseMissMs(repTimestampsMs: number[], cfg: BeatSyncConfig): number | null {
  const stamps = repTimestampsMs.filter(
    (t): t is number => typeof t === "number" && Number.isFinite(t)
  );
  if (stamps.length === 0) return null;
  const originMs = beatSyncOriginMs(cfg);
  const beatLen = effectiveBeatIntervalMs(cfg.bpm, cfg.tempoRelation ?? "normal");
  let sum = 0;
  for (const ts of stamps) {
    const approxIndex = Math.round((ts - originMs) / beatLen);
    let best = Infinity;
    for (const delta of [-1, 0, 1]) {
      const k = approxIndex + delta;
      const beatStartMs = originMs + k * beatLen;
      const ideal = phaseIdealCenterMs(beatStartMs, beatLen, cfg.movementType);
      best = Math.min(best, Math.abs(ts - ideal));
      if (cfg.movementType === "plyometric") {
        best = Math.min(best, Math.abs(ts - beatStartMs));
      }
    }
    sum += best;
  }
  return Math.round(((sum / stamps.length) as number) * 10) / 10;
}

export function aggregateBeatSyncAccuracy(repTimestampsMs: number[], cfg: BeatSyncConfig): number {
  const stamps = repTimestampsMs.filter(
    (t): t is number => typeof t === "number" && Number.isFinite(t)
  );
  if (stamps.length === 0) return 0;
  const scores = stamps.map((t) => timingAccuracyScoreForMovementMarker(t, cfg));
  const sum = scores.reduce((a, b) => a + b, 0);
  return Math.round(((sum / scores.length) as number) * 10) / 10;
}

export function computeBeatSyncSnapshot(
  config: BeatSyncConfig,
  atTimestampMs: number
): BeatSyncSnapshot {
  const beatIntervalMs = effectiveBeatIntervalMs(config.bpm, config.tempoRelation ?? "normal");
  const originMs = beatSyncOriginMs(config);

  const { beatIndex: current_beat_index, beatStartMs } = beatContaining(
    atTimestampMs,
    originMs,
    beatIntervalMs
  );

  const { start: phase_window_start, end: phase_window_end } = phaseWindowAbsolute(
    beatStartMs,
    beatIntervalMs,
    config.movementType
  );

  const decayWidth = beatIntervalMs * 0.35;
  const timing_accuracy_score = scoreAgainstWindow(
    atTimestampMs,
    phase_window_start,
    phase_window_end,
    decayWidth
  );

  const next_beat_timestamp = nextQuarterBoundary(
    atTimestampMs,
    originMs,
    beatIntervalMs
  );

  const subdiv = sanitizeBeatSyncSubdivision(config.subdivisionsPerBeat);
  const subdivision_interval_ms = roundMs(beatIntervalMs / subdiv);

  return {
    beat_interval_ms: beatIntervalMs,
    subdivision_interval_ms,
    current_beat_index,
    next_beat_timestamp: roundMs(next_beat_timestamp),
    phase_window_start: roundMs(phase_window_start),
    phase_window_end: roundMs(phase_window_end),
    timing_accuracy_score: Math.min(100, Math.max(0, timing_accuracy_score)),
  };
}

/** First rep aligns to midpoint of canonical phase window — useful when recording start anchor is unavailable. */
export function inferBeatSyncStartFromFirstRep(
  firstRepTimestampMs: number,
  movementType: BeatSyncScoringMovement,
  beatIntervalMs: number
): number {
  const frac = phaseFraction(movementType);
  const centerFrac = (frac.start + frac.end) / 2;
  return firstRepTimestampMs - centerFrac * beatIntervalMs;
}
