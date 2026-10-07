import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND, COPY } from "@/config/brand";

const root = process.cwd();

function readSrc(relativePath: string): string {
  return readFileSync(resolve(root, relativePath), "utf8");
}

describe("arena shell contract", () => {
  it("occupies the existing game-mode nav slot as Arena", () => {
    expect(BRAND.nav.athlete.arena).toBe("Arena");
    expect(BRAND.gameMode).toBe("Vanta Trials");

    const nav = readSrc("src/components/nav/athlete-nav.tsx");
    expect(nav).toContain('href: "/app/arena"');
    expect(nav).toContain("BRAND.nav.athlete.arena");
    expect(nav).toContain("Trophy");
    expect(nav).not.toMatch(/href:\s*["'`]\/app\/game-modes["'`]/);
    expect(nav).not.toMatch(/label:\s*["'`]Trials["'`]/);
  });

  it("keeps trials and metronome routes available", () => {
    expect(readSrc("src/app/app/trials/page.tsx")).toContain("/app/game-modes/just-lift");
    expect(readSrc("src/app/app/metronome/page.tsx")).toContain("MetronomeModeScreen");
  });

  it("does not add a fifth bottom-nav tab", () => {
    const nav = readSrc("src/components/nav/athlete-nav.tsx");
    const hrefMatches = [...nav.matchAll(/href:\s*"\/app[^"]*"/g)].map((match) => match[0]);
    expect(hrefMatches).toEqual([
      'href: "/app"',
      'href: "/app/grade"',
      'href: "/app/progress"',
      'href: "/app/arena"',
    ]);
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
