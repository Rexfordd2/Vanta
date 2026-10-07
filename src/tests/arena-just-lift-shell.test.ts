import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { COPY } from "@/config/brand";
import { listChallengesForMode } from "@/lib/game/training-game-config";
import { listChallengeTemplates } from "@/lib/game/challenge-templates";

const root = process.cwd();

function readSrc(relativePath: string): string {
  return readFileSync(resolve(root, relativePath), "utf8");
}

describe("just lift arena shell", () => {
  it("adds the Arena Just Lift game route without removing the working challenges page", () => {
    expect(readSrc("src/app/app/arena/games/just-lift/page.tsx")).toContain(
      "JustLiftHubScreen"
    );
    expect(readSrc("src/app/app/game-modes/just-lift/page.tsx")).toContain(
      "GameModeDetailScreen"
    );
    expect(listChallengesForMode("just-lift").length).toBeGreaterThanOrEqual(4);
    expect(listChallengeTemplates().some((row) => row.slug === "tempo-squat")).toBe(
      true
    );
  });

  it("keeps the result screen simple and rejects max-out copy", () => {
    const result = readSrc("src/components/arena/just-lift-result-screen.tsx");
    expect(result).toContain("Run it back");
    expect(result).toContain("Challenge someone");
    expect(result).toContain("Share result");
    expect(result).toContain("Replay");
    expect(result).not.toMatch(/percentile/i);
    expect(result).not.toMatch(/1RM|one-rep max|max out/i);
    expect(readSrc("src/components/arena/just-lift-hub-screen.tsx")).toContain(
      "JUST_LIFT_SAFETY_COPY"
    );
    expect(COPY.arena.justLift.title).toBe("JUST LIFT");
  });

  it("points Arena play at the new Just Lift game", () => {
    expect(readSrc("src/lib/arena/game-pack.ts")).toContain(
      '"/app/arena/games/just-lift"'
    );
  });
});
