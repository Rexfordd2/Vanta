import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  LIVE_BEAT_CAMERA_DELAY_MS,
  createLiveRepCounter,
  liveBeatConfig,
  summarizeLiveBeat,
} from "@/lib/game/live-beat";

const readSrc = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("live beat rep counter", () => {
  it("counts a rep each time a squat starts after standing", () => {
    const counter = createLiveRepCounter(60);
    expect(counter.update(true, 1_000)).toBe(1_000 - LIVE_BEAT_CAMERA_DELAY_MS);
    expect(counter.update(true, 1_100)).toBeNull();
    expect(counter.update(false, 1_500)).toBeNull();
    expect(counter.update(true, 2_000)).toBe(2_000 - LIVE_BEAT_CAMERA_DELAY_MS);
  });

  it("ignores a flicker faster than half a beat", () => {
    const counter = createLiveRepCounter(60);
    counter.update(true, 1_000);
    counter.update(false, 1_100);
    expect(counter.update(true, 1_200)).toBeNull();
  });
});

describe("live beat score", () => {
  it("scores reps on the beat higher than reps between beats", () => {
    const cfg = liveBeatConfig(60, 0);
    const onBeat = summarizeLiveBeat([1_000, 2_000, 3_000, 4_000], cfg);
    const offBeat = summarizeLiveBeat([1_300, 2_300, 3_300, 4_300], cfg);
    expect(onBeat.reps).toBe(4);
    expect(onBeat.onBeatScore).toBeGreaterThan(offBeat.onBeatScore);
    expect(onBeat.averageMissMs).toBe(0);
    expect(summarizeLiveBeat([], cfg)).toEqual({ reps: 0, onBeatScore: 0, averageMissMs: null });
  });
});

describe("live beat page", () => {
  const page = readSrc("src/app/app/arena/games/[gameSlug]/live/page.tsx");
  const panel = readSrc("src/components/arena/live-beat-practice-panel.tsx");

  it("opens only for Beat Drop, with both switches on, for adults", () => {
    expect(page).toContain('gameSlug !== "beat-drop"');
    expect(page).toContain("liveMovementGamesEnabled()");
    expect(page).toContain("getArenaAdultBetaAccessAction");
  });

  it("saves nothing and says the clip is still the grade", () => {
    expect(panel).not.toMatch(/Action\(|MediaRecorder|fetch\(|sendBeacon/);
    expect(panel).toMatch(/Nothing is recorded or saved/);
    expect(panel).toMatch(/uploaded clip is still/);
    expect(panel).toContain("Camera on");
  });
});
