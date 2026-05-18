import { BPM_MAX, BPM_MIN } from "@/lib/music/music-track-validation";

/** BPM band accepted for Spotify / cache / community-derived values without manual confirmation. */
export const BPM_TRUSTED_MIN = 40;
export const BPM_TRUSTED_MAX = 240;

export function isTrustedAutomaticBpm(value: number): boolean {
  if (!Number.isFinite(value) || value <= 0) return false;
  return value >= BPM_TRUSTED_MIN && value <= BPM_TRUSTED_MAX;
}

/**
 * Round to one decimal, then accept only if inside the trusted training band.
 * Used for Spotify audio features and cached tempos — does not clamp outliers.
 */
export function normalizeTrustedAutomaticBpm(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  const rounded = Math.round(value * 10) / 10;
  return isTrustedAutomaticBpm(rounded) ? rounded : null;
}

/**
 * Half-time / double-time alternatives that still fall in the trusted band (e.g. 70 ↔ 140).
 */
export function suggestAlternateTrainingBpms(bpm: number): number[] {
  if (!isTrustedAutomaticBpm(bpm)) return [];
  const out: number[] = [];
  const half = Math.round((bpm / 2) * 10) / 10;
  const dbl = Math.round(bpm * 2 * 10) / 10;
  if (isTrustedAutomaticBpm(half) && Math.abs(half * 2 - bpm) < 1.5) {
    out.push(half);
  }
  if (isTrustedAutomaticBpm(dbl) && Math.abs(dbl / 2 - bpm) < 1.5) {
    out.push(dbl);
  }
  return out.filter((x) => x !== bpm);
}

/** beat_interval_ms = 60000 / bpm (one decimal). */
export function beatIntervalMsFromBpm(bpm: number): number {
  if (typeof bpm !== "number" || !Number.isFinite(bpm) || bpm <= 0) {
    return Math.round((60000 / 60) * 10) / 10;
  }
  const clamped = Math.min(Math.max(bpm, BPM_MIN), BPM_MAX);
  return Math.round((60000 / clamped) * 10) / 10;
}
