// @vitest-environment jsdom

/**
 * Live Beat v2 screen with a fake camera hook, a fake audio clock and the real
 * movement engine fed made-up frames. Checks the wiring: setup choices, the
 * count-in, on-beat squats, pause and resume with a new count-in, the sound
 * being stopped by the phone, the camera going off mid-set, and the results
 * labels. Not a real phone, camera or speaker.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import fixtures from "./fixtures/movement-engine-v2.json";
import type { LiveMovementFrame } from "@/components/arena/use-live-movement-camera";
import { createMovementEngine } from "@/lib/capture/movement-engine";
import { LIVE_BEAT_JUDGE_VERSION } from "@/lib/game/live-beat-judge";

const fake = vi.hoisted(() => ({
  onFrame: null as null | ((frame: LiveMovementFrame) => void),
  onInterrupted: null as null | ((reason: string) => void),
  start: vi.fn(async () => null as string | null),
  stop: vi.fn(),
  cameraOn: true,
}));

vi.mock("@/components/arena/use-live-movement-camera", () => ({
  useLiveMovementCamera: (options: {
    onFrame: (frame: LiveMovementFrame) => void;
    onInterrupted: (reason: string) => void;
  }) => {
    fake.onFrame = options.onFrame;
    fake.onInterrupted = options.onInterrupted;
    return {
      videoRef: { current: null },
      cameraOn: fake.cameraOn,
      start: fake.start,
      stop: fake.stop,
      recalibrate: vi.fn(),
      getDiagnostics: () => null,
      getState: () => null,
      getVideoMediaTimeS: () => null,
    };
  },
}));
vi.mock("@/components/arena/movement-diagnostics-panel", () => ({ MovementDiagnosticsPanel: () => null }));

import { LiveBeatArenaPanel, LiveBeatResultsView, LIVE_BEAT_COPY } from "@/components/arena/live-beat-arena-panel";

/* A fake AudioContext whose clock is performance.now() (faked by vitest). */
const contexts: FakeAudioContext[] = [];
const scheduled: number[] = [];
class FakeAudioContext {
  state: AudioContextState = "running";
  outputLatency = 0;
  baseLatency = 0;
  destination = {};
  private listeners = new Set<() => void>();
  constructor() {
    contexts.push(this);
  }
  get currentTime() {
    return performance.now() / 1000;
  }
  getOutputTimestamp() {
    return { contextTime: this.currentTime, performanceTime: performance.now() };
  }
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
  addEventListener(_: string, fn: () => void) {
    this.listeners.add(fn);
  }
  removeEventListener(_: string, fn: () => void) {
    this.listeners.delete(fn);
  }
  interrupt() {
    this.state = "interrupted" as AudioContextState;
    for (const fn of this.listeners) fn();
  }
  createGain() {
    const node = { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: (n: unknown) => n };
    return node;
  }
  createOscillator() {
    const node = {
      frequency: { value: 0 },
      onended: null as null | (() => void),
      connect: (n: unknown) => n,
      start: (at: number) => scheduled.push(at),
      stop: vi.fn(),
    };
    return node;
  }
}

type Pose = { rise?: number; hipRise?: number; lean?: number };
const BODY = fixtures.body;
function landmarks(pose: Pose | null) {
  if (!pose) return null;
  const torso = BODY.hy - BODY.sy;
  const sx = BODY.sx + (pose.lean ?? 0) * BODY.sw;
  const sy = BODY.sy - (pose.rise ?? 0) * torso;
  const hy = BODY.hy - (pose.hipRise ?? 0) * torso;
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
  points[11] = { x: 1 - (sx - BODY.sw / 2), y: sy, visibility: 0.9 };
  points[12] = { x: 1 - (sx + BODY.sw / 2), y: sy, visibility: 0.9 };
  points[23] = { x: 1 - (sx - BODY.sw / 2), y: hy, visibility: 0.9 };
  points[24] = { x: 1 - (sx + BODY.sw / 2), y: hy, visibility: 0.9 };
  return points;
}

let engine = createMovementEngine({ sensitivity: "medium" });
/** Feeds 30 fps frames until `ms` from now, picking the pose for each frame. */
function frames(ms: number, pose: (now: number) => Pose | null) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    vi.advanceTimersByTime(33);
    const now = performance.now();
    const lm = landmarks(pose(now));
    const { state, event } = engine.update(lm, now);
    act(() => fake.onFrame?.({ state, event, landmarks: lm, now, detected: true, mediaTimeS: now / 1000 }));
  }
}

