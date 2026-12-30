/**
 * Small read-outs for the Rep Analysis video: the travel sample nearest the
 * playhead, the direction of movement, and the score band colours. Display
 * only; the numbers come straight from the analysis.
 */

import type { AnalyzedRep, TravelSample, TravelUnit } from "@/lib/rep-analysis/rep-analysis";
import { getScoreBand, SCORE_BAND_LABELS } from "@/types/scoring";

/** A travel sample further than this from the playhead is not shown as "now". */
export const LIVE_SAMPLE_WINDOW_MS = 250;

export interface LiveSample {
  value: number | null;
  speed: number | null;
  /** From the sign of speed; "still" when it is not measured. */
  direction: "up" | "down" | "still";
}

export function liveSampleAt(travel: readonly TravelSample[], ms: number): LiveSample {
  let best: TravelSample | null = null;
  let bestGap = Infinity;
  for (const s of travel) {
    const gap = Math.abs(s.timestampMs - ms);
    if (gap < bestGap) {
      best = s;
      bestGap = gap;
    }
  }
  if (!best || bestGap > LIVE_SAMPLE_WINDOW_MS) return { value: null, speed: null, direction: "still" };
  const direction = best.speed == null || best.speed === 0 ? "still" : best.speed > 0 ? "up" : "down";
  return { value: best.value, speed: best.speed, direction };
}

export function speedUnitFor(unit: TravelUnit): string {
  return unit === "cm" ? "m/s" : "% height/s";
}

export function formatSpeed(speed: number | null, unit: TravelUnit): string | null {
  if (speed == null) return null;
  return `${Math.abs(speed).toFixed(2)} ${speedUnitFor(unit)}`;
}

export type ScoreTone = "elite" | "solid" | "developing" | "needs-work" | "critical" | "none";

export function scoreTone(score: number | null): ScoreTone {
  if (score == null) return "none";
  return getScoreBand(score);
}

export function scoreToneLabel(score: number | null): string {
  if (score == null) return "Not graded";
  return SCORE_BAND_LABELS[getScoreBand(score)];
}

/** Text and fill classes per band, matching ScoreChip's colours. */
export const SCORE_TONE_CLASSES: Record<ScoreTone, { text: string; fill: string; ring: string }> = {
  elite: { text: "text-signal-green", fill: "bg-signal-green", ring: "ring-signal-green/60" },
  solid: { text: "text-signal-blue", fill: "bg-signal-blue", ring: "ring-signal-blue/60" },
  developing: { text: "text-signal-amber", fill: "bg-signal-amber", ring: "ring-signal-amber/60" },
  "needs-work": { text: "text-signal-amber", fill: "bg-signal-amber", ring: "ring-signal-amber/60" },
  critical: { text: "text-signal-red", fill: "bg-signal-red", ring: "ring-signal-red/60" },
  none: { text: "text-fg-subtle", fill: "bg-fg-subtle/40", ring: "ring-edge" },
};

/**
 * What to say where the grade would be when the set has no score, so a blank
 * grade is never mistaken for a missing screen element.
 */
export function ungradedReason(reps: readonly AnalyzedRep[]): string {
  if (reps.length === 0) return "No full rep found";
  return reps.length === 1 ? "The rep couldn't be scored" : `None of the ${reps.length} reps could be scored`;
}
