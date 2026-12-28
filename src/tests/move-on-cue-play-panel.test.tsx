// @vitest-environment jsdom

/**
 * Move on Cue play screen with a fake camera hook and a fake frame clock.
 * Checks the wiring: camera denial, the cue's presentation time, pause and
 * screen-hidden handling, tracking loss at the cue, a held lean, and what is
 * sent to the server. Not a real phone or a real camera.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { LiveMovementFrame } from "@/components/arena/use-live-movement-camera";
import type { MovementEngineState, MovementEventV2 } from "@/lib/capture/movement-engine";

const fake = vi.hoisted(() => ({
  onFrame: null as null | ((frame: LiveMovementFrame) => void),
  onInterrupted: null as null | ((reason: string) => void),
  startResult: null as string | null,
  start: vi.fn(),
  stop: vi.fn(),
  recalibrate: vi.fn(),
  cameraOn: false,
  persist: vi.fn(),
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
      recalibrate: fake.recalibrate,
      getDiagnostics: () => null,
      getState: () => null,
      getVideoMediaTimeS: () => clock.now / 1000 - 0.04,
    };
  },
}));
vi.mock("@/components/arena/movement-diagnostics-panel", () => ({ MovementDiagnosticsPanel: () => null }));
vi.mock("@/app/app/arena-pack-actions", () => ({
  persistMoveOnCueAttemptAction: (input: unknown) => fake.persist(input),
}));

import { MoveOnCuePlayPanel } from "@/components/arena/move-on-cue-play-panel";
import { buildMoveCueRounds } from "@/lib/arena/move-on-cue";

const clock = { now: 0 };
const rafQueue: Array<(ts: number) => void> = [];

function state(over: Partial<MovementEngineState> = {}): MovementEngineState {
  return {
    status: "ready",
    calibrationProgress: 1,
    lane: 0,
    jump: false,
    squat: false,
    trackingQuality: "good",
    confidence: 0.9,
    calibration: "calibrated",
    calibrationStuck: false,
    ...over,
  };
}

function event(direction: MovementEventV2["direction"], over: Partial<MovementEventV2> = {}): MovementEventV2 {
  return {
    schema: "vanta.movement-event.v2",
    id: `mv-${clock.now}`,
    type: direction === "up" ? "jump" : direction === "down" ? "squat" : "lean",
    direction,
    startedAtMs: clock.now,
    detectedAtMs: clock.now,
    confidence: 0.9,
    calibration: "calibrated",
    inputSource: "camera",
    trackingQuality: "good",
    engineVersion: "movement-engine-v2",
    ...over,
  } as MovementEventV2;
}

function frame(over: { state?: Partial<MovementEngineState>; event?: MovementEventV2 | null } = {}) {
  clock.now += 33;
  act(() => {
    fake.onFrame?.({
      state: state(over.state),
      landmarks: null,
      now: clock.now,
      detected: true,
      event: over.event ?? null,
      mediaTimeS: clock.now / 1000 - 0.04,
    });
    // The cue's presentation frame runs on the next animation frame.
    while (rafQueue.length) rafQueue.shift()!(clock.now);
  });
}

function frames(ms: number, over: { state?: Partial<MovementEngineState> } = {}) {
  const end = clock.now + ms;
  while (clock.now < end) frame(over);
}

const big = () => screen.getByTestId("move-on-cue-big").textContent ?? "";
const small = () => screen.getByTestId("move-on-cue-small").textContent ?? "";
const ATTEMPT = "attempt-panel-1";
const rounds = buildMoveCueRounds(ATTEMPT);

async function turnOn() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Turn on camera" }));
  });
}

/** Runs frames until the cue is drawn, then one more so its presentation frame has run. */
function untilCue() {
  for (let i = 0; i < 400 && !/Move now/.test(small()); i += 1) frame();
  expect(small()).toMatch(/Move now/);
  frame();
}

