import { describe, expect, it } from "vitest";
import { compareReactRounds, pickPreviousReactAttempt } from "@/lib/game-results/react-compare";
import { REACT_ROUNDS } from "../reports/fixtures";

describe("React rounds against the previous attempt", () => {
  const before = [
    { status: "valid" as const, delayMs: 2000, reactionMs: 260 },
    { status: "false_start" as const, delayMs: 1600 },
    { status: "valid" as const, delayMs: 2400, reactionMs: 250 },
    { status: "valid" as const, delayMs: 3000, reactionMs: 270 },
    { status: "valid" as const, delayMs: 1900, reactionMs: 255 },
  ];

  it("lines up each round and keeps the game's own median rule", () => {
    const c = compareReactRounds(REACT_ROUNDS, { rounds: before, at: "2026-12-10T10:00:00.000Z" });
    expect(c.rows).toHaveLength(5);
    expect(c.rows[0]).toMatchObject({ round: 1, now: { status: "valid", ms: 241 }, before: { status: "valid", ms: 260 }, changeMs: -19 });
    expect(c.rows[1]!.changeMs).toBeNull();
    expect(c.rows[2]).toMatchObject({ now: { status: "false_start" }, changeMs: null });
    expect(c.now).toMatchObject({ medianMs: 239, validCount: 4, falseStarts: 1 });
    expect(c.before).toMatchObject({ medianMs: 258, falseStarts: 1 });
    expect(c.medianChangeMs).toBe(-19);
    expect(c.settle).toMatch(/same phone|this phone only/);
  });

  it("works with no earlier attempt", () => {
    const c = compareReactRounds(REACT_ROUNDS, null);
    expect(c.before).toBeNull();
    expect(c.rows.every((r) => r.before === null)).toBe(true);
    expect(c.medianChangeMs).toBeNull();
  });

  it("picks the newest earlier attempt with the same comparable key", () => {
    const cur = { id: "now", createdAt: "2026-12-14T10:00:00.000Z", comparableKey: "react|rounds=5" };
    const pick = pickPreviousReactAttempt(
      [
        { id: "later", createdAt: "2026-12-15T10:00:00.000Z", comparableKey: "react|rounds=5", rounds: before },
        { id: "old", createdAt: "2026-12-01T10:00:00.000Z", comparableKey: "react|rounds=5", rounds: before },
        { id: "other-key", createdAt: "2026-12-13T10:00:00.000Z", comparableKey: "react|rounds=3", rounds: before },
        { id: "no-rounds", createdAt: "2026-12-12T10:00:00.000Z", comparableKey: "react|rounds=5", rounds: null },
        { id: "prev", createdAt: "2026-12-11T10:00:00.000Z", comparableKey: "react|rounds=5", rounds: before },
        { id: "now", createdAt: "2026-12-14T10:00:00.000Z", comparableKey: "react|rounds=5", rounds: before },
      ],
      cur
    );
    expect(pick?.id).toBe("prev");
  });
});
