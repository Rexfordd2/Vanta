// @vitest-environment jsdom

/**
 * Regression for the joint map restart failure: one read loop at a time, no
 * pile-up of reads after the tab was in the background, real rising
 * timestamps across remounts, and pose updates never restart the tracker.
 * The tracker and video are fakes; this checks the wiring, not a phone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

const tracker = vi.hoisted(() => ({ get: vi.fn<() => Promise<unknown>>(), dispose: vi.fn() }));

vi.mock("@/lib/capture/pose-landmarker-client", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/capture/pose-landmarker-client")>();
  return {
    ...actual,
    getPoseLandmarker: () => tracker.get(),
    disposeVideoPoseLandmarker: () => tracker.dispose(),
  };
});

import { CaptureJointMapOverlay } from "@/components/athlete/capture-joint-map-overlay";
import { getMovementRuntimeCounts, resetMovementRuntimeForTests } from "@/lib/capture/movement-diagnostics";

function fakeVideo() {
  const video = document.createElement("video");
  Object.defineProperty(video, "videoWidth", { value: 640 });
  Object.defineProperty(video, "videoHeight", { value: 480 });
  Object.defineProperty(video, "readyState", { value: 4 });
  return video;
}

function fakeLandmarker() {
  return { detectForVideo: vi.fn((_video: unknown, _ts: number) => ({ landmarks: [] })) };
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  resetMovementRuntimeForTests();
  tracker.get.mockReset();
  tracker.dispose.mockReset();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
    setTimeout(() => callback(performance.now()), 16) as unknown as number
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  // jsdom has no canvas drawing; the overlay skips drawing when there is no context.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
});

describe("joint map overlay read loop", () => {
  it("runs one loop, about one read per interval, never more", async () => {
    const landmarker = fakeLandmarker();
    tracker.get.mockResolvedValue(landmarker);
    render(<CaptureJointMapOverlay videoRef={{ current: fakeVideo() }} />);
    await settle();
    expect(getMovementRuntimeCounts().trackingLoops).toBe(1);
    await act(async () => {
      vi.advanceTimersByTime(120 * 10 + 200);
    });
    const reads = landmarker.detectForVideo.mock.calls.length;
    // Desktop interval is 120 ms plus one frame; ten intervals give at most ten reads.
    expect(reads).toBeGreaterThanOrEqual(8);
    expect(reads).toBeLessThanOrEqual(10);
  });

  it("does not read while hidden and does not burst when the tab comes back", async () => {
    const landmarker = fakeLandmarker();
    tracker.get.mockResolvedValue(landmarker);
    const statuses: string[] = [];
    render(
      <CaptureJointMapOverlay videoRef={{ current: fakeVideo() }} onStatusChange={(status) => statuses.push(status)} />
    );
    await settle();
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    const beforeHidden = landmarker.detectForVideo.mock.calls.length;
    await act(async () => {
      vi.advanceTimersByTime(10_000);
    });
    expect(landmarker.detectForVideo.mock.calls.length).toBe(beforeHidden);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    await act(async () => {
      vi.advanceTimersByTime(140);
    });
    expect(landmarker.detectForVideo.mock.calls.length - beforeHidden).toBeLessThanOrEqual(1);
    expect(statuses).not.toContain("unavailable");
  });

  it("keeps timestamps rising across a remount, so a restart does not break the shared tracker", async () => {
    const landmarker = fakeLandmarker();
    tracker.get.mockResolvedValue(landmarker);
    const first = render(<CaptureJointMapOverlay videoRef={{ current: fakeVideo() }} />);
    await settle();
    await act(async () => {
      vi.advanceTimersByTime(700);
    });
    first.unmount();
    expect(getMovementRuntimeCounts().trackingLoops).toBe(0);
    render(<CaptureJointMapOverlay videoRef={{ current: fakeVideo() }} />);
    await settle();
    await act(async () => {
      vi.advanceTimersByTime(700);
    });
    const stamps = landmarker.detectForVideo.mock.calls.map((call) => call[1]);
    expect(stamps.length).toBeGreaterThan(6);
    for (let i = 1; i < stamps.length; i += 1) expect(stamps[i]).toBeGreaterThan(stamps[i - 1]!);
  });

  it("pose updates and re-renders do not restart the tracker", async () => {
    tracker.get.mockResolvedValue(fakeLandmarker());
    const videoRef = { current: fakeVideo() };
    const view = render(<CaptureJointMapOverlay videoRef={videoRef} onPoseChange={vi.fn()} />);
    await settle();
    for (let i = 0; i < 20; i += 1) {
      view.rerender(<CaptureJointMapOverlay videoRef={videoRef} onPoseChange={vi.fn()} />);
      await act(async () => {
        vi.advanceTimersByTime(140);
      });
    }
    expect(tracker.get).toHaveBeenCalledTimes(1);
    expect(tracker.dispose).not.toHaveBeenCalled();
    expect(getMovementRuntimeCounts().trackingLoops).toBe(1);
  });

  it("a failed tracker load shows the fallback and leaves no loop", async () => {
    tracker.get.mockResolvedValue(null);
    const statuses: string[] = [];
    render(
      <CaptureJointMapOverlay videoRef={{ current: fakeVideo() }} onStatusChange={(status) => statuses.push(status)} />
    );
    await settle();
    expect(statuses).toContain("unavailable");
    expect(getMovementRuntimeCounts().trackingLoops).toBe(0);
  });
});
