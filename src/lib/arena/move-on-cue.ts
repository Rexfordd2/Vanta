import { seededRandom } from "@/lib/arena/collapse-runner";
import {
  REACT_DELAY_MAX_MS,
  REACT_DELAY_MIN_MS,
  medianNumber,
  reactRankingScore,
} from "@/lib/arena/react-game";

/**
 * Move on cue: the body version of the React game. A direction lights up after
 * a random wait; the athlete steps left or right, jumps, or squats to match.
 * The cue order and the waits come from the attempt id, so the phone and the
 * server agree on them and the phone cannot pick easy rounds.
 */
export const MOVE_ON_CUE_SLUG = "move-on-cue";
export const MOVE_ROUND_COUNT = 6;
export const MOVE_MIN_VALID_ROUNDS = 3;
export const MOVE_HOLD_MS = 1_200;
/** A move must start within this time of the cue, or the round is missed. */
export const MOVE_RESPONSE_WINDOW_MS = 2_000;
/**
 * Moves faster than this are guesses. The camera adds about a frame or two of
 * delay on top of a human first move, so the floor sits above the tap game's.
 */
export const MOVE_HUMAN_FLOOR_MS = 180;
export const MOVE_CUE_VERSION = "move-cue-v1";

export type MoveCue = "left" | "right" | "up" | "down";
export const MOVE_CUES: readonly MoveCue[] = ["left", "right", "up", "down"];

export type MoveCueRound = { cue: MoveCue; delayMs: number };

export type MoveRoundOutcome =
  | { status: "valid"; reactionMs: number }
  | { status: "false_start" }
  | { status: "wrong_move"; move: MoveCue }
  | { status: "no_move" };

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

/** What one detected move means for a round, from the phone's clock. */
export function judgeMove(input: {
  cue: MoveCue;
  cueAtMs: number | null;
  move: MoveCue;
  moveAtMs: number;
}): MoveRoundOutcome {
  if (input.cueAtMs == null || input.moveAtMs < input.cueAtMs) return { status: "false_start" };
  const reactionMs = Math.round(input.moveAtMs - input.cueAtMs);
  if (reactionMs > MOVE_RESPONSE_WINDOW_MS) return { status: "no_move" };
  if (input.move !== input.cue) return { status: "wrong_move", move: input.move };
  if (reactionMs < MOVE_HUMAN_FLOOR_MS) return { status: "false_start" };
  return { status: "valid", reactionMs };
}

export type MoveAttemptSummary = {
  validCount: number;
  falseStarts: number;
  wrongMoves: number;
  noMoves: number;
  medianMs: number | null;
  rankingScore: number | null;
};

export function summarizeMoveAttempt(outcomes: readonly MoveRoundOutcome[]): MoveAttemptSummary {
  const valid = outcomes
    .filter((o): o is Extract<MoveRoundOutcome, { status: "valid" }> => o.status === "valid")
    .map((o) => o.reactionMs);
  const medianMs = valid.length >= MOVE_MIN_VALID_ROUNDS ? medianNumber(valid) : null;
  return {
    validCount: valid.length,
    falseStarts: outcomes.filter((o) => o.status === "false_start").length,
    wrongMoves: outcomes.filter((o) => o.status === "wrong_move").length,
    noMoves: outcomes.filter((o) => o.status === "no_move").length,
    medianMs,
    rankingScore: medianMs == null ? null : reactRankingScore(medianMs),
  };
}

export function moveComparableParts(): { rounds: number; input: string; cues: string } {
  return { rounds: MOVE_ROUND_COUNT, input: "body", cues: MOVE_CUE_VERSION };
}

const STATUSES = new Set(["valid", "false_start", "wrong_move", "no_move"]);

export function sanitizeMoveOutcomes(raw: unknown): MoveRoundOutcome[] | null {
  if (!Array.isArray(raw) || raw.length !== MOVE_ROUND_COUNT) return null;
  const out: MoveRoundOutcome[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    const status = (item as { status?: unknown }).status;
    if (typeof status !== "string" || !STATUSES.has(status)) return null;
    if (status === "valid") {
      const ms = (item as { reactionMs?: unknown }).reactionMs;
      if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return null;
      out.push({ status, reactionMs: Math.round(ms) });
    } else if (status === "wrong_move") {
      const move = (item as { move?: unknown }).move;
      if (typeof move !== "string" || !(MOVE_CUES as readonly string[]).includes(move)) return null;
      out.push({ status, move: move as MoveCue });
    } else {
      out.push({ status: status as "false_start" | "no_move" });
    }
  }
  return out;
}

/**
 * Server check of a phone's report. The phone is evidence, not authority:
 * the rounds are rebuilt from the attempt id, guesses under the floor become
 * false starts, a valid time past the window becomes a miss, a "wrong move"
 * that names the cued move is refused, and the session cannot finish sooner
 * than its own waits and moves allow.
 */
export function adjudicateMoveOnCue(
  seed: string,
  outcomes: readonly MoveRoundOutcome[],
  timing: { startedAtMs: number; submittedAtMs: number }
):
  | { ok: true; outcomes: MoveRoundOutcome[]; summary: MoveAttemptSummary }
  | { ok: false; reason: "round_count" | "bad_round" | "too_fast" } {
  if (outcomes.length !== MOVE_ROUND_COUNT) return { ok: false, reason: "round_count" };
  const rounds = buildMoveCueRounds(seed);
  let minimumMs = 0;
  const checked: MoveRoundOutcome[] = [];
  for (let i = 0; i < outcomes.length; i += 1) {
    const outcome = outcomes[i]!;
    const round = rounds[i]!;
    minimumMs += round.delayMs;
    if (outcome.status === "wrong_move" && outcome.move === round.cue) {
      return { ok: false, reason: "bad_round" };
    }
    if (outcome.status === "valid") {
      if (outcome.reactionMs < MOVE_HUMAN_FLOOR_MS) {
        checked.push({ status: "false_start" });
        continue;
      }
      if (outcome.reactionMs > MOVE_RESPONSE_WINDOW_MS) {
        checked.push({ status: "no_move" });
        minimumMs += MOVE_RESPONSE_WINDOW_MS;
        continue;
      }
      minimumMs += outcome.reactionMs;
    } else if (outcome.status === "no_move") {
      minimumMs += MOVE_RESPONSE_WINDOW_MS;
    }
    checked.push(outcome);
  }
  if (timing.submittedAtMs - timing.startedAtMs < minimumMs) return { ok: false, reason: "too_fast" };
  return { ok: true, outcomes: checked, summary: summarizeMoveAttempt(checked) };
}

export function isNeutralMovement(state: { lane: number; jump: boolean; squat: boolean }): boolean {
  return state.lane === 0 && !state.jump && !state.squat;
}

/**
 * Which way a change in the live reader's state points, if any.
 * The play screen uses the movement contract's event detector
 * (src/lib/capture/movement-contract.ts), which adds the squat hold and the
 * cooldown; this plain version stays for the cue rules' own tests.
 */
export function moveFromMovementChange(
  previous: { lane: number; jump: boolean; squat: boolean },
  next: { lane: number; jump: boolean; squat: boolean }
): MoveCue | null {
  if (next.jump && !previous.jump) return "up";
  if (next.squat && !previous.squat) return "down";
  // Coming back to the middle is not a move.
  if (next.lane !== previous.lane && next.lane !== 0) {
    return next.lane < 0 ? "left" : "right";
  }
  return null;
}
