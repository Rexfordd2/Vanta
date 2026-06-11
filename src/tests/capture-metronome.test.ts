import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CaptureMetronome } from "@/lib/capture/capture-metronome";

const metronomeSource = readFileSync(
  resolve(process.cwd(), "src/lib/capture/capture-metronome.ts"),
  "utf8"
);

class MockAudioContext {
  currentTime = 0;
  state: AudioContextState = "suspended";
  destination = {};

  resume = vi.fn(async () => {
    this.state = "running";
  });

  close = vi.fn(async () => undefined);

  createOscillator() {
    return {
      connect: vi.fn(),
      frequency: { value: 0 },
      type: "square",
      start: vi.fn(),
      stop: vi.fn(),
    };
  }

  createGain() {
    return {
      connect: vi.fn(),
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
    };
  }
}

describe("CaptureMetronome", () => {
  beforeEach(() => {
    vi.stubGlobal("AudioContext", MockAudioContext);
    Object.defineProperty(globalThis, "AudioContext", {
      configurable: true,
      writable: true,
      value: MockAudioContext,
    });
    if (typeof window !== "undefined") {
      Object.defineProperty(window, "AudioContext", {
        configurable: true,
        writable: true,
        value: MockAudioContext,
      });
    }
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("defaults to light sound mode", () => {
    const metronome = new CaptureMetronome(60);
    expect(metronome.getSoundMode()).toBe("light");
    expect(metronome.getSoundStatus()).toBe("off");
  });

  it("unlockAudio resumes AudioContext on user gesture", async () => {
    const metronome = new CaptureMetronome(60, undefined, "beep");
    const ok = await metronome.unlockAudio();
    expect(ok).toBe(true);
    expect(metronome.getSoundStatus()).toBe("on");
  });

  it("uses CaptureAudioEngine not duplicate wav logic", () => {
    expect(metronomeSource).toContain("CaptureAudioEngine");
    expect(metronomeSource).not.toContain("function createWavDataUri");
  });

  it("start/stop lifecycle", () => {
    vi.useFakeTimers();
    const metronome = new CaptureMetronome(120);
    metronome.start();
    expect(metronome.isRunning).toBe(true);
    metronome.stop();
    expect(metronome.isRunning).toBe(false);
    metronome.dispose();
  });
});
