import { describe, expect, it } from "vitest";
import {
  arenaAttemptHref,
  arenaGameLabel,
  buildArenaHomeSnapshot,
  type ArenaAttemptRecord,
} from "@/lib/arena/home-snapshot";

function attempt(
  partial: Partial<ArenaAttemptRecord> & Pick<ArenaAttemptRecord, "id" | "createdAt">
): ArenaAttemptRecord {
  return {
    challengeSlug: "just-lift:just-lift-squat-tempo-control",
    challengeName: "Squat Tempo Control",
    rhythmScore: 80,
    movementScore: 70,
    source: "pose",
    rawOutput: { schema: "training_game_attempt_v1" },
    ...partial,
  };
}

describe("arena home snapshot", () => {
  it("shows an empty board when there is no history", () => {
    const snapshot = buildArenaHomeSnapshot([]);
    expect(snapshot.hasHistory).toBe(false);
    expect(snapshot.strongest).toBeNull();
    expect(snapshot.latest).toBeNull();
    expect(snapshot.attemptsThisWeek).toBe(0);
    expect(snapshot.recent).toEqual([]);
  });

  it("reports strongest, latest, and attempts this week", () => {
    const now = new Date("2026-09-14T18:00:00.000Z");
    const snapshot = buildArenaHomeSnapshot(
      [
        attempt({
          id: "older",
          createdAt: "2026-08-01T12:00:00.000Z",
          rhythmScore: 91,
        }),
        attempt({
          id: "latest",
          createdAt: "2026-09-13T12:00:00.000Z",
          rhythmScore: 77,
          challengeSlug: "metronome-free",
          challengeName: "Metronome Free Lift",
          rawOutput: {},
        }),
      ],
      now
    );

    expect(snapshot.hasHistory).toBe(true);
    expect(snapshot.strongest).toEqual({
      gameLabel: "Just Lift",
      gameSlug: "just-lift",
      score: 91,
      href: "/app/game-modes/result/older",
    });
    expect(snapshot.latest?.id).toBe("latest");
    expect(snapshot.latest?.gameLabel).toBe("Metronome");
    expect(snapshot.attemptsThisWeek).toBe(1);
    expect(snapshot.recent.map((row) => row.id)).toEqual(["latest", "older"]);
  });

  it("does not treat demo or unavailable scores as a strongest result", () => {
    const snapshot = buildArenaHomeSnapshot([
      attempt({
        id: "demo",
        createdAt: "2026-09-14T12:00:00.000Z",
        rhythmScore: 99,
        source: "demo",
      }),
      attempt({
        id: "real",
        createdAt: "2026-09-13T12:00:00.000Z",
        rhythmScore: 64,
        movementScore: null,
        source: "heuristic",
      }),
    ]);
    expect(snapshot.strongest?.score).toBe(64);
    expect(snapshot.latest?.score).toBeNull();
  });

  it("keeps React points unclamped and out of the 0–100 strongest comparison", () => {
    const snapshot = buildArenaHomeSnapshot([
      attempt({
        id: "react",
        createdAt: "2026-09-14T12:00:00.000Z",
        challengeSlug: "react",
        challengeName: "React",
        rhythmScore: null,
        movementScore: 718,
        source: "heuristic",
        rawOutput: { arena: { gameSlug: "react" } },
      }),
      attempt({
        id: "lift",
        createdAt: "2026-09-13T12:00:00.000Z",
        rhythmScore: 82,
        movementScore: 70,
      }),
    ]);
    expect(snapshot.latest).toMatchObject({ id: "react", gameSlug: "react", score: 718 });
    expect(snapshot.strongest).toMatchObject({ gameLabel: "Just Lift", score: 82 });
    expect(snapshot.recent.find((row) => row.id === "lift")?.gameSlug).toBe("just-lift");
  });
});

describe("arena attempt presentation", () => {
  it("labels metronome and just-lift attempts without inventing a new game", () => {
    expect(arenaGameLabel("metronome-free", "Metronome Free Lift")).toBe("Metronome");
    expect(arenaGameLabel("just-lift:just-lift-squat-tempo-control", "Squat")).toBe(
      "Just Lift"
    );
  });

  it("routes training-game results to the existing result screen", () => {
    expect(
      arenaAttemptHref(
        attempt({
          id: "abc",
          createdAt: "2026-09-14T12:00:00.000Z",
        })
      )
    ).toBe("/app/game-modes/result/abc");
    expect(
      arenaAttemptHref({
        id: "m1",
        challengeSlug: "metronome-free",
        challengeName: "Metronome Free Lift",
        rhythmScore: 70,
        movementScore: null,
        source: "heuristic",
        createdAt: "2026-09-14T12:00:00.000Z",
        rawOutput: {},
      })
    ).toBe("/app/metronome");
    expect(
      arenaAttemptHref({
        id: "arena-1",
        challengeSlug: "just-lift:arena:squat:rhythm:bodyweight:60",
        challengeName: "Just Lift · Squat · Rhythm",
        rhythmScore: 82,
        movementScore: 70,
        source: "pose",
        createdAt: "2026-09-14T12:00:00.000Z",
        rawOutput: { schema: "training_game_attempt_v1", arena: { gameSlug: "just-lift" } },
      })
    ).toBe("/app/arena/games/just-lift/result/arena-1");
  });
});
