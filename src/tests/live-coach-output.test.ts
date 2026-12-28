import { describe, expect, it, vi } from "vitest";
import {
  createLiveCoachOutputs,
  DEFAULT_LIVE_COACH_OUTPUT,
  type SpeechAdapter,
} from "@/lib/capture/live-coach-output";
import type { LiveCoachCue } from "@/lib/capture/live-coach-engine";

const cue: LiveCoachCue = {
  cueId: "own_the_load",
  faultId: "knees_caving_on_load",
  faultName: "Knees caving",
  severity: "critical",
  priority: 1,
  text: "Own the load.",
  shownAtMs: 1000,
};

function fakeSpeech() {
  const handlers: { onEnd: () => void; onInterrupted: () => void }[] = [];
  const adapter: SpeechAdapter & { spoken: string[]; cancels: number } = {
    spoken: [],
    cancels: 0,
    speak(text, h) {
      this.spoken.push(text);
      handlers.push(h);
    },
    cancel() {
      this.cancels += 1;
    },
  };
  return { adapter, handlers };
}

describe("live coach outputs", () => {
  it("is visual only by default: no speech, no vibration", () => {
    const { adapter } = fakeSpeech();
    const pulse = vi.fn();
    const outputs = createLiveCoachOutputs({ speech: adapter, haptics: { pulse } });
    outputs.deliver(cue, DEFAULT_LIVE_COACH_OUTPUT);
    expect(adapter.spoken).toEqual([]);
    expect(pulse).not.toHaveBeenCalled();
  });

  it("speaks and vibrates only when turned on, and silent mode overrides both", () => {
    const { adapter } = fakeSpeech();
    const pulse = vi.fn();
    const outputs = createLiveCoachOutputs({ speech: adapter, haptics: { pulse } });
    outputs.deliver(cue, { silent: false, speech: true, haptics: true });
    expect(adapter.spoken).toEqual(["Own the load."]);
    expect(pulse).toHaveBeenCalledTimes(1);
    outputs.deliver(cue, { silent: true, speech: true, haptics: true });
    expect(adapter.spoken).toHaveLength(1);
    expect(pulse).toHaveBeenCalledTimes(1);
  });

  it("speech interruption: a new cue or a cancel stops speech and is counted, never queued", () => {
    const { adapter, handlers } = fakeSpeech();
    const outputs = createLiveCoachOutputs({ speech: adapter, haptics: null });
    const on = { silent: false, speech: true, haptics: false };
    outputs.deliver(cue, on);
    outputs.deliver({ ...cue, cueId: "b", text: "Stay tall." }, on);
    expect(adapter.cancels).toBeGreaterThanOrEqual(1);
    expect(outputs.stats().speechInterrupted).toBe(1);
    handlers[1]!.onInterrupted();
    expect(outputs.stats().speechInterrupted).toBe(2);
    outputs.cancel();
    expect(outputs.stats().speechInterrupted).toBe(2);
  });

  it("a browser speech error does not throw", () => {
    const outputs = createLiveCoachOutputs({
      speech: {
        speak() {
          throw new Error("not allowed");
        },
        cancel() {},
      },
      haptics: null,
    });
    expect(() => outputs.deliver(cue, { silent: false, speech: true, haptics: false })).not.toThrow();
    expect(outputs.stats().speechInterrupted).toBe(1);
  });

  it("reports what the browser supports", () => {
    expect(createLiveCoachOutputs({ speech: null, haptics: null }).supports()).toEqual({ speech: false, haptics: false });
  });

  it("never asks for the microphone", () => {
    const getUserMedia = vi.fn();
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    const { adapter } = fakeSpeech();
    createLiveCoachOutputs({ speech: adapter, haptics: null }).deliver(cue, { silent: false, speech: true, haptics: false });
    expect(getUserMedia).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
