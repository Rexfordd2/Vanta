import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FLAGS } from "@/config/feature-flags";
import { arenaDisplayLabel } from "@/lib/arena/display-identity";
import { listLiveArenaGamePack } from "@/lib/arena/game-pack";
import { buildArenaHomeSnapshot, type ArenaHomeSnapshot } from "@/lib/arena/home-snapshot";
import { ARENA_EVENT_POLL_MS } from "@/lib/arena/event-ui";
import { ARENA_ROOM_POLL_MS } from "@/lib/arena/party-ui";

const root = process.cwd();

function readSrc(relativePath: string): string {
  return readFileSync(resolve(root, relativePath), "utf8");
}

describe("arena production hardening invariants", () => {
  it("keeps Arena behind the game-mode flag in default production config", () => {
    expect(FLAGS.gameMode).toBe(false);
    expect(FLAGS.liveCamera).toBe(false);
    expect(FLAGS.demoMode).toBe(false);
  });

  it("ships six phone-playable live games and no hardware-required live game", () => {
    const live = listLiveArenaGamePack();
    expect(live.map((game) => game.slug)).toEqual([
      "just-lift",
      "perfect-rep",
      "flight",
      "launch",
      "react",
      "beat-drop",
    ]);
    for (const game of live) {
      expect(game.availability).toBe("live");
      expect(game.hardwareAdapters.every((adapter) => adapter.available === false)).toBe(true);
    }
  });

  it("builds a lightweight home snapshot without video payloads", () => {
    const snapshot: ArenaHomeSnapshot = buildArenaHomeSnapshot([]);
    expect(snapshot).not.toHaveProperty("videoUrl");
    expect(JSON.stringify(snapshot)).not.toMatch(/video|storage_path|full_name/i);
    const home = readSrc("src/lib/arena/home-snapshot.ts");
    expect(home).not.toMatch(/rep_captures|video_path|storage_path/);
    const page = readSrc("src/app/app/arena/page.tsx");
    expect(page).toContain("listPersonalChallengeAttemptsAction(50)");
    expect(page).not.toContain("listPersonalChallengeAttemptsAction(200)");
  });

  it("defaults public identity to a generic label for minors and non-opt-in adults", () => {
    expect(
      arenaDisplayLabel({
        displayName: "Legal Kid",
        ageBand: "16_to_17",
        profileSharingEnabled: true,
      })
    ).toBe("Athlete");
    expect(
      arenaDisplayLabel({
        displayName: "Alex",
        ageBand: "18_plus",
        profileSharingEnabled: false,
      })
    ).toBe("Athlete");
  });

  it("keeps spectator boards on polling with optional Realtime, not Realtime-only", () => {
    expect(ARENA_ROOM_POLL_MS).toBeGreaterThanOrEqual(2000);
    expect(ARENA_EVENT_POLL_MS).toBeGreaterThanOrEqual(2000);
    expect(readSrc("src/components/arena/arena-room-display-screen.tsx")).toContain(
      "Polling remains the source of truth"
    );
    expect(readSrc("src/components/arena/arena-event-display-screen.tsx")).toContain(
      "Polling remains the source of truth"
    );
  });

  it("does not add wagering, fantasy, or battle-pass product surfaces", () => {
    const home = readSrc("src/components/arena/arena-home-screen.tsx");
    const season = readSrc("src/components/arena/arena-season-screen.tsx");
    expect(home).not.toMatch(/wagering|battle pass|fantasy league|stripe checkout/i);
    expect(season).not.toMatch(/wagering|battle pass|fantasy league|stripe checkout/i);
    expect(readSrc("src/config/brand.ts")).toContain("No cash prizes.");
  });
});
