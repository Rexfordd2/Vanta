import { seededRandom } from "@/lib/arena/collapse-runner";
import {
  REACT_DELAY_MAX_MS,
  REACT_DELAY_MIN_MS,
  reactRankingScore,
} from "@/lib/arena/react-game";
import {
  MIN_VALID_TRIALS_FOR_SUMMARY,
  REACTION_TRIAL_RULES_VERSION,
  sanitizeTrialOutcome,
  summarizeTrials,
  type TrialOutcome,
  type TrialRules,
  type TrialSummary,
} from "@/lib/capture/reaction-trial";

/**
 * Move on cue: the body version of the React game. A direction lights up after
 * a random wait; the athlete steps left, steps right or jumps to match. The cue
 * order and the waits come from the attempt id, so the phone and the server
 * agree on them and the phone cannot pick easy rounds.
 *
 * Each round is judged on the phone by the shared reaction trial rules
 * (src/lib/capture/reaction-trial.ts, also used by GameSpeed), then checked
 * again on the server against the rebuilt cues and its own clock. Times are
 * camera-estimated response times: from the first animation frame that showed
 * the cue to the camera frame where the move began. They are not laboratory
 * reaction times, and no camera delay is ever subtracted.
 */
export const MOVE_ON_CUE_SLUG = "move-on-cue";
export const MOVE_ROUND_COUNT = 6;
export const MOVE_MIN_VALID_ROUNDS = MIN_VALID_TRIALS_FOR_SUMMARY;
/** How long a round's result shows before the next round. */
export const MOVE_HOLD_MS = 1_200;
/** A move must start within this time of the cue, or the round is missed. */
export const MOVE_RESPONSE_WINDOW_MS = 2_000;
/**
 * Moves faster than this are guesses. An existing game rule (the camera adds a
 * frame or two on top of a first move, so it sits above the tap game's floor),
 * not a physiological limit.
 */
export const MOVE_HUMAN_FLOOR_MS = 180;
/** A move read with less tracking confidence than this does not count. */
export const MOVE_MIN_CONFIDENCE = 0.5;
/**
 * No tracker read for this long after the cue makes the round invalid. The
 * tracker reads every 33 to 66 ms, so this allows a skipped frame or two but
 * not a stall.
 */
export const MOVE_MAX_FRAME_GAP_MS = 250;
/** v2: step left, step right or jump; shared trial rules; stale-frame check. */
export const MOVE_CUE_VERSION = "move-cue-v2";

export const MOVE_TRIAL_RULES: TrialRules = {
  windowMs: MOVE_RESPONSE_WINDOW_MS,
  floorMs: MOVE_HUMAN_FLOOR_MS,
  minConfidence: MOVE_MIN_CONFIDENCE,
  maxFrameGapMs: MOVE_MAX_FRAME_GAP_MS,
};

export type MoveCue = "left" | "right" | "up";
export const MOVE_CUES: readonly MoveCue[] = ["left", "right", "up"];

/** Visual only, or visual with a matching tone. Kept on separate boards. */
export type MoveCueMode = "visual" | "visual_sound";
export const MOVE_CUE_MODES: readonly MoveCueMode[] = ["visual", "visual_sound"];

export type MoveCueRound = { cue: MoveCue; delayMs: number };

/** Same seed, same rounds, on the phone and on the server. */
export function buildMoveCueRounds(seed: string): MoveCueRound[] {
  const random = seededRandom(`${MOVE_CUE_VERSION}:${seed}`);
  const span = REACT_DELAY_MAX_MS - REACT_DELAY_MIN_MS;
  const rounds: MoveCueRound[] = [];
  let previous: MoveCue | null = null;
  for (let i = 0; i < MOVE_ROUND_COUNT; i += 1) {
    let cue = MOVE_CUES[Math.floor(random() * MOVE_CUES.length)] ?? "left";
    // No cue twice in a row, so a held lean can't answer two rounds.
    if (cue === previous) cue = MOVE_CUES[(MOVE_CUES.indexOf(cue) + 1) % MOVE_CUES.length]!;
    previous = cue;
    rounds.push({ cue, delayMs: Math.round(REACT_DELAY_MIN_MS + random() * span) });
  }
  return rounds;
}

export type MoveOnCueSummary = TrialSummary & {
  rulesVersion: typeof MOVE_CUE_VERSION;
  trialRulesVersion: typeof REACTION_TRIAL_RULES_VERSION;
  cueMode: MoveCueMode;
  /** Higher is better (1000 minus the median), the React game's ranking scale. */
  rankingScore: number | null;
};

export function summarizeMoveOnCue(outcomes: readonly TrialOutcome[], cueMode: MoveCueMode): MoveOnCueSummary {
  const summary = summarizeTrials(outcomes, "choice");
  return {
    ...summary,
    rulesVersion: MOVE_CUE_VERSION,
    trialRulesVersion: REACTION_TRIAL_RULES_VERSION,
    cueMode,
    rankingScore: summary.medianMs == null ? null : reactRankingScore(summary.medianMs),
  };
}

