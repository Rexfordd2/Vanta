import { describe, expect, it } from "vitest";
import {
  beatIntervalMsFromBpm,
  normalizeTrustedAutomaticBpm,
  suggestAlternateTrainingBpms,
} from "@/lib/music/bpm-training";
import { buildBeatGrid } from "@/lib/game/metronome";

describe("bpm-training", () => {
  it("rejects automatic BPM outside trusted 40–240 band", () => {
    expect(normalizeTrustedAutomaticBpm(35)).toBeNull();
    expect(normalizeTrustedAutomaticBpm(300)).toBeNull();
    expect(normalizeTrustedAutomaticBpm(120)).toBe(120);
  });

  it("suggests half-time when double maps inside trusted band", () => {
    const alts = suggestAlternateTrainingBpms(140);
    expect(alts).toContain(70);
  });

  it("selected-song BPM matches metronome beat interval (60000 / bpm)", () => {
    const bpm = 120;
    const grid = buildBeatGrid({
      bpm,
      subdivision: "1/1",
      beatsPerRep: 1,
      movementPhase: "full_rep",
    });
    expect(grid.beatIntervalMs).toBe(beatIntervalMsFromBpm(bpm));
    expect(grid.beatIntervalMs).toBe(500);
  });
});
