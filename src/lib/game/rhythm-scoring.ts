export type RhythmSource =
  | "pose"
  | "velocity"
  | "heuristic"
  | "demo"
  | "unavailable";

export type RhythmScoringInput = {
  targetBpm: number;
  repTimestampsMs?: number[];
  repDurationsMs?: number[];
  movementScore?: number | null;
  confidence?: number;
  source?: RhythmSource;
};

export type RhythmScore = {
  justLiftScore: number | null;
  rhythmScore: number | null;
  tempoAccuracy: number | null;
  targetBpm: number;
  detectedRepCount: number;
  avgRepDurationMs: number | null;
  targetRepDurationMs: number;
  timingMissMs: number | null;
  source: RhythmSource;
  confidence: number;
  warning?: string | null;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function round(value: number, precision = 1): number {
  const p = 10 ** precision;
  return Math.round(value * p) / p;
}

function isFinitePositiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function sanitizeDurations(input: number[] | undefined): number[] {
  if (!Array.isArray(input)) return [];
  return input.filter((value) => isFinitePositiveNumber(value));
}

function toDurationsFromTimestamps(timestamps: number[] | undefined): number[] {
  if (!Array.isArray(timestamps)) return [];
  const valid = timestamps.filter(
    (value): value is number => typeof value === "number" && Number.isFinite(value)
  );
  if (valid.length < 2) return [];

  const durations: number[] = [];
  for (let index = 1; index < valid.length; index += 1) {
    const diff = valid[index] - valid[index - 1];
    if (diff > 0) {
      durations.push(diff);
    }
  }
  return durations;
}

function defaultConfidenceForSource(source: RhythmSource): number {
  switch (source) {
    case "pose":
      return 0.82;
    case "velocity":
      return 0.78;
    case "heuristic":
      return 0.6;
    case "demo":
      return 0.45;
    case "unavailable":
      return 0;
    default:
      return 0;
  }
}

function inferSource(explicitSource: RhythmSource | undefined, hasTiming: boolean): RhythmSource {
  if (explicitSource) return explicitSource;
  return hasTiming ? "heuristic" : "unavailable";
}

function normalizeMovementScore(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return clamp(value, 0, 100);
}

function buildWarning(source: RhythmSource, hasTiming: boolean): string | null {
  if (!hasTiming) {
    return "Rep timing data unavailable; rhythm score is hidden to avoid false precision.";
  }
  if (source === "demo") {
    return "Demo rhythm estimate only; use for walkthroughs, not athlete benchmarking.";
  }
  if (source === "heuristic") {
    return "Heuristic timing estimate; validate against higher-fidelity motion data when available.";
  }
  if (source === "unavailable") {
    return "Rhythm source is unavailable for this rep set.";
  }
  return null;
}

const BPM_MIN = 20;
const BPM_MAX = 240;
const BPM_FALLBACK = 60;

export function computeRhythmScore(input: RhythmScoringInput): RhythmScore {
  const safeTargetBpm = isFinitePositiveNumber(input.targetBpm)
    ? clamp(input.targetBpm, BPM_MIN, BPM_MAX)
    : BPM_FALLBACK;
  const targetRepDurationMs = 60000 / safeTargetBpm;

  const explicitDurations = sanitizeDurations(input.repDurationsMs);
  const timestampDurations =
    explicitDurations.length > 0 ? [] : toDurationsFromTimestamps(input.repTimestampsMs);
  const durations = explicitDurations.length > 0 ? explicitDurations : timestampDurations;
  const hasTiming = durations.length > 0;

  const source = inferSource(input.source, hasTiming);
  const confidence = clamp(
    typeof input.confidence === "number" && Number.isFinite(input.confidence)
      ? input.confidence
      : defaultConfidenceForSource(source),
    0,
    1
  );

  const detectedRepCount =
    explicitDurations.length > 0
      ? explicitDurations.length
      : Array.isArray(input.repTimestampsMs)
        ? input.repTimestampsMs.filter(
            (value): value is number => typeof value === "number" && Number.isFinite(value)
          ).length
        : 0;

  if (!hasTiming) {
    return {
      justLiftScore: null,
      rhythmScore: null,
      tempoAccuracy: null,
      targetBpm: round(safeTargetBpm, 1),
      detectedRepCount,
      avgRepDurationMs: null,
      targetRepDurationMs: round(targetRepDurationMs, 1),
      timingMissMs: null,
      source: source === "unavailable" ? "unavailable" : source,
      confidence: round(confidence, 3),
      warning: buildWarning(source, false),
    };
  }

  const avgRepDurationMs =
    durations.reduce((sum, duration) => sum + duration, 0) / durations.length;
  const timingMissMs = Math.abs(avgRepDurationMs - targetRepDurationMs);
  const tempoAccuracy = clamp(100 - (timingMissMs / targetRepDurationMs) * 100, 0, 100);
  const movementScore = normalizeMovementScore(input.movementScore);

  const rhythmScore =
    movementScore == null
      ? tempoAccuracy
      : clamp(tempoAccuracy * 0.7 + movementScore * 0.3, 0, 100);

  return {
    justLiftScore: round(rhythmScore, 1),
    rhythmScore: round(rhythmScore, 1),
    tempoAccuracy: round(tempoAccuracy, 1),
    targetBpm: round(safeTargetBpm, 1),
    detectedRepCount,
    avgRepDurationMs: round(avgRepDurationMs, 1),
    targetRepDurationMs: round(targetRepDurationMs, 1),
    timingMissMs: round(timingMissMs, 1),
    source,
    confidence: round(confidence, 3),
    warning: buildWarning(source, true),
  };
}