/**
 * The comparable key for body results. Body input, choice trials, this rule
 * version and the cue mode each keep their own board, apart from tap React.
 */
export function moveComparableParts(cueMode: MoveCueMode = "visual"): {
  rounds: number;
  input: string;
  cues: string;
  trial: string;
  cueMode: string;
} {
  return { rounds: MOVE_ROUND_COUNT, input: "body", cues: MOVE_CUE_VERSION, trial: "choice", cueMode };
}

export function sanitizeMoveCueMode(raw: unknown): MoveCueMode | null {
  return typeof raw === "string" && (MOVE_CUE_MODES as readonly string[]).includes(raw)
    ? (raw as MoveCueMode)
    : null;
}

export function sanitizeMoveOutcomes(raw: unknown): TrialOutcome[] | null {
  if (!Array.isArray(raw) || raw.length !== MOVE_ROUND_COUNT) return null;
  const out: TrialOutcome[] = [];
  for (const item of raw) {
    const outcome = sanitizeTrialOutcome(item);
    if (!outcome) return null;
    out.push(outcome);
  }
  return out;
}

/** Outcomes decided at or after the cue, so the round's wait really ran. */
function reachedCue(outcome: TrialOutcome): boolean {
  if (outcome.status === "interrupted") return false;
  if (outcome.status === "false_start") return outcome.reason !== "before_cue";
  return true;
}

/**
 * Server check of a phone's report. The phone is evidence, not authority:
 * the rounds are rebuilt from the attempt id, a reported direction must agree
 * with the rebuilt cue, valid times under the floor become early, valid times
 * past the window become misses, and the session cannot finish sooner than its
 * own waits and moves allow.
 */
export function adjudicateMoveOnCue(
  seed: string,
  outcomes: readonly TrialOutcome[],
  timing: { startedAtMs: number; submittedAtMs: number },
  cueMode: MoveCueMode
):
  | { ok: true; outcomes: TrialOutcome[]; summary: MoveOnCueSummary }
  | { ok: false; reason: "round_count" | "bad_round" | "too_fast" } {
  if (outcomes.length !== MOVE_ROUND_COUNT) return { ok: false, reason: "round_count" };
  const rounds = buildMoveCueRounds(seed);
  let minimumMs = 0;
  const checked: TrialOutcome[] = [];
  for (let i = 0; i < outcomes.length; i += 1) {
    const outcome = outcomes[i]!;
    const round = rounds[i]!;
    if (reachedCue(outcome)) minimumMs += round.delayMs;
    switch (outcome.status) {
      case "valid": {
        if (outcome.direction !== round.cue) return { ok: false, reason: "bad_round" };
        if (outcome.responseMs < MOVE_HUMAN_FLOOR_MS) {
          checked.push({ status: "early", responseMs: outcome.responseMs, direction: outcome.direction, matched: true });
          minimumMs += outcome.responseMs;
          continue;
        }
        if (outcome.responseMs > MOVE_RESPONSE_WINDOW_MS) {
          checked.push({ status: "missed" });
          minimumMs += MOVE_RESPONSE_WINDOW_MS;
          continue;
        }
        minimumMs += outcome.responseMs;
        break;
      }
      case "wrong_direction":
        if (outcome.direction === round.cue) return { ok: false, reason: "bad_round" };
        minimumMs += Math.min(outcome.responseMs, MOVE_RESPONSE_WINDOW_MS);
        break;
      case "early":
        if (outcome.matched !== (outcome.direction === round.cue)) return { ok: false, reason: "bad_round" };
        if (outcome.responseMs >= MOVE_HUMAN_FLOOR_MS) return { ok: false, reason: "bad_round" };
        minimumMs += outcome.responseMs;
        break;
      case "low_confidence":
        if (outcome.matched !== (outcome.direction === round.cue)) return { ok: false, reason: "bad_round" };
        break;
      case "missed":
        minimumMs += MOVE_RESPONSE_WINDOW_MS;
        break;
      default:
        break;
    }
    checked.push(outcome);
  }
  if (timing.submittedAtMs - timing.startedAtMs < minimumMs) return { ok: false, reason: "too_fast" };
  return { ok: true, outcomes: checked, summary: summarizeMoveOnCue(checked, cueMode) };
}

export function isNeutralMovement(state: { lane: number; jump: boolean; squat: boolean }): boolean {
  return state.lane === 0 && !state.jump && !state.squat;
}

/**
 * Sessions saved under the first rules (move-cue-v1, preview builds only)
 * kept a smaller summary. The result screen still reads them.
 */
export type LegacyMoveAttemptSummary = {
  validCount: number;
  falseStarts: number;
  wrongMoves: number;
  noMoves: number;
  medianMs: number | null;
  rankingScore: number | null;
};

export function isMoveOnCueSummary(value: unknown): value is MoveOnCueSummary {
  return (
    !!value &&
    typeof value === "object" &&
    (value as { rulesVersion?: unknown }).rulesVersion === MOVE_CUE_VERSION &&
    typeof (value as { trials?: unknown }).trials === "number"
  );
}
