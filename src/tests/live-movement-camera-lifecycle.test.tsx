// @vitest-environment jsdom

/**
 * Movement engine hardening: lifecycle of the shared live camera hook used by
 * Collapse Runner, Move on Cue and Live Beat. The camera, the tracker and the
 * frame clock are fakes; this checks the wiring, not a real phone.
 */
import { StrictMode, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

const tracker = vi.hoisted(() => ({
  get: vi.fn<() => Promise<unknown>>(),
  dispose: vi.fn(),
}));

vi.mock("@/lib/capture/pose-landmarker-client", () => {
  let last = 0;
  return {
    getPoseLandmarker: () => tracker.get(),
    disposeVideoPoseLandmarker: () => tracker.dispose(),
    nextVideoTimestampMs: (now: number) => {
      last = Math.max(last + 1, Math.round(now));
      return last;
    },
  };
});

import { LIVE_CAMERA_MESSAGES, useLiveMovementCamera } from "@/components/arena/use-live-movement-camera";
import { getMovementRuntimeCounts, resetMovementRuntimeForTests } from "@/lib/capture/movement-diagnostics";

type Listener = () => void;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeStream() {
  const listeners: Listener[] = [];
  const track = {
    stop: vi.fn(),
    addEventListener: (_: string, listener: Listener) => listeners.push(listener),
    removeEventListener: (_: string, listener: Listener) => {
      const index = listeners.indexOf(listener);
      if (index >= 0) listeners.splice(index, 1);
    },
  };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
  return { stream, track, end: () => listeners.slice().forEach((listener) => listener()) };
}

function standingPose() {
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
  points[11] = { x: 0.6, y: 0.36, visibility: 0.9 };
  points[12] = { x: 0.4, y: 0.36, visibility: 0.9 };
  points[23] = { x: 0.6, y: 0.66, visibility: 0.9 };
  points[24] = { x: 0.4, y: 0.66, visibility: 0.9 };
  return points;
}

function fakeLandmarker() {
  return { detectForVideo: vi.fn(() => ({ landmarks: [standingPose()] })) };
}

const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
let clock = 0;
let video: { srcObject: unknown; play: () => Promise<void>; readyState: number; videoWidth: number; currentTime: number };
const getUserMedia = vi.fn<(constraints: MediaStreamConstraints) => Promise<MediaStream>>();

function runFrames(count: number, newCameraFrames = true) {
  for (let i = 0; i < count; i += 1) {
    clock += 34;
    if (newCameraFrames) video.currentTime += 0.034;
    const pending = [...frames.entries()];
    frames.clear();
    act(() => {
      for (const [, callback] of pending) callback(clock);
    });
  }
}

function setup(onInterrupted = vi.fn(), onFrame = vi.fn(), wrapper?: (props: { children: ReactNode }) => ReactElement) {
  const hook = renderHook(
    (props: { onFrame: typeof onFrame }) =>
      useLiveMovementCamera({ sensitivity: "medium", onInterrupted, onFrame: props.onFrame }),
    { initialProps: { onFrame }, wrapper }
  );
  hook.result.current.videoRef.current = video as unknown as HTMLVideoElement;
  return { hook, onInterrupted, onFrame };
}

beforeEach(() => {
  resetMovementRuntimeForTests();
  frames.clear();
  clock = 0;
  video = { srcObject: null, play: async () => undefined, readyState: 4, videoWidth: 640, currentTime: 0 };
  getUserMedia.mockReset();
  tracker.get.mockReset();
  tracker.dispose.mockReset();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frameId += 1;
    frames.set(frameId, callback);
    return frameId;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
});

describe("live movement camera lifecycle", () => {
  it("turns the camera straight off when stopped while the permission prompt is open", async () => {
    const permission = deferred<MediaStream>();
    getUserMedia.mockReturnValueOnce(permission.promise);
    const { hook } = setup();
    let pending!: Promise<string | null>;
    act(() => {
      pending = hook.result.current.start();
    });
    act(() => hook.result.current.stop());
    const camera = fakeStream();
    await act(async () => {
      permission.resolve(camera.stream);
      await pending;
    });
    expect(camera.track.stop).toHaveBeenCalled();
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 0, cameraTracks: 0 });
    expect(hook.result.current.cameraOn).toBe(false);
  });

  it("a stop then a quick restart during init leaves one camera and one loop", async () => {
    const first = deferred<MediaStream>();
    const second = deferred<MediaStream>();
    getUserMedia.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    tracker.get.mockResolvedValue(fakeLandmarker());
    const { hook } = setup();
    let a!: Promise<string | null>;
    let b!: Promise<string | null>;
    act(() => {
      a = hook.result.current.start();
    });
    act(() => hook.result.current.stop());
    act(() => {
      b = hook.result.current.start();
    });
    const oldCamera = fakeStream();
    const newCamera = fakeStream();
    await act(async () => {
      second.resolve(newCamera.stream);
      first.resolve(oldCamera.stream);
      await Promise.all([a, b]);
    });
    expect(oldCamera.track.stop).toHaveBeenCalled();
    expect(newCamera.track.stop).not.toHaveBeenCalled();
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 1, cameraTracks: 1 });
    expect(frames.size).toBe(1);
  });

  it("a second start while starting does nothing", async () => {
    getUserMedia.mockResolvedValue(fakeStream().stream);
    tracker.get.mockResolvedValue(fakeLandmarker());
    const { hook } = setup();
    await act(async () => {
      await Promise.all([hook.result.current.start(), hook.result.current.start()]);
    });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getMovementRuntimeCounts().trackingLoops).toBe(1);
  });

  it("leaving the screen while the tracker loads frees the camera and the tracker", async () => {
    const camera = fakeStream();
    getUserMedia.mockResolvedValue(camera.stream);
    const load = deferred<unknown>();
    tracker.get.mockReturnValue(load.promise);
    const { hook } = setup();
    let pending!: Promise<string | null>;
    await act(async () => {
      pending = hook.result.current.start();
      await Promise.resolve();
    });
    hook.unmount();
    await act(async () => {
      load.resolve(fakeLandmarker());
      await pending;
    });
    expect(camera.track.stop).toHaveBeenCalled();
    expect(tracker.dispose).toHaveBeenCalled();
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 0, cameraTracks: 0 });
  });

  it("a failed tracker load says so, turns the camera off, and the next start can succeed", async () => {
    const firstCamera = fakeStream();
    getUserMedia.mockResolvedValueOnce(firstCamera.stream).mockResolvedValueOnce(fakeStream().stream);
    tracker.get.mockResolvedValueOnce(null).mockResolvedValueOnce(fakeLandmarker());
    const { hook } = setup();
    let error: string | null = null;
    await act(async () => {
      error = await hook.result.current.start();
    });
    expect(error).toBe(LIVE_CAMERA_MESSAGES.trackerFailed);
    expect(firstCamera.track.stop).toHaveBeenCalled();
    await act(async () => {
      error = await hook.result.current.start();
    });
    expect(error).toBeNull();
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 1, cameraTracks: 1 });
  });

  it("a denied permission gives the permission message and leaves nothing running", async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
    const { hook } = setup();
    let error: string | null = null;
    await act(async () => {
      error = await hook.result.current.start();
    });
    expect(error).toBe(LIVE_CAMERA_MESSAGES.denied);
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 0, cameraTracks: 0 });
  });

  it("going to the background stops everything, and coming back can start again", async () => {
    const camera = fakeStream();
    getUserMedia.mockResolvedValueOnce(camera.stream).mockResolvedValueOnce(fakeStream().stream);
    tracker.get.mockResolvedValue(fakeLandmarker());
    const { hook, onInterrupted } = setup();
    await act(async () => {
      await hook.result.current.start();
    });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(onInterrupted).toHaveBeenCalledWith(LIVE_CAMERA_MESSAGES.hidden);
    expect(camera.track.stop).toHaveBeenCalled();
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 0, cameraTracks: 0 });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    await act(async () => {
      expect(await hook.result.current.start()).toBeNull();
    });
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 1, cameraTracks: 1 });
  });

  it("leaving the page (pagehide) stops the camera", async () => {
    const camera = fakeStream();
    getUserMedia.mockResolvedValue(camera.stream);
    tracker.get.mockResolvedValue(fakeLandmarker());
    const { hook, onInterrupted } = setup();
    await act(async () => {
      await hook.result.current.start();
    });
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(onInterrupted).toHaveBeenCalledWith(LIVE_CAMERA_MESSAGES.pageLeft);
    expect(camera.track.stop).toHaveBeenCalled();
  });

  it("a camera track ended from outside stops the game with a message", async () => {
    const camera = fakeStream();
    getUserMedia.mockResolvedValue(camera.stream);
    tracker.get.mockResolvedValue(fakeLandmarker());
    const { hook, onInterrupted } = setup();
    await act(async () => {
      await hook.result.current.start();
    });
    act(() => camera.end());
    expect(onInterrupted).toHaveBeenCalledWith(LIVE_CAMERA_MESSAGES.ended);
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 0, cameraTracks: 0 });
  });

  it("a second camera screen takes over and the first one stops", async () => {
    getUserMedia.mockImplementation(async () => fakeStream().stream);
    tracker.get.mockResolvedValue(fakeLandmarker());
    const first = setup();
    const second = setup();
    await act(async () => {
      await first.hook.result.current.start();
    });
    await act(async () => {
      await second.hook.result.current.start();
    });
    expect(first.onInterrupted).toHaveBeenCalledWith(LIVE_CAMERA_MESSAGES.takenOver);
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 1, cameraTracks: 1 });
  });

  it("normal pose frames and re-renders never restart the camera or the tracker", async () => {
    getUserMedia.mockResolvedValue(fakeStream().stream);
    const landmarker = fakeLandmarker();
    tracker.get.mockResolvedValue(landmarker);
    const { hook } = setup();
    await act(async () => {
      await hook.result.current.start();
    });
    for (let i = 0; i < 20; i += 1) {
      // A new onFrame function each render, as a component would pass.
      hook.rerender({ onFrame: vi.fn() });
      runFrames(10);
    }
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(tracker.get).toHaveBeenCalledTimes(1);
    expect(tracker.dispose).not.toHaveBeenCalled();
    expect(landmarker.detectForVideo.mock.calls.length).toBeGreaterThan(150);
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 1, cameraTracks: 1 });
    expect(frames.size).toBe(1);
    // Reaches ready after the still reading, from standing frames alone.
    expect(hook.result.current.getState().status).toBe("ready");
  });

  it("skips the tracker when the camera has no new frame", async () => {
    getUserMedia.mockResolvedValue(fakeStream().stream);
    const landmarker = fakeLandmarker();
    tracker.get.mockResolvedValue(landmarker);
    const { hook } = setup();
    await act(async () => {
      await hook.result.current.start();
    });
    runFrames(3);
    const before = landmarker.detectForVideo.mock.calls.length;
    runFrames(10, false);
    expect(landmarker.detectForVideo.mock.calls.length).toBe(before);
    expect(hook.result.current.getDiagnostics().skippedFrames.stale).toBeGreaterThan(0);
  });

  it("works the same under React Strict Mode", async () => {
    getUserMedia.mockResolvedValue(fakeStream().stream);
    tracker.get.mockResolvedValue(fakeLandmarker());
    const { hook } = setup(vi.fn(), vi.fn(), ({ children }) => <StrictMode>{children}</StrictMode>);
    hook.result.current.videoRef.current = video as unknown as HTMLVideoElement;
    await act(async () => {
      expect(await hook.result.current.start()).toBeNull();
    });
    runFrames(5);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 1, cameraTracks: 1 });
    hook.unmount();
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 0, cameraTracks: 0 });
  });
});
