import { describe, expect, it } from "vitest";
import { ARENA_PACK_SLUGS } from "@/lib/arena/game-definition";
import {
  ARENA_GAME_PACK,
  buildArenaPackComparableKey,
  getArenaGameDefinition,
  listArenaPartyGames,
  listLiveArenaGamePack,
} from "@/lib/arena/game-pack";
import { getArenaGameAdapter } from "@/lib/arena/game-adapter";
import {
  buildArenaPackMeta,
  packComparableExtra,
  pickArenaPackScore,
} from "@/lib/arena/pack-attempt";
import { sanitizeArenaRulesSnapshot } from "@/lib/arena/async-duel";

describe("arena game pack contract", () => {
  it("ships six live games with a real scoring contract", () => {
    const shared = ARENA_PACK_SLUGS.filter(
      (slug) => slug !== "collapse-runner" && slug !== "move-on-cue"
    );
    expect(listLiveArenaGamePack().map((game) => game.slug)).toEqual(shared);
    for (const game of ARENA_GAME_PACK.filter((row) => row.audience !== "adults_beta")) {
      expect(game.availability).toBe("live");
      expect(game.href).toBeTruthy();
      expect(game.scoringModel).toBeTruthy();
      expect(game.measurementRequirements.length).toBeGreaterThan(0);
      expect(game.comparableResultKeyParts.length).toBeGreaterThan(0);
      expect(game.safetyConstraints.length).toBeGreaterThan(0);
      expect(game.supportedMatchTypes).toEqual(
        expect.arrayContaining(["solo", "async_duel", "group"])
      );
    }
  });

  it("keeps Collapse Runner hidden, adults-only and solo until its flags are on", () => {
    const runner = getArenaGameDefinition("collapse-runner")!;
    expect(runner.audience).toBe("adults_beta");
    expect(runner.availability).toBe("hidden");
    expect(runner.supportedMatchTypes).toEqual(["solo"]);
    expect(listLiveArenaGamePack().some((game) => game.slug === "collapse-runner")).toBe(false);
    expect(listArenaPartyGames().some((game) => game.slug === "collapse-runner")).toBe(false);
    expect(buildArenaPackMeta({ gameSlug: "collapse-runner" })).toBeNull();
    expect(runner.honestLimitations.join(" ")).toMatch(/not ranked/i);
    expect(runner.honestLimitations.join(" ")).toMatch(/Nothing is recorded/);
  });

  it("does not claim force-plate jump height or official 10-yard time", () => {
    const flight = getArenaGameDefinition("flight")!;
    const launch = getArenaGameDefinition("launch")!;
    expect(flight.hardwareAdapters.every((row) => row.available === false)).toBe(true);
    expect(launch.hardwareAdapters.every((row) => row.available === false)).toBe(true);
    expect(flight.honestLimitations.join(" ")).toMatch(/jump height/i);
    expect(launch.honestLimitations.join(" ")).toMatch(/10-yard/i);
    const flightKey = buildArenaPackComparableKey({
      gameSlug: "flight",
      measurementClass: "camera_estimated",
      extra: packComparableExtra({
        game: flight,
        option: flight.options[0] ?? null,
      }),
    });
    expect(flightKey).not.toMatch(/height/);
    expect(flightKey).toContain("camera_estimated");
    const launchKey = buildArenaPackComparableKey({
      gameSlug: "launch",
      measurementClass: "camera_estimated",
      extra: packComparableExtra({
        game: launch,
        option: launch.options[0] ?? null,
      }),
    });
    expect(launchKey).not.toMatch(/10yd|10-yard|time/);
  });

  it("scores Perfect Rep from the canonical movement score", () => {
    expect(pickArenaPackScore({
      gameSlug: "perfect-rep",
      rhythmScore: 91,
      movementScore: 77,
    })).toBe(77);
    expect(pickArenaPackScore({
      gameSlug: "beat-drop",
      rhythmScore: 88,
      movementScore: 70,
    })).toBe(88);
  });

  it("sanitizes pack rules for challenge and party", () => {
    const meta = buildArenaPackMeta({ gameSlug: "react" });
    expect(meta).not.toBeNull();
    const rules = sanitizeArenaRulesSnapshot({
      ...meta,
      comparableKey: meta!.comparableKey,
    });
    expect(rules?.gameSlug).toBe("react");
    expect(rules?.exerciseType).toBe("reaction");
    expect(
      sanitizeArenaRulesSnapshot({ gameSlug: "unknown-game", comparableKey: "x" })
    ).toBeNull();
  });

  it("declares Party Mode only for operational React and Just Lift", () => {
    expect(listArenaPartyGames().map((game) => game.slug).sort()).toEqual([
      "just-lift",
      "react",
    ]);
    expect(getArenaGameAdapter("react")?.supportsParty).toBe(true);
    expect(getArenaGameAdapter("just-lift")?.supportsParty).toBe(true);
    expect(getArenaGameAdapter("perfect-rep")?.supportsParty).toBe(false);
    expect(getArenaGameAdapter("flight")?.supportsParty).toBe(false);
  });
});