beforeEach(() => {
  clock.now = 1_000;
  rafQueue.length = 0;
  fake.start.mockReset().mockImplementation(async () => fake.startResult);
  fake.stop.mockReset();
  fake.recalibrate.mockReset();
  fake.persist.mockReset().mockResolvedValue({ ok: true });
  fake.startResult = null;
  vi.stubGlobal("requestAnimationFrame", (cb: (ts: number) => void) => {
    rafQueue.push(cb);
    return rafQueue.length;
  });
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Move on Cue play screen", () => {
  it("shows safe-space and camera-estimate copy before the camera starts", () => {
    render(<MoveOnCuePlayPanel attemptId={ATTEMPT} onDone={() => undefined} />);
    expect(screen.getByText(/Clear a space about two steps wide/)).toBeTruthy();
    expect(screen.getByText(/not laboratory reaction times/)).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Visual" }).getAttribute("aria-checked")).toBe("true");
  });

  it("stays on the intro with the reason when the camera is not allowed", async () => {
    fake.startResult = "Camera permission was not given. Allow the camera for this site and try again.";
    render(<MoveOnCuePlayPanel attemptId={ATTEMPT} onDone={() => undefined} />);
    await turnOn();
    expect(small()).toMatch(/Camera permission was not given/);
    expect(screen.getByRole("button", { name: "Turn on camera" })).toBeTruthy();
    frame();
    expect(big()).toBe("Ready");
  });

  it("holds the still reading, then the middle, then the wait, then shows the cue", async () => {
    render(<MoveOnCuePlayPanel attemptId={ATTEMPT} onDone={() => undefined} />);
    await turnOn();
    frame({ state: { status: "calibrating" } });
    expect(big()).toBe("Hold still");
    frame({ state: { lane: -1 } });
    expect(big()).toBe("Middle");
    frame();
    expect(big()).toBe("Wait");
    untilCue();
    expect(big()).toMatch(/Left|Right|Jump/);
  });

  it("calls a move during the wait a false start", async () => {
    render(<MoveOnCuePlayPanel attemptId={ATTEMPT} onDone={() => undefined} />);
    await turnOn();
    frame();
    frame();
    frames(300);
    frame({ state: { lane: -1 }, event: event("left") });
    expect(big()).toBe("Too early");
    expect(small()).toMatch(/before the cue/);
  });

  it("calls a lean held into the cue a false start", async () => {
    render(<MoveOnCuePlayPanel attemptId={ATTEMPT} onDone={() => undefined} />);
    await turnOn();
    frame();
    frame();
    for (let i = 0; i < 400 && big() === "Wait"; i += 1) frame({ state: { lane: 1 } });
    // The cue is in the page; its presentation frame finds the lean still held.
    frame({ state: { lane: 1 } });
    expect(big()).toBe("Too early");
    expect(small()).toMatch(/already moving/);
  });

  it("does not count a round when tracking is lost after the cue", async () => {
    render(<MoveOnCuePlayPanel attemptId={ATTEMPT} onDone={() => undefined} />);
    await turnOn();
    untilCue();
    frames(100);
    frame({ state: { status: "no_body", trackingQuality: "lost" } });
    expect(big()).toBe("Lost you");
  });

  it("times a valid move from the cue frame to the move's start", async () => {
    render(<MoveOnCuePlayPanel attemptId={ATTEMPT} onDone={() => undefined} />);
    await turnOn();
    untilCue();
    const cueAt = clock.now; // the presentation frame's timestamp
    frames(330);
    const moveStart = clock.now - 33;
    frame({ event: event(rounds[0]!.cue, { startedAtMs: moveStart }) });
    expect(big()).toBe(`${moveStart - cueAt} ms`);
  });

  it("keeps earlier rounds when the screen is hidden, and counts a cued round as stopped", async () => {
    render(<MoveOnCuePlayPanel attemptId={ATTEMPT} onDone={() => undefined} />);
    await turnOn();
    untilCue();
    frames(300);
    frame({ event: event(rounds[0]!.cue) });
    for (let i = 0; i < 400 && !/Move now/.test(small()); i += 1) frame();
    act(() => fake.onInterrupted?.("The game stopped because the screen was hidden, and the camera is off."));
    expect(big()).toBe("Paused");
    expect(small()).toMatch(/screen was hidden/);
    expect(small()).toMatch(/counts as stopped/);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    });
    expect(fake.start).toHaveBeenCalledTimes(2);
    expect(big()).toBe("Hold still");
    frame();
    expect(screen.getByText(/Round 3 \/ 6/)).toBeTruthy();
  });

  it("pausing before a cue turns the camera off and replays the round", async () => {
    render(<MoveOnCuePlayPanel attemptId={ATTEMPT} onDone={() => undefined} />);
    await turnOn();
    frame();
    frame();
    expect(big()).toBe("Wait");
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(fake.stop).toHaveBeenCalled();
    expect(big()).toBe("Paused");
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("exits with the camera off", async () => {
    const onExit = vi.fn();
    render(<MoveOnCuePlayPanel attemptId={ATTEMPT} onDone={() => undefined} onExit={onExit} />);
    await turnOn();
    frame();
    fireEvent.click(screen.getByRole("button", { name: "Exit" }));
    expect(fake.stop).toHaveBeenCalled();
    expect(onExit).toHaveBeenCalled();
  });

  it("sends six outcomes and the cue mode to the server, then finishes", async () => {
    const onDone = vi.fn();
    render(<MoveOnCuePlayPanel attemptId={ATTEMPT} onDone={onDone} />);
    fireEvent.click(screen.getByRole("radio", { name: "Visual + tone" }));
    await turnOn();
    for (const round of rounds) {
      untilCue();
      frames(300);
      frame({ event: event(round.cue) });
    }
    await act(async () => {
      frames(1_300);
    });
    expect(fake.persist).toHaveBeenCalledTimes(1);
    const sent = fake.persist.mock.calls[0]![0] as { attemptId: string; cueMode: string; outcomes: unknown[] };
    expect(sent.attemptId).toBe(ATTEMPT);
    expect(sent.cueMode).toBe("visual_sound");
    expect(sent.outcomes).toHaveLength(6);
    expect(sent.outcomes.every((o) => (o as { status: string }).status === "valid")).toBe(true);
    expect(onDone).toHaveBeenCalled();
  });
});
