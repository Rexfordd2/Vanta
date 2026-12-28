import { describe, expect, it } from "vitest";
import {
  createDiagnosticsSessionLog,
  formatMovementDiagnosticsReport,
  type MovementDiagnosticsSnapshot,
} from "@/lib/capture/movement-diagnostics";

const snap = (over: Partial<MovementDiagnosticsSnapshot> = {}): MovementDiagnosticsSnapshot => ({
  cameraFps: 30,
  inferenceFps: 28,
  inferenceMeanMs: 12,
  inferenceP95Ms: 20,
  skippedFrames: { stale: 1, hidden: 0, notReady: 2, error: 0 },
  activeTrackingLoops: 1,
  activeCameraTracks: 1,
  calibrationFailures: 0,
  meanTrackingConfidence: 0.8,
  processingLatencyMeanMs: 15,
  processingLatencyP95Ms: 25,
  duplicateEvents: 0,
  eventsEmitted: 4,
  outOfFrameMs: 1200,
  detectIntervalMs: 33,
  latencyNote: "",
  ...over,
});

describe("diagnostics session log", () => {
  it("leaves out start-up snapshots with no frames but keeps the latest", () => {
    const log = createDiagnosticsSessionLog();
    log.add(snap({ cameraFps: 0, inferenceFps: 0 }));
    expect(log.summary().samples).toBe(0);
    expect(log.summary().latest?.cameraFps).toBe(0);
  });

  it("keeps lows, medians, highs and worst values across the session", () => {
    const log = createDiagnosticsSessionLog();
    log.add(snap({ cameraFps: 30, inferenceP95Ms: 18, meanTrackingConfidence: 0.9 }));
    log.add(snap({ cameraFps: 12, inferenceP95Ms: 61, detectIntervalMs: 66, meanTrackingConfidence: 0.4 }));
    log.add(snap({ cameraFps: 24, activeTrackingLoops: 2 }));
    const s = log.summary();
    expect(s.samples).toBe(3);
    expect(s.cameraFps).toEqual({ min: 12, median: 24, max: 30 });
    expect(s.worstTrackerP95Ms).toBe(61);
    expect(s.slowestReadEveryMs).toBe(66);
    expect(s.lowestMeanConfidence).toBe(0.4);
    expect(s.maxTrackingLoops).toBe(2);
  });

  it("caps how many snapshots it keeps and resets", () => {
    const log = createDiagnosticsSessionLog({ maxSamples: 2 });
    log.add(snap({ cameraFps: 5 }));
    log.add(snap({ cameraFps: 20 }));
    log.add(snap({ cameraFps: 25 }));
    expect(log.summary().cameraFps.min).toBe(20);
    log.reset();
    expect(log.summary()).toMatchObject({ samples: 0, latest: null });
  });
});

describe("diagnostics report text", () => {
  const device = { userAgent: "TestBrowser/1.0", viewport: "390x844", orientation: "portrait-primary", pixelRatio: 3 };

  it("holds the feature, device, numbers and extra lines", () => {
    const log = createDiagnosticsSessionLog();
    log.add(snap());
    const text = formatMovementDiagnosticsReport({
      app: "TestApp",
      feature: "Test game",
      generatedAt: new Date("2026-12-28T16:00:00Z"),
      device,
      summary: log.summary(),
      extraLines: ["Head reading: example"],
    });
    expect(text).toContain("Feature: Test game");
    expect(text).toContain("Browser: TestBrowser/1.0");
    expect(text).toContain("390x844, portrait-primary, pixel ratio 3.00");
    expect(text).toContain("Camera frames/s (low / median / high): 30.0 / 30.0 / 30.0");
    expect(text).toContain("Skipped frames (stale / hidden / not ready / error): 1 / 0 / 2 / 0");
    expect(text).toContain("Time out of frame (s): 1.2");
    expect(text).toContain("Head reading: example");
  });

  it("says when no frames came, and never holds body point fields", () => {
    const text = formatMovementDiagnosticsReport({
      app: "TestApp",
      feature: "Test game",
      generatedAt: new Date(0),
      device: {},
      summary: createDiagnosticsSessionLog().summary(),
    });
    expect(text).toContain("No camera frames were seen.");
    expect(text).not.toMatch(/landmark|visibility|"x"|"y"/i);
  });
});
