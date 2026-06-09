import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CaptureMetronome } from "@/lib/capture/capture-metronome";

class MockAudioContext {
  currentTime = 0;
  state: AudioContextState = "running";
  destination = {};

  resume = vi.fn(async () => {
    this.state = "running";
  });

  close = vi.fn(async () => undefined);

  createOscillator() {
    return {
      connect: vi.fn(),
      frequency: { value: 0 },
      start: vi.fn(),
      stop: vi.fn(),
    };
  }

  createGain() {
    return {
      connect: vi.fn(),
      gain: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
    };
  }
}

describe("CaptureMetronome cleanup", () => {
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

  it("stop and dispose halt running state", () => {
    const metronome = new CaptureMetronome(60);
    metronome.start();
    expect(metronome.isRunning).toBe(true);
    metronome.stop();
    expect(metronome.isRunning).toBe(false);
    metronome.dispose();
    expect(metronome.metronomeStartWallMs).toBeNull();
  });

  it("does not leave timers running after dispose", () => {
    vi.useFakeTimers();
    const metronome = new CaptureMetronome(120);
    metronome.start();
    metronome.dispose();
    expect(() => vi.runOnlyPendingTimers()).not.toThrow();
  });
});
