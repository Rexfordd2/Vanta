import { describe, expect, it } from "vitest";
import {
  isCompleteReactSession,
  isReactFalseStart,
  medianReactMs,
  nextReactDelayMs,
  reactRankingScore,
  summarizeReactAttempt,
} from "@/lib/arena/react-game";
import { sanitizeReactRounds } from "@/lib/arena/pack-attempt";

describe("react local timing", () => {
  it("keeps delay in the sports-test window", () => {
    expect(nextReactDelayMs(() => 0)).toBe(1500);
    expect(nextReactDelayMs(() => 1)).toBe(4000);
  });

  it("flags a tap before the stimulus as a false start", () => {
    expect(isReactFalseStart(null, 12)).toBe(true);
    expect(isReactFalseStart(100, 90)).toBe(true);
    expect(isReactFalseStart(100, 140)).toBe(false);
  });

  it("uses the median of valid rounds rather than one lucky tap", () => {
    const rounds = [
      { status: "valid" as const, delayMs: 1600, reactionMs: 180 },
      { status: "false_start" as const, delayMs: 2000 },
      { status: "valid" as const, delayMs: 1800, reactionMs: 260 },
      { status: "valid" as const, delayMs: 2100, reactionMs: 240 },
      { status: "valid" as const, delayMs: 1900, reactionMs: 900 },
    ];
    expect(isCompleteReactSession(rounds)).toBe(true);
    expect(medianReactMs(rounds)).toBe(250);
    expect(reactRankingScore(250)).toBe(750);
    const summary = summarizeReactAttempt(rounds);
    expect(summary.validCount).toBe(4);
    expect(summary.falseStarts).toBe(1);
    expect(summary.rankingScore).toBe(750);
  });

  it("recomputes from round samples instead of a client-supplied median", () => {
    const rounds = sanitizeReactRounds([
      { status: "valid", delayMs: 1600, reactionMs: 200 },
      { status: "valid", delayMs: 1700, reactionMs: 210 },
      { status: "valid", delayMs: 1800, reactionMs: 220 },
      { status: "valid", delayMs: 1900, reactionMs: 230 },
      { status: "valid", delayMs: 2000, reactionMs: 240, rankingScore: 999 },
    ]);
    expect(rounds).toHaveLength(5);
    expect(medianReactMs(rounds ?? [])).toBe(220);
    expect(sanitizeReactRounds([{ status: "valid", reactionMs: 120 }])).toBeNull();
  });
});
