export type MetronomeSubdivision = "1/1" | "1/2" | "1/4" | "1/8";

export type MetronomeMovementPhase =
  | "full_rep"
  | "eccentric"
  | "concentric"
  | "isometric"
  | "plyometric";

export type MetronomeSettings = {
  bpm: number;
  subdivision: MetronomeSubdivision;
  beatsPerRep: number;
  movementPhase: MetronomeMovementPhase;
};

export type BeatGrid = {
  bpm: number;
  beatIntervalMs: number;
  subdivisionIntervalMs: number;
  beatsPerRep: number;
  targetRepDurationMs: number;
};

const BPM_MIN = 20;
const BPM_MAX = 240;
const BPM_FALLBACK = 60;

const BEATS_PER_REP_MIN = 1;
const BEATS_PER_REP_MAX = 16;

function subdivisionFactor(subdivision: MetronomeSubdivision): number {
  switch (subdivision) {
    case "1/1":
      return 1;
    case "1/2":
      return 2;
    case "1/4":
      return 4;
    case "1/8":
      return 8;
    default:
      return 1;
  }
}

/**
 * Clamps BPM to the valid range (20–240) and falls back to 60 for invalid input.
 * Aligns with the sanitizeBpm logic in challenge-attempts.ts.
 */
export function sanitizeMetronomeBpm(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return BPM_FALLBACK;
  }
  const clamped = Math.min(Math.max(value, BPM_MIN), BPM_MAX);
  return Math.round(clamped * 10) / 10;
}

/**
 * Clamps beats-per-rep to 1–16. Falls back to 1 for invalid input.
 */
export function sanitizeBeatsPerRep(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1) {
    return 1;
  }
  return Math.round(Math.min(Math.max(value, BEATS_PER_REP_MIN), BEATS_PER_REP_MAX));
}

/**
 * Validates a subdivision string. Falls back to "1/1" for unknown values.
 */
export function sanitizeSubdivision(value: unknown): MetronomeSubdivision {
  if (value === "1/1" || value === "1/2" || value === "1/4" || value === "1/8") {
    return value;
  }
  return "1/1";
}

/**
 * Validates a movement phase string. Falls back to "full_rep" for unknown values.
 */
export function sanitizeMovementPhase(value: unknown): MetronomeMovementPhase {
  if (
    value === "full_rep" ||
    value === "eccentric" ||
    value === "concentric" ||
    value === "isometric" ||
    value === "plyometric"
  ) {
    return value;
  }
  return "full_rep";
}

/**
 * Builds a deterministic BeatGrid from MetronomeSettings.
 *
 * beatIntervalMs = 60000 / bpm
 * subdivisionIntervalMs = beatIntervalMs / subdivisionFactor
 * targetRepDurationMs = beatIntervalMs * beatsPerRep
 *
 * All numeric results are rounded to one decimal place.
 */
export function buildBeatGrid(settings: MetronomeSettings): BeatGrid {
  const bpm = sanitizeMetronomeBpm(settings.bpm);
  const beatsPerRep = sanitizeBeatsPerRep(settings.beatsPerRep);
  const factor = subdivisionFactor(sanitizeSubdivision(settings.subdivision));

  const beatIntervalMs = Math.round((60000 / bpm) * 10) / 10;
  const subdivisionIntervalMs = Math.round((beatIntervalMs / factor) * 10) / 10;
  const targetRepDurationMs = Math.round(beatIntervalMs * beatsPerRep * 10) / 10;

  return {
    bpm,
    beatIntervalMs,
    subdivisionIntervalMs,
    beatsPerRep,
    targetRepDurationMs,
  };
}

/**
 * Returns the zero-based beat index for a given elapsed time and beat grid.
 * Beats are counted in terms of subdivisions so every tick increments the index.
 */
export function getBeatIndex(elapsedMs: number, grid: BeatGrid): number {
  if (elapsedMs < 0 || !Number.isFinite(elapsedMs)) return 0;
  if (grid.subdivisionIntervalMs <= 0) return 0;
  return Math.floor(elapsedMs / grid.subdivisionIntervalMs);
}

/**
 * Returns the zero-based rep index for a given elapsed time and beat grid.
 * A rep is completed every beatsPerRep full beats.
 */
export function getRepIndex(elapsedMs: number, grid: BeatGrid): number {
  if (elapsedMs < 0 || !Number.isFinite(elapsedMs)) return 0;
  if (grid.targetRepDurationMs <= 0) return 0;
  return Math.floor(elapsedMs / grid.targetRepDurationMs);
}

/**
 * Returns whether the given elapsed time lands on a subdivision boundary
 * within a given tolerance window (default 30 ms).
 */
export function isOnBeat(
  elapsedMs: number,
  grid: BeatGrid,
  toleranceMs = 30
): boolean {
  if (!Number.isFinite(elapsedMs) || grid.subdivisionIntervalMs <= 0) return false;
  const offset = elapsedMs % grid.subdivisionIntervalMs;
  return offset <= toleranceMs || offset >= grid.subdivisionIntervalMs - toleranceMs;
}