async function startSet() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Turn on camera" }));
  });
  // Stand still to calibrate; the set starts once the engine is ready.
  frames(1500, () => ({}));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "performance"] });
  vi.setSystemTime(0);
  (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext;
  engine = createMovementEngine({ sensitivity: "medium" });
  contexts.length = 0;
  scheduled.length = 0;
  fake.start.mockClear();
  fake.stop.mockClear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Live Beat screen", () => {
  it("offers the three counted movements and lists the ones the camera can't count", () => {
    render(<LiveBeatArenaPanel game="beat-drop" />);
    for (const label of ["Squat", "Jump", "Side step"]) expect(screen.getByRole("button", { name: new RegExp(label, "i") })).toBeTruthy();
    const list = screen.getByTestId("live-beat-unsupported").textContent ?? "";
    expect(list).toMatch(/Jumping jack/);
    expect(list).toMatch(/Push-up/);
    expect(list).toMatch(/Lunge/);
  });

  it("limits Just Lift to its exercises", () => {
    render(<LiveBeatArenaPanel game="just-lift" defaultMovement="jump" allowedMovements={["squat", "jump"]} />);
    expect(screen.queryByRole("button", { name: /side step/i })).toBeNull();
    expect(screen.getByTestId("live-beat-arena").getAttribute("data-game")).toBe("just-lift");
  });

  it("plays a count-in, then times squats on the beat and shows the results as estimates", async () => {
    render(<LiveBeatArenaPanel game="beat-drop" defaultBpm={60} />);
    await startSet();
    expect(contexts).toHaveLength(1);
    // The first clicks are the count-in; the reps count shows the count-in number.
    frames(1200, () => ({}));
    expect(screen.getByText("Count-in")).toBeTruthy();
    // Find the first scored beat from what was scheduled: count-in is 4 beats, 1 s apart.
    const firstBeatMs = scheduled[0]! * 1000 + 4000;
    frames(firstBeatMs - performance.now(), () => ({}));
    // Squat on each of the next 4 beats.
    for (let k = 0; k < 4; k += 1) {
      const beat = firstBeatMs + k * 1000;
      frames(beat + 950 - performance.now(), (now) => (now >= beat && now < beat + 350 ? { rise: -0.6 } : {}));
    }
    expect(screen.getByTestId("live-beat-reps").textContent).toBe("4");
    expect(screen.getByTestId("live-beat-call").textContent).toMatch(/On time/);
    expect(screen.getByTestId("live-beat-streak").textContent).toMatch(/4/);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    });
    const results = screen.getByTestId("live-beat-results").textContent ?? "";
    expect(results).toContain(LIVE_BEAT_COPY.estimate);
    expect(results).toContain(LIVE_BEAT_COPY.timing);
    expect(fake.stop).toHaveBeenCalled();
  });

  it("pauses when the phone stops the sound and resumes with a new count-in", async () => {
    render(<LiveBeatArenaPanel game="beat-drop" defaultBpm={60} />);
    await startSet();
    frames(2000, () => ({}));
    act(() => contexts[0]!.interrupt());
    expect(screen.getByText(LIVE_BEAT_COPY.audioStopped)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Resume" })).toBeTruthy();
    const before = scheduled.length;
    // Moving while paused counts nothing.
    frames(1500, (now) => (Math.floor(now / 500) % 2 ? { rise: -0.6 } : {}));
    expect(scheduled.length).toBe(before);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    });
    frames(600, () => ({}));
    expect(scheduled.length).toBeGreaterThan(before);
    expect(screen.getByText("Count-in")).toBeTruthy();
  });

  it("ends the set and keeps the results when the camera goes off", async () => {
    render(<LiveBeatArenaPanel game="beat-drop" defaultBpm={60} />);
    await startSet();
    frames(1000, () => ({}));
    act(() => fake.onInterrupted?.("The camera stopped."));
    expect(screen.getByTestId("live-beat-results")).toBeTruthy();
    expect(screen.getByText("The camera stopped.")).toBeTruthy();
  });

  it("shows a camera error and stays on setup", async () => {
    fake.start.mockResolvedValueOnce("Camera permission was denied.");
    render(<LiveBeatArenaPanel game="beat-drop" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Turn on camera" }));
    });
    expect(screen.getByText("Camera permission was denied.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Turn on camera" })).toBeTruthy();
  });
});

describe("Live Beat results", () => {
  it("labels every number as an estimate and never grades the movement", () => {
    render(
      <LiveBeatResultsView
        results={{
          version: LIVE_BEAT_JUDGE_VERSION,
          movement: "squat",
          bpm: 72,
          completedReps: 10,
          scoredReps: 9,
          onTime: 6,
          early: 2,
          late: 1,
          timingAccuracy: 82,
          meanAbsDeviationMs: 61,
          meanSignedDeviationMs: -12,
          meanEarlyMs: 140,
          meanLateMs: 120,
          bestStreak: 5,
          missedBeats: 3,
          targetBeats: 12,
          repPaceSpreadMs: 48,
          rejected: { partial: 2, duplicate: 1, sameSide: 0, lowTracking: 1, offGrid: 0, trackingLost: 1 },
          trackingInterruptions: 1,
          clockDriftMs: 4,
          pauses: 1,
          endedEarly: false,
          estimate: true,
        }}
      />
    );
    const text = screen.getByTestId("live-beat-results").textContent ?? "";
    expect(screen.getByTestId("live-beat-accuracy").textContent).toMatch(/82/);
    expect(text).toContain(LIVE_BEAT_COPY.estimate);
    expect(text).toContain(LIVE_BEAT_COPY.timing);
    expect(text).not.toMatch(/form|technique|depth/i);
  });
});
