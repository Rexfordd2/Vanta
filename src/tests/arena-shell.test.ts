import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND, COPY } from "@/config/brand";
import {
  ARCADE_COMPETITION_LANES,
  ARENA_SOCIAL_MODES,
  getArcadeCompetitionLane,
} from "@/lib/game/arcade-competition";

const root = process.cwd();

function readSrc(relativePath: string): string {
  return readFileSync(resolve(root, relativePath), "utf8");
}

describe("arena shell contract", () => {
  it("keeps Arcade as the competitive nav tab and Vanta Trials as the coaching loop", () => {
    expect(BRAND.nav.athlete.trials).toBe("Arcade");
    expect(BRAND.nav.athlete.arena).toBe("Arena");
    expect(BRAND.gameMode).toBe("Vanta Trials");

    const nav = readSrc("src/components/nav/athlete-nav.tsx");
    expect(nav).toContain('href: "/app/game-modes"');
    expect(nav).toContain("BRAND.nav.athlete.trials");
    expect(nav).not.toMatch(/href:\s*["'`]\/app\/arena["'`]/);
  });

  it("keeps trials and metronome routes available", () => {
    expect(readSrc("src/app/app/trials/page.tsx")).toContain("/app/game-modes");
    expect(readSrc("src/app/app/metronome/page.tsx")).toContain("MetronomeModeScreen");
  });

  it("does not add a fifth bottom-nav tab", () => {
    const nav = readSrc("src/components/nav/athlete-nav.tsx");
    const hrefMatches = [...nav.matchAll(/href:\s*"\/app[^"]*"/g)].map((match) => match[0]);
    expect(hrefMatches).toEqual([
      'href: "/app"',
      'href: "/app/grade"',
      'href: "/app/progress"',
      'href: "/app/game-modes"',
    ]);
  });

  it("enters Arena from the Arcade hub and returns to Arcade", () => {
    const surfaces = readSrc("src/components/game-modes/arcade-mode-surfaces.tsx");
    expect(surfaces).toContain("<ArenaSocialEntry />");
    expect(surfaces).toContain('href={"/app/arena" as Route}');
    const home = readSrc("src/components/arena/arena-home-screen.tsx");
    expect(home).toContain('back={{ href: "/app/game-modes" as Route, label: "Arcade" }}');
  });

  it("assigns every Arena social mode to exactly one existing Arcade lane", () => {
    const laneIds = new Set(ARCADE_COMPETITION_LANES.map((lane) => lane.id));
    for (const mode of ARENA_SOCIAL_MODES) {
      expect(laneIds.has(mode.lane)).toBe(true);
      expect(mode.href.startsWith("/app/arena")).toBe(true);
      expect(mode.detail).not.toMatch(/\$|cash|prize|purse|payout|wager/i);
    }
    expect(ARENA_SOCIAL_MODES.find((mode) => mode.id === "party")?.lane).toBe("open");
    expect(ARENA_SOCIAL_MODES.find((mode) => mode.id === "crew")?.lane).toBe("crew");
    expect(getArcadeCompetitionLane("open").name).toBe("Open");
    expect(() => getArcadeCompetitionLane("nope" as never)).toThrow();
  });

  it("uses the Arena home copy and empty-board CTA", () => {
    expect(COPY.arena.title).toBe("VANTA ARENA");
    expect(COPY.arena.subtitle).toBe("Compete. Set records. Run it back.");
    expect(COPY.arena.emptyBoard).toBe("Your first score starts the board.");
    expect(COPY.arena.playCta).toBe("Play a Game");

    const home = readSrc("src/components/arena/arena-home-screen.tsx");
    expect(home).toContain("COPY.arena.emptyBoard");
    expect(home).toContain("COPY.arena.playCta");
    expect(home).toContain("/app/arena/play");
    expect(home).toContain("/app/arena/challenge");
    expect(home).toContain("/app/arena/event");
    expect(home).toContain("/app/arena/crew");
    expect(home).toContain("/app/arena/season");
    expect(home).toContain("/app/arena/rankings");
    expect(COPY.arena.rankings.title).toBe("Rankings");
    expect(COPY.arena.crew.title).toBe("Crews");
    expect(COPY.arena.season.title).toBe("Season");
  });
});
