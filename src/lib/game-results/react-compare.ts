/**
 * React, round by round, against the athlete's previous attempt (Vanta V2). React is
 * timed by the phone, not the video, so it's fair only against attempts on the same
 * phone. The game's result (median of valid taps, false starts don't count) is unchanged.
 */
import { medianReactMs, summarizeReactAttempt, type ReactRoundOutcome } from "@/lib/arena/react-game";

export interface ReactRoundRow {
  round: number;
  now: { status: "valid" | "false_start" | "missing"; ms: number | null };
  before: { status: "valid" | "false_start" | "missing"; ms: number | null } | null;
  /** Now minus before, in ms, when both rounds were valid. Negative is faster. */
  changeMs: number | null;
}

export interface ReactComparison {
  rows: ReactRoundRow[];
  now: { medianMs: number | null; validCount: number; falseStarts: number };
  before: { medianMs: number | null; validCount: number; falseStarts: number; at: string } | null;
  /** Median now minus median before, when both exist. Negative is faster. */
  medianChangeMs: number | null;
  settle: string;
}

export const REACT_SETTLE_NOTE = "Fair against your own past attempts on this phone only. Touch and screen delay differ between phones by tens of milliseconds.";

const cell = (r: ReactRoundOutcome | undefined): ReactRoundRow["now"] =>
  !r ? { status: "missing", ms: null } : r.status === "valid" ? { status: "valid", ms: r.reactionMs } : { status: "false_start", ms: null };

export function compareReactRounds(now: readonly ReactRoundOutcome[], before: { rounds: readonly ReactRoundOutcome[]; at: string } | null): ReactComparison {
  const n = Math.max(now.length, before?.rounds.length ?? 0);
  const rows: ReactRoundRow[] = [];
  for (let i = 0; i < n; i++) {
    const a = cell(now[i]);
    const b = before ? cell(before.rounds[i]) : null;
    rows.push({ round: i + 1, now: a, before: b, changeMs: a.ms != null && b?.ms != null ? a.ms - b.ms : null });
  }
  const sNow = summarizeReactAttempt(now);
  const sBefore = before ? summarizeReactAttempt(before.rounds) : null;
  const mBefore = before ? medianReactMs(before.rounds) : null;
  return {
    rows,
    now: { medianMs: sNow.medianMs, validCount: sNow.validCount, falseStarts: sNow.falseStarts },
    before: before && sBefore ? { medianMs: sBefore.medianMs, validCount: sBefore.validCount, falseStarts: sBefore.falseStarts, at: before.at } : null,
    medianChangeMs: sNow.medianMs != null && mBefore != null ? sNow.medianMs - mBefore : null,
    settle: REACT_SETTLE_NOTE,
  };
}

export interface ReactAttemptLike {
  id: string;
  createdAt: string;
  comparableKey: string | null;
  rounds: ReactRoundOutcome[] | null;
}

/** The newest earlier React attempt with the same comparable key and saved rounds. */
export function pickPreviousReactAttempt(attempts: readonly ReactAttemptLike[], current: { id: string; createdAt: string; comparableKey: string | null }): ReactAttemptLike | null {
  let best: ReactAttemptLike | null = null;
  for (const a of attempts) {
    if (a.id === current.id || !a.rounds?.length) continue;
    if (current.comparableKey && a.comparableKey !== current.comparableKey) continue;
    if (a.createdAt >= current.createdAt) continue;
    if (!best || a.createdAt > best.createdAt) best = a;
  }
  return best;
}
