export const REACT_ROUND_COUNT = 5;
export const REACT_MIN_VALID_ROUNDS = 3;
export const REACT_DELAY_MIN_MS = 1_500;
export const REACT_DELAY_MAX_MS = 4_000;
export const REACT_HOLD_MS = 900;
export const REACT_GAME_SLUG = "react";

export type ReactRoundOutcome =
  | { status: "valid"; delayMs: number; reactionMs: number }
  | { status: "false_start"; delayMs: number };

export function nextReactDelayMs(random: () => number = Math.random): number {
  const span = REACT_DELAY_MAX_MS - REACT_DELAY_MIN_MS;
  return Math.round(REACT_DELAY_MIN_MS + random() * span);
}

export function isReactFalseStart(stimulusAtMs: number | null, tapAtMs: number): boolean {
  return stimulusAtMs == null || tapAtMs < stimulusAtMs;
}

export function validReactReactionMs(rounds: readonly ReactRoundOutcome[]): number[] {
  return rounds
    .filter((round): round is Extract<ReactRoundOutcome, { status: "valid" }> => round.status === "valid")
    .map((round) => round.reactionMs)
    .filter((value) => Number.isFinite(value) && value >= 0);
}

export function medianNumber(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const left = sorted[mid - 1];
  const right = sorted[mid];
  if (left == null || right == null) return null;
  return Math.round((left + right) / 2);
}

export function medianReactMs(rounds: readonly ReactRoundOutcome[]): number | null {
  const valid = validReactReactionMs(rounds);
  if (valid.length < REACT_MIN_VALID_ROUNDS) return null;
  return medianNumber(valid);
}

/**
 * Higher is better so Score Attack / Head to Head ranking stay consistent.
 * This is a monotonic transform of median milliseconds — not a lab score.
 */
export function reactRankingScore(medianMs: number): number {
  return Math.max(0, Math.round(1_000 - medianMs));
}

export function summarizeReactAttempt(rounds: readonly ReactRoundOutcome[]): {
  validCount: number;
  falseStarts: number;
  medianMs: number | null;
  rankingScore: number | null;
} {
  const validCount = validReactReactionMs(rounds).length;
  const falseStarts = rounds.filter((round) => round.status === "false_start").length;
  const medianMs = medianReactMs(rounds);
  return {
    validCount,
    falseStarts,
    medianMs,
    rankingScore: medianMs == null ? null : reactRankingScore(medianMs),
  };
}

export function isCompleteReactSession(rounds: readonly ReactRoundOutcome[]): boolean {
  return rounds.length >= REACT_ROUND_COUNT;
}

/** Taps faster than this are anticipation, scored as false starts (sprint-start rule). */
export const REACT_HUMAN_FLOOR_MS = 100;

/**
 * Server-side check of phone-reported React rounds. The phone is evidence, not
 * authority: delays must come from the game's own range, sub-human taps become
 * false starts, and the session cannot finish faster than its own rounds.
 */
export function adjudicateReactRounds(
  rounds: readonly ReactRoundOutcome[],
  timing: { startedAtMs: number; submittedAtMs: number }
): { ok: true; rounds: ReactRoundOutcome[] } | { ok: false; reason: "round_count" | "delay_range" | "too_fast" } {
  if (rounds.length !== REACT_ROUND_COUNT) return { ok: false, reason: "round_count" };
  let minimumSessionMs = 0;
  const adjudicated: ReactRoundOutcome[] = [];
  for (const round of rounds) {
    if (round.delayMs < REACT_DELAY_MIN_MS || round.delayMs > REACT_DELAY_MAX_MS) {
      return { ok: false, reason: "delay_range" };
    }
    if (round.status === "valid" && round.reactionMs < REACT_HUMAN_FLOOR_MS) {
      adjudicated.push({ status: "false_start", delayMs: round.delayMs });
      minimumSessionMs += round.delayMs;
      continue;
    }
    adjudicated.push(round);
    minimumSessionMs += round.delayMs + (round.status === "valid" ? round.reactionMs : 0);
  }
  if (timing.submittedAtMs - timing.startedAtMs < minimumSessionMs) {
    return { ok: false, reason: "too_fast" };
  }
  return { ok: true, rounds: adjudicated };
}
