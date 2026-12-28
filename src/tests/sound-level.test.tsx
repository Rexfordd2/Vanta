// @vitest-environment jsdom
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  LEVEL_FLOOR_DBFS,
  PROPOSED_LOUDNESS_RULES,
  SHOUT_CUE_RULES,
  calibrateRoom,
  createFakeLevelSource,
  createOnsetDetector,
  dbfsOf,
  judgeShoutRound,
  rmsOf,
  summarizeShout,
  type LevelFrame,
  type SoundOnset,
} from "@/lib/voice/sound-level";
import { LoudnessLabPanel } from "@/components/voice/loudness-lab-panel";

const root = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(resolve(root, p), "utf8");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === "tests" ? [] : sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

const onsetsOf = (frames: readonly LevelFrame[], threshold: number): SoundOnset[] => {
  const detector = createOnsetDetector(threshold);
  return frames.flatMap(frame => {
    const onset = detector.push(frame);
    return onset ? [onset] : [];
  });
};

describe("sound level maths", () => {
  it("turns samples into a level", () => {
    expect(rmsOf([])).toBe(0);
    expect(rmsOf([0.5, -0.5, 0.5, -0.5])).toBeCloseTo(0.5);
    expect(dbfsOf(1)).toBe(0);
    expect(dbfsOf(0.1)).toBeCloseTo(-20);
    expect(dbfsOf(0)).toBe(LEVEL_FLOOR_DBFS);
    expect(dbfsOf(Number.NaN)).toBe(LEVEL_FLOOR_DBFS);
    expect(dbfsOf(4)).toBe(0);
  });

  it("learns the room from the median, so one bump does not move it", () => {
    const frames = createFakeLevelSource([
      { dbfs: -55, forMs: 800 },
      { dbfs: -10, forMs: 60 },
      { dbfs: -55, forMs: 800 },
    ]).frames();
    const room = calibrateRoom(frames);
    expect(room).toEqual({ status: "ready", roomDbfs: -55, thresholdDbfs: -55 + PROPOSED_LOUDNESS_RULES.marginDb });
  });

  it("refuses a noisy room and a too-short listen", () => {
    expect(calibrateRoom(createFakeLevelSource([{ dbfs: -20, forMs: 2000 }]).frames()).status).toBe("too_noisy");
    expect(calibrateRoom(createFakeLevelSource([{ dbfs: -55, forMs: 400 }]).frames()).status).toBe("not_enough");
    expect(calibrateRoom([]).status).toBe("not_enough");
  });
});

describe("onset detector", () => {
  const threshold = -40;

  it("reports a held sound once, at the first loud frame", () => {
    const frames = createFakeLevelSource(
      [
        { dbfs: -55, forMs: 200 },
        { dbfs: -12, forMs: 300 },
        { dbfs: -55, forMs: 200 },
      ],
      { startAtMs: 1000 },
    ).frames();
    expect(onsetsOf(frames, threshold)).toEqual([{ startedAtMs: 1200, peakDbfs: -12 }]);
  });

  it("ignores a click shorter than the hold time", () => {
    const frames = createFakeLevelSource([
      { dbfs: -55, forMs: 200 },
      { dbfs: -5, forMs: 20 },
      { dbfs: -55, forMs: 200 },
    ]).frames();
    expect(onsetsOf(frames, threshold)).toEqual([]);
  });

  it("does not start a second sound inside the refractory time", () => {
    const frames = createFakeLevelSource([
      { dbfs: -12, forMs: 100 },
      { dbfs: -55, forMs: 100 },
      { dbfs: -12, forMs: 100 },
      { dbfs: -55, forMs: 400 },
      { dbfs: -12, forMs: 100 },
    ]).frames();
    expect(onsetsOf(frames, threshold).map(o => o.startedAtMs)).toEqual([0, 700]);
  });

  it("the fake source can be stopped part way", () => {
    const source = createFakeLevelSource([{ dbfs: -55, forMs: 1000 }]);
    const seen: LevelFrame[] = [];
    source.start(frame => {
      seen.push(frame);
      if (seen.length === 3) source.stop();
    });
    expect(seen).toHaveLength(3);
    expect(source.kind).toBe("fake");
  });
});

