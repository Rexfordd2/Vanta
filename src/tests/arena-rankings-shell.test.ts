import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { COPY } from "@/config/brand";

const root = process.cwd();

function readSrc(relativePath: string): string {
  return readFileSync(resolve(root, relativePath), "utf8");
}

describe("arena rankings shell", () => {
  it("adds an authenticated rankings route with the three primary views", () => {
    expect(readSrc("src/app/app/arena/rankings/page.tsx")).toContain("ArenaRankingsScreen");
    const screen = readSrc("src/components/arena/arena-rankings-screen.tsx");
    expect(screen).toContain("COPY.arena.rankings.opponents");
    expect(screen).toContain("COPY.arena.rankings.event");
    expect(screen).toContain("COPY.arena.rankings.records");
    expect(COPY.arena.rankings.opponents).toBe("Friends / recent opponents");
    expect(COPY.arena.rankings.event).toBe("Local event");
    expect(COPY.arena.rankings.records).toBe("My records");
    expect(COPY.arena.rankings.noGlobal).toMatch(/no public global leaderboard/i);
  });

  it("does not ship a public global leaderboard, feed, or friend graph", () => {
    const actions = readSrc("src/app/app/arena-rankings-actions.ts");
    expect(actions).toContain("listArenaCompetitionMatchesForAthlete");
    expect(actions).not.toContain("arena_leaderboard_projection");
    expect(actions).not.toMatch(/friend_graph|followers|direct message|dm/i);
    const screen = readSrc("src/components/arena/arena-rankings-screen.tsx");
    expect(screen).not.toMatch(/biography|passport|full_name|videoUrl/i);
    expect(screen).not.toMatch(/confetti|casino|particle/i);
    expect(readSrc("src/components/arena/arena-home-screen.tsx")).toContain("/app/arena/rankings");
  });

  it("celebrates a new room record briefly then returns to the board", () => {
    const burst = readSrc("src/components/arena/arena-record-burst.tsx");
    expect(burst).toContain("ARENA_RECORD_HEADLINES");
    expect(burst).toContain("HEADLINE[kind]");
    expect(readSrc("src/lib/arena/records.ts")).toContain("NEW ROOM RECORD");
    expect(burst).toContain("ARENA_RECORD_BURST_MS");
    expect(burst).not.toMatch(/confetti|casino|particle/i);
    expect(readSrc("src/components/arena/arena-room-display-screen.tsx")).toContain(
      "ArenaRecordBurst"
    );
    expect(readSrc("src/components/arena/arena-room-screen.tsx")).toContain("ArenaRecordBurst");
  });
});
