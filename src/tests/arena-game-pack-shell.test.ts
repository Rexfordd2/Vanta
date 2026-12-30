import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ARENA_PACK_SLUGS } from "@/lib/arena/game-definition";
import { listLiveArenaGames } from "@/lib/arena/featured-games";

const root = process.cwd();

function readSrc(relativePath: string): string {
  return readFileSync(resolve(root, relativePath), "utf8");
}

describe("arena game pack shell", () => {
  it("exposes the six pack games from Arena without extra library chrome", () => {
    expect(listLiveArenaGames().map((game) => game.name.toUpperCase())).toEqual([
      "JUST LIFT",
      "PERFECT REP",
      "FLIGHT",
      "LAUNCH",
      "REACT",
      "BEAT DROP",
    ]);
    // Six shared games, plus the adults-only Collapse Runner and Move on Cue betas kept off this list.
    expect(ARENA_PACK_SLUGS).toHaveLength(8);
    const featured = readSrc("src/components/arena/arena-featured-games.tsx");
    expect(featured).toContain("showComing = false");
    expect(featured).toContain("Games");
  });

  it("keeps React timing on the device and persists the result later", () => {
    const play = readSrc("src/components/arena/arena-pack-attempt-screen.tsx");
    expect(play).toContain("performance.now()");
    expect(play).toContain("persistReactArenaAttemptAction");
    expect(play).not.toMatch(/fetch\(|navigator\.sendBeacon/);
    expect(readSrc("src/lib/arena/react-game.ts")).toContain("median");
  });

  it("does not present estimated vertical or official 10-yard time as live scores", () => {
    const hub = readSrc("src/components/arena/arena-pack-hub-screen.tsx");
    const pack = readSrc("src/lib/arena/game-pack.ts");
    expect(hub).not.toMatch(/force-plate-verified|official 10-yard/i);
    expect(pack).toContain("available: false");
    expect(pack).toContain("Phone Flight does not report force-plate jump height.");
    expect(pack).toContain("Phone Launch does not claim an official 10-yard time.");
  });
});
