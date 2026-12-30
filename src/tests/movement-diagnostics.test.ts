import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MOVEMENT_DIAGNOSTICS_LATENCY_NOTE,
  claimCamera,
  createAdaptiveDetectInterval,
  createMovementDiagnostics,
  getCameraOwnerId,
  getMovementRuntimeCounts,
  percentile,
  registerCameraTracks,
  registerTrackingLoop,
  resetMovementRuntimeForTests,
} from "@/lib/capture/movement-diagnostics";

beforeEach(() => resetMovementRuntimeForTests());

describe("movement runtime counts and camera owner", () => {
  it("counts loops and tracks, and each release only counts once", () => {
    const releaseLoop = registerTrackingLoop();
    const stream = { getTracks: () => [{}, {}] } as unknown as MediaStream;
    const releaseTracks = registerCameraTracks(stream);
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 1, cameraTracks: 2 });
    releaseLoop();
    releaseLoop();
    releaseTracks();
    releaseTracks();
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 0, cameraTracks: 0 });
  });

  it("a new camera owner stops the old one, and an old release can't clear the new owner", () => {
    const stopFirst = vi.fn();
    const releaseFirst = claimCamera("first", stopFirst);
    claimCamera("second", vi.fn());
    expect(stopFirst).toHaveBeenCalledTimes(1);
    releaseFirst();
    expect(getCameraOwnerId()).toBe("second");
  });
});

describe("adaptive tracking pace", () => {
  it("reads less often when the tracker is slow and steps back when it is fast again", () => {
    const pace = createAdaptiveDetectInterval();
    expect(pace.intervalMs).toBe(33);
    for (let i = 0; i < 30; i += 1) pace.record(60);
    expect(pace.intervalMs).toBe(49);
    for (let i = 0; i < 30; i += 1) pace.record(60);
    expect(pace.intervalMs).toBe(65);
    for (let i = 0; i < 60; i += 1) pace.record(60);
    expect(pace.intervalMs).toBe(66);
    for (let i = 0; i < 30 + 90; i += 1) pace.record(5);
    expect(pace.intervalMs).toBe(50);
    pace.reset();
    expect(pace.intervalMs).toBe(33);
  });
});

describe("local diagnostics", () => {
  it("reports rates, p95 and skips from what it was given, and nothing else", () => {
    const diagnostics = createMovementDiagnostics();
    for (let i = 0; i < 60; i += 1) {
      diagnostics.recordCameraFrame(i * 33);
      diagnostics.recordInference(i * 33, i === 59 ? 50 : 10);
    }
    diagnostics.recordSkip("stale");
    diagnostics.recordSkip("hidden");
    diagnostics.recordProcessingLatency(12);
    const snap = diagnostics.snapshot(60 * 33);
    expect(snap.cameraFps).toBeGreaterThan(25);
    expect(snap.cameraFps).toBeLessThan(35);
    expect(snap.inferenceP95Ms).toBeGreaterThanOrEqual(10);
    expect(snap.inferenceMeanMs).toBeGreaterThan(10);
    expect(snap.skippedFrames.stale).toBe(1);
    expect(snap.skippedFrames.hidden).toBe(1);
    expect(snap.processingLatencyMeanMs).toBe(12);
    expect(snap.latencyNote).toBe(MOVEMENT_DIAGNOSTICS_LATENCY_NOTE);
    expect(percentile([1, 2, 3, 4, 100], 0.95)).toBe(100);
  });
});
