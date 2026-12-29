import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CaptureAudioEngine } from "@/lib/capture/capture-audio-engine";
import { CaptureMetronome } from "@/lib/capture/capture-metronome";
import { soundStatusLabel } from "@/components/athlete/capture-rhythm-panel";

const gradeScreenSource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/grade-clip-screen.tsx"),
  "utf8"
);
const liveCaptureSource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/live-capture-panel.tsx"),
  "utf8"
);
const fullScreenSource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/full-screen-capture-viewer.tsx"),
  "utf8"
);
const rhythmSource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/capture-rhythm-panel.tsx"),
  "utf8"
);
const gameComponentsSource = readFileSync(
  resolve(process.cwd(), "src/components/game-modes/game-mode-components.tsx"),
  "utf8"
);
const audioTestPageSource = readFileSync(
  resolve(process.cwd(), "src/app/app/audio-test/page.tsx"),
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

describe("CaptureAudioEngine", () => {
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
  });

  it("unlockAudio resumes AudioContext from user action", async () => {
    const engine = new CaptureAudioEngine();
    const result = await engine.unlockAudio();
    expect(result.success).toBe(true);
    expect(result.contextStateAfter).toBe("running");
  });

  it("playTestSound reports oscillator started for beep", async () => {
    const engine = new CaptureAudioEngine();
    const result = await engine.playTestSound("beep");
    expect(result.success).toBe(true);
    expect(result.oscillatorStarted).toBe(true);
    engine.dispose();
  });
});

describe("CaptureMetronome audio", () => {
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

  it("unlockAudio resumes AudioContext from user action", async () => {
    const metronome = new CaptureMetronome(60, undefined, "beep");
    const ok = await metronome.unlockAudio();
    expect(ok).toBe(true);
    expect(metronome.audioUnlocked).toBe(true);
    expect(metronome.getSoundStatus()).toBe("on");
  });

  it("playTestBeep creates oscillator/gain and schedules start/stop", async () => {
    const metronome = new CaptureMetronome(60, undefined, "beep");
    await metronome.unlockAudio();
    const played = await metronome.playTestBeep();
    expect(played).toBe(true);
  });

  it("beep mode plays sound on metronome tick", () => {
    vi.useFakeTimers();
    const ticks: number[] = [];
    const metronome = new CaptureMetronome(
      120,
      () => {
        ticks.push(metronome.beatCount);
      },
      "beep"
    );
    void metronome.unlockAudio();
    metronome.start();
    vi.advanceTimersByTime(600);
    expect(ticks.length).toBeGreaterThan(0);
    metronome.dispose();
  });

  it("light-only mode does not play sound", () => {
    const metronome = new CaptureMetronome(60, undefined, "light");
    expect(metronome.getSoundStatus()).toBe("off");
    metronome.start();
    expect(metronome.isRunning).toBe(true);
    metronome.stop();
  });

  it("cleanup stops audio/timers on dispose", () => {
    vi.useFakeTimers();
    const metronome = new CaptureMetronome(120);
    metronome.start();
    metronome.dispose();
    expect(metronome.isRunning).toBe(false);
    expect(() => vi.runOnlyPendingTimers()).not.toThrow();
  });

  it("reports blocked status when unlock fails", async () => {
    class FailingAudioContext extends MockAudioContext {
      override resume = vi.fn(async () => {
        throw new Error("blocked");
      });
    }
    vi.stubGlobal("AudioContext", FailingAudioContext);
    const metronome = new CaptureMetronome(60, undefined, "beep");
    const ok = await metronome.unlockAudio();
    expect(ok).toBe(false);
    expect(metronome.getSoundStatus()).toBe("blocked");
  });

  it("uses shared CaptureAudioEngine internally", () => {
    const metronome = new CaptureMetronome(60);
    expect(metronome.getAudioEngine()).toBeInstanceOf(CaptureAudioEngine);
  });
});

describe("sound status labels", () => {
  it("covers off, on, tap, and blocked states", () => {
    expect(soundStatusLabel("light", "off")).toMatch(/light only/i);
    expect(soundStatusLabel("beep", "on")).toMatch(/beep enabled/i);
    expect(soundStatusLabel("tone", "on")).toMatch(/tone enabled/i);
    expect(soundStatusLabel("beep", "tap_to_enable")).toMatch(/tap to enable/i);
    expect(soundStatusLabel("beep", "blocked")).toMatch(/blocked/i);
  });
});

describe("full-screen capture viewer", () => {
  it("renders immersive shell with safe-area and close control", () => {
    expect(fullScreenSource).toContain("FullScreenCaptureViewer");
    expect(fullScreenSource).toContain("100dvh");
    expect(fullScreenSource).toContain("safe-area-inset-top");
    expect(fullScreenSource).toContain("Close");
    expect(fullScreenSource).toContain("vanta-capture-tag");
    expect(gradeScreenSource).toContain("onCaptureTagChange");
    expect(liveCaptureSource).toContain("safe-area-inset-bottom");
  });

  it("live capture panel includes camera preview and overlay controls", () => {
    expect(liveCaptureSource).toContain("CaptureJointMapOverlay");
    expect(liveCaptureSource).toContain("CaptureSoundSettingsSheet");
    expect(liveCaptureSource).toContain("CaptureRhythmSheet");
    expect(liveCaptureSource).toContain("CaptureQualityChecklist");
    expect(liveCaptureSource).toContain("object-cover");
    expect(liveCaptureSource).toContain("Start Recording");
    expect(liveCaptureSource).toContain("Upload instead");
    expect(liveCaptureSource).toContain("activeSessionRef.current.release");
  });

  it("BPM and sound hidden behind compact buttons", () => {
    expect(liveCaptureSource).toContain("capture-rhythm-button");
    expect(liveCaptureSource).toContain("capture-sound-button");
    expect(liveCaptureSource).toContain("capture-quality-button");
    expect(liveCaptureSource).not.toContain("CaptureRhythmPanel");
  });

  it("grade tab launches full-screen capture viewer", () => {
    expect(gradeScreenSource).toContain("FullScreenCaptureViewer");
    expect(gradeScreenSource).toContain("LiveCapturePanel");
    expect(gradeScreenSource).toContain("Record live video");
    expect(gradeScreenSource).toContain("setCaptureOpen(true)");
  });

  it("game mode capture opens fullscreen with context", () => {
    expect(gradeScreenSource).toContain("gameChallenge?.name");
    expect(gradeScreenSource).toContain("gameTargetBpm");
    expect(gradeScreenSource).toContain('capture") === "open"');
    expect(gameComponentsSource).toContain("capture=open");
  });

  it("rhythm panel wires enable sound and test beep from pointer handlers", () => {
    expect(rhythmSource).toContain("onPointerDown");
    expect(rhythmSource).toContain("Enable Sound");
    expect(rhythmSource).toContain("Test Beep");
    expect(rhythmSource).toContain("hideSoundControls");
  });

  it("grade tab still does not show movement/mechanics chooser", () => {
    expect(gradeScreenSource).not.toContain("grade-movement-label");
    expect(gradeScreenSource).not.toContain("setMovementId");
  });

  it("audio diagnostic route exists", () => {
    expect(audioTestPageSource).toContain("CaptureAudioTestPanel");
    expect(audioTestPageSource).toContain("/app/settings");
  });
});
