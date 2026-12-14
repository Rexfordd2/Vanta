/**
 * Rhythm Ghost rep choice, and React's comparison, which compares round timings
 * from the game's own clock instead of drawing a skeleton.
 */

import type { MeasurementRecord } from "@/lib/measurement/types";
import type { ReactRoundOutcome } from "@/lib/arena/react-game";

/** The rep whose bottom sat closest to a beat: the athlete's own most on-beat rep. */
export function mostOnBeatRep(record: MeasurementRecord, beats: readonly number[]): { repIndex: number; offsetMs: number } | null {
  if (!beats.length) return null;
  let best: { repIndex: number; offsetMs: number } | null = null;
  record.reps.forEach((rep, i) => {
    const b = record.events.find((e) => e.kind === "rep_bottom" && e.timestampMs >= rep.startMs && e.timestampMs <= rep.endMs);
    if (!b) return;
    let beat = beats[0];
    for (const x of beats) if (Math.abs(x - b.timestampMs) < Math.abs(beat - b.timestampMs)) beat = x;
    const off = b.timestampMs - beat;
    if (!best || Math.abs(off) < Math.abs(best.offsetMs)) best = { repIndex: i, offsetMs: off };
  });
  return best;
}

export interface ReactRoundRow {
  round: number;
  /** Reaction time in ms, "false start", or null when that attempt had no such round. */
  current: number | "false_start" | null;
  reference: number | "false_start" | null;
  /** current − reference, when both are valid. */
  diffMs: number | null;
}

export interface ReactComparison {
  rows: ReactRoundRow[];
  currentMedianMs: number | null;
  referenceMedianMs: number | null;
  /** current − reference medians, when both exist. */
  medianDiffMs: number | null;
  note: string;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const val = (r: ReactRoundOutcome | undefined): number | "false_start" | null => (!r ? null : r.status === "valid" ? r.reactionMs : "false_start");

export function compareReactAttempts(current: readonly ReactRoundOutcome[], reference: readonly ReactRoundOutcome[]): ReactComparison {
  const n = Math.max(current.length, reference.length);
  const rows: ReactRoundRow[] = [];
  for (let i = 0; i < n; i++) {
    const c = val(current[i]);
    const r = val(reference[i]);
    rows.push({ round: i + 1, current: c, reference: r, diffMs: typeof c === "number" && typeof r === "number" ? c - r : null });
  }
  const med = (xs: readonly ReactRoundOutcome[]) => median(xs.flatMap((r) => (r.status === "valid" ? [r.reactionMs] : [])));
  const cm = med(current);
  const rm = med(reference);
  return {
    rows,
    currentMedianMs: cm,
    referenceMedianMs: rm,
    medianDiffMs: cm != null && rm != null ? cm - rm : null,
    note: "Both timed by the phone's game clock. Each round's light comes after a random wait, so compare medians, not single rounds.",
  };
}