describe("Shout on Cue judge", () => {
  it("scores the first answer inside the window", () => {
    expect(judgeShoutRound(1000, [{ startedAtMs: 1400, peakDbfs: -10 }])).toEqual({ status: "hit", elapsedMs: 400, peakDbfs: -10 });
  });

  it("calls a sound before the cue, or too soon after it, early", () => {
    expect(judgeShoutRound(1000, [{ startedAtMs: 800, peakDbfs: -10 }]).status).toBe("early");
    expect(judgeShoutRound(1000, [{ startedAtMs: 1000 + SHOUT_CUE_RULES.minPlausibleMs - 1, peakDbfs: -10 }]).status).toBe("early");
  });

  it("ignores old room noise long before the cue", () => {
    expect(judgeShoutRound(10_000, [{ startedAtMs: 1000, peakDbfs: -10 }, { startedAtMs: 10_500, peakDbfs: -9 }]).status).toBe("hit");
  });

  it("misses with no sound or a sound after the window", () => {
    expect(judgeShoutRound(0, []).status).toBe("missed");
    expect(judgeShoutRound(0, [{ startedAtMs: SHOUT_CUE_RULES.responseWindowMs + 1, peakDbfs: -10 }]).status).toBe("missed");
  });

  it("summarises with a median only from three hits, labelled as an estimate", () => {
    const two = summarizeShout([
      { status: "hit", elapsedMs: 300, peakDbfs: -10 },
      { status: "hit", elapsedMs: 500, peakDbfs: -10 },
    ]);
    expect(two.medianMs).toBeNull();
    const four = summarizeShout([
      { status: "hit", elapsedMs: 300, peakDbfs: -10 },
      { status: "hit", elapsedMs: 500, peakDbfs: -10 },
      { status: "hit", elapsedMs: 400, peakDbfs: -10 },
      { status: "hit", elapsedMs: 600, peakDbfs: -10 },
      { status: "early", elapsedMs: -20 },
      { status: "missed" },
    ]);
    expect(four).toMatchObject({ rounds: 6, hits: 4, early: 1, missed: 1, medianMs: 450, label: "sound-level-estimated" });
  });
});

describe("microphone stays off", () => {
  it("has no audio capture or audio graph anywhere in the app", () => {
    for (const file of sourceFiles(resolve(root, "src"))) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/getUserMedia\(\{[^)]*audio:\s*(true|\{)/);
      expect(text, file).not.toMatch(/createMediaStreamSource|createAnalyser/);
    }
    expect(read("next.config.ts")).toContain("microphone=()");
  });

  it("the sound level file has only the fake source", () => {
    const text = read("src/lib/voice/sound-level.ts");
    expect(text).toMatch(/readonly kind: "fake"/);
    expect(text).not.toMatch(/AudioContext|navigator\./);
  });

  it("matches the GameSpeed copy when both repos are side by side", () => {
    const other = resolve(root, "../gamespeed/src/input/soundLevel.ts");
    if (!existsSync(other)) return;
    expect(read("src/lib/voice/sound-level.ts")).toBe(readFileSync(other, "utf8"));
  });
});

describe("Shout on Cue panel", () => {
  it("runs on fake levels and never asks for the microphone", () => {
    const getUserMedia = vi.fn();
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
    render(<LoudnessLabPanel />);
    fireEvent.click(screen.getByTestId("loudness-noisy-room"));
    expect(screen.getByTestId("loudness-room").textContent).toContain("Too noisy");
    fireEvent.click(screen.getByTestId("loudness-quiet-room"));
    expect(screen.getByTestId("loudness-room").textContent).toContain("Room ready");
    fireEvent.click(screen.getByTestId("loudness-shout"));
    fireEvent.click(screen.getByTestId("loudness-show-cue"));
    fireEvent.click(screen.getByTestId("loudness-shout"));
    fireEvent.click(screen.getByTestId("loudness-show-cue"));
    fireEvent.click(screen.getByTestId("loudness-shout-early"));
    const items = screen.getByTestId("loudness-outcomes").textContent!;
    expect(items).toContain("Too early");
    expect(items).toMatch(/Heard at \d+ ms/);
    expect(screen.getByTestId("loudness-summary").textContent).toContain("1 heard, 2 early, 0 missed");
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});
