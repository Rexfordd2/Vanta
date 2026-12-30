/**
 * Movement engine runtime helpers: one camera owner at a time, counts of live
 * tracking loops and camera tracks, an adaptive tracking pace, and local
 * diagnostics for development and preview builds.
 *
 * Keep this file the same in Vanta (src/lib/capture/movement-diagnostics.ts)
 * and GameSpeed (src/input/movementDiagnostics.ts).
 *
 * Everything here stays in memory on the device. Nothing is stored or sent:
 * no frames, no landmarks, no telemetry. The numbers describe the browser's
 * work, not the person.
 */

export const MOVEMENT_DIAGNOSTICS_LATENCY_NOTE =
  "Processing latency is measured inside the browser, from the moment a camera frame is handed to the tracker to the moment the move is confirmed. It leaves out camera capture, video decoding and the screen, so the real time from a body moving to the game reacting is longer. Measuring that needs a high-speed video test on the phone.";

// ---------------------------------------------------------------------------
// Runtime counts and camera ownership

const runtime = { trackingLoops: 0, cameraTracks: 0 };

/** Call when a tracking loop starts; call the returned function once when it stops. */
export function registerTrackingLoop(): () => void {
  runtime.trackingLoops += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    runtime.trackingLoops = Math.max(0, runtime.trackingLoops - 1);
  };
}

/** Counts the live video tracks of a stream until the returned function is called. */
export function registerCameraTracks(stream: { getVideoTracks?: () => unknown[]; getTracks: () => unknown[] }): () => void {
  const count = (stream.getVideoTracks ? stream.getVideoTracks() : stream.getTracks()).length;
  runtime.cameraTracks += count;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    runtime.cameraTracks = Math.max(0, runtime.cameraTracks - count);
  };
}

export function getMovementRuntimeCounts(): { trackingLoops: number; cameraTracks: number } {
  return { ...runtime };
}

type CameraOwner = { id: string; release: () => void };
let cameraOwner: CameraOwner | null = null;

/**
 * Makes this screen the one camera owner. A screen that already held the
 * camera is told to let go first. Call the returned function when this screen
 * stops; it does nothing if another screen has taken over since.
 */
export function claimCamera(id: string, release: () => void): () => void {
  const previous = cameraOwner;
  const mine: CameraOwner = { id, release };
  cameraOwner = mine;
  if (previous && previous !== mine) {
    try {
      previous.release();
    } catch {
      // The old owner is gone; carry on.
    }
  }
  return () => {
    if (cameraOwner === mine) cameraOwner = null;
  };
}

export function getCameraOwnerId(): string | null {
  return cameraOwner?.id ?? null;
}

/** Tests only. */
export function resetMovementRuntimeForTests(): void {
  runtime.trackingLoops = 0;
  runtime.cameraTracks = 0;
  cameraOwner = null;
}

// ---------------------------------------------------------------------------
// Adaptive tracking pace

export type AdaptiveDetectInterval = {
  /** Record one tracker run; returns the gap to wait before the next one. */
  record(durationMs: number): number;
  readonly intervalMs: number;
  reset(): void;
};

/**
 * Slows the tracker when it can't keep up and speeds it back up when it can.
 * Starts at about 30 runs a second and never drops below about 15. This
 * changes how often the camera is read, never how a move is scored: moves keep
 * the time they started.
 */
export function createAdaptiveDetectInterval(
  options: { baseMs?: number; maxMs?: number; stepMs?: number; budgetMs?: number; window?: number; recoverAfter?: number } = {}
): AdaptiveDetectInterval {
  const baseMs = options.baseMs ?? 33;
  const maxMs = options.maxMs ?? 66;
  const stepMs = options.stepMs ?? 16;
  const budgetMs = options.budgetMs ?? 40;
  const window = options.window ?? 30;
  const recoverAfter = options.recoverAfter ?? 90;
  let interval = baseMs;
  let samples: number[] = [];
  let calm = 0;
  return {
    record(durationMs) {
      samples.push(durationMs);
      if (samples.length > window) samples.shift();
      if (samples.length < window) return interval;
      const p95 = percentile(samples, 0.95);
      if (p95 > budgetMs) {
        calm = 0;
        if (interval < maxMs) {
          interval = Math.min(maxMs, interval + stepMs);
          samples = [];
        }
      } else if (p95 < budgetMs * 0.6) {
        calm += 1;
        if (calm >= recoverAfter && interval > baseMs) {
          interval = Math.max(baseMs, interval - stepMs);
          calm = 0;
          samples = [];
        }
      } else {
        calm = 0;
      }
      return interval;
    },
    get intervalMs() {
      return interval;
    },
    reset() {
      interval = baseMs;
      samples = [];
      calm = 0;
    },
  };
}

// ---------------------------------------------------------------------------
// Diagnostics

export type MovementSkipReason = "stale" | "hidden" | "notReady" | "error";

export type MovementEngineStatsLike = {
  calibrationResets: number;
  calibrationTimeouts: number;
  duplicatesSuppressed: number;
  outOfFrameMs: number;
  meanConfidence: number;
  eventsEmitted: number;
};

export type MovementDiagnosticsSnapshot = {
  /** New camera frames seen per second (frames the tracker could read). */
  cameraFps: number;
  /** Tracker runs per second. */
  inferenceFps: number;
  inferenceMeanMs: number;
  inferenceP95Ms: number;
  skippedFrames: Record<MovementSkipReason, number>;
  activeTrackingLoops: number;
  activeCameraTracks: number;
  calibrationFailures: number;
  meanTrackingConfidence: number;
  /** Browser processing latency only. See MOVEMENT_DIAGNOSTICS_LATENCY_NOTE. */
  processingLatencyMeanMs: number;
  processingLatencyP95Ms: number;
  duplicateEvents: number;
  eventsEmitted: number;
  outOfFrameMs: number;
  detectIntervalMs: number;
  latencyNote: string;
};

export function percentile(values: readonly number[], share: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(share * sorted.length) - 1));
  return sorted[index]!;
}

const mean = (values: readonly number[]) =>
  values.length === 0 ? 0 : values.reduce((total, value) => total + value, 0) / values.length;

const round1 = (value: number) => Math.round(value * 10) / 10;

export type MovementDiagnostics = {
  recordCameraFrame(nowMs: number): void;
  recordInference(nowMs: number, durationMs: number): void;
  recordSkip(reason: MovementSkipReason): void;
  recordProcessingLatency(ms: number): void;
  setDetectInterval(ms: number): void;
  setEngineStats(stats: MovementEngineStatsLike): void;
  snapshot(nowMs: number): MovementDiagnosticsSnapshot;
  reset(): void;
};

/** Rolling numbers over the last couple of seconds, kept in memory only. */
export function createMovementDiagnostics(options: { windowMs?: number; sampleSize?: number } = {}): MovementDiagnostics {
  const windowMs = options.windowMs ?? 2000;
  const sampleSize = options.sampleSize ?? 120;
  let cameraFrames: number[] = [];
  let inferenceTimes: number[] = [];
  let durations: number[] = [];
  let latencies: number[] = [];
  let skipped: Record<MovementSkipReason, number> = { stale: 0, hidden: 0, notReady: 0, error: 0 };
  let detectIntervalMs = 33;
  let engine: MovementEngineStatsLike | null = null;

  const trimTimes = (times: number[], nowMs: number) => {
    while (times.length > 0 && nowMs - times[0]! > windowMs) times.shift();
  };
  const pushSample = (samples: number[], value: number) => {
    samples.push(value);
    if (samples.length > sampleSize) samples.shift();
  };
  const rate = (times: number[], nowMs: number) => {
    trimTimes(times, nowMs);
    if (times.length < 2) return 0;
    const span = times[times.length - 1]! - times[0]!;
    return span > 0 ? round1(((times.length - 1) * 1000) / span) : 0;
  };

  return {
    recordCameraFrame(nowMs) {
      cameraFrames.push(nowMs);
      trimTimes(cameraFrames, nowMs);
    },
    recordInference(nowMs, durationMs) {
      inferenceTimes.push(nowMs);
      trimTimes(inferenceTimes, nowMs);
      pushSample(durations, durationMs);
    },
    recordSkip(reason) {
      skipped[reason] += 1;
    },
    recordProcessingLatency(ms) {
      pushSample(latencies, ms);
    },
    setDetectInterval(ms) {
      detectIntervalMs = ms;
    },
    setEngineStats(stats) {
      engine = stats;
    },
    snapshot(nowMs) {
      const counts = getMovementRuntimeCounts();
      return {
        cameraFps: rate(cameraFrames, nowMs),
        inferenceFps: rate(inferenceTimes, nowMs),
        inferenceMeanMs: round1(mean(durations)),
        inferenceP95Ms: round1(percentile(durations, 0.95)),
        skippedFrames: { ...skipped },
        activeTrackingLoops: counts.trackingLoops,
        activeCameraTracks: counts.cameraTracks,
        calibrationFailures: engine ? engine.calibrationResets + engine.calibrationTimeouts : 0,
        meanTrackingConfidence: engine?.meanConfidence ?? 0,
        processingLatencyMeanMs: round1(mean(latencies)),
        processingLatencyP95Ms: round1(percentile(latencies, 0.95)),
        duplicateEvents: engine?.duplicatesSuppressed ?? 0,
        eventsEmitted: engine?.eventsEmitted ?? 0,
        outOfFrameMs: Math.round(engine?.outOfFrameMs ?? 0),
        detectIntervalMs,
        latencyNote: MOVEMENT_DIAGNOSTICS_LATENCY_NOTE,
      };
    },
    reset() {
      cameraFrames = [];
      inferenceTimes = [];
      durations = [];
      latencies = [];
      skipped = { stale: 0, hidden: 0, notReady: 0, error: 0 };
      detectIntervalMs = 33;
      engine = null;
    },
  };
}

// ---------------------------------------------------------------------------
// Copyable report for phone tests

export type DiagnosticsRange = { min: number; median: number; max: number };

export type DiagnosticsSessionSummary = {
  /** Snapshots taken while the camera was delivering frames. */
  samples: number;
  cameraFps: DiagnosticsRange;
  inferenceFps: DiagnosticsRange;
  worstTrackerP95Ms: number;
  worstProcessingP95Ms: number;
  slowestReadEveryMs: number;
  lowestMeanConfidence: number;
  maxTrackingLoops: number;
  maxCameraTracks: number;
  latest: MovementDiagnosticsSnapshot | null;
};

export type DiagnosticsSessionLog = {
  add(snapshot: MovementDiagnosticsSnapshot): void;
  summary(): DiagnosticsSessionSummary;
  reset(): void;
};

const range = (values: readonly number[]): DiagnosticsRange =>
  values.length === 0
    ? { min: 0, median: 0, max: 0 }
    : { min: Math.min(...values), median: percentile(values, 0.5), max: Math.max(...values) };

/**
 * Keeps the once-a-second diagnostics snapshots of one camera session so a
 * tester can copy a summary at the end. Numbers about the browser's work only:
 * no frames and no body points. Memory only; nothing is stored or sent.
 */
export function createDiagnosticsSessionLog(options: { maxSamples?: number } = {}): DiagnosticsSessionLog {
  const maxSamples = options.maxSamples ?? 900;
  let snapshots: MovementDiagnosticsSnapshot[] = [];
  let latest: MovementDiagnosticsSnapshot | null = null;
  return {
    add(snapshot) {
      latest = snapshot;
      // Before the first frames arrive both rates are 0; leave those out so the
      // lows describe the session, not the start-up.
      if (snapshot.cameraFps === 0 && snapshot.inferenceFps === 0) return;
      snapshots.push(snapshot);
      if (snapshots.length > maxSamples) snapshots.shift();
    },
    summary() {
      const confidences = snapshots.map(s => s.meanTrackingConfidence).filter(c => c > 0);
      return {
        samples: snapshots.length,
        cameraFps: range(snapshots.map(s => s.cameraFps)),
        inferenceFps: range(snapshots.map(s => s.inferenceFps)),
        worstTrackerP95Ms: Math.max(0, ...snapshots.map(s => s.inferenceP95Ms)),
        worstProcessingP95Ms: Math.max(0, ...snapshots.map(s => s.processingLatencyP95Ms)),
        slowestReadEveryMs: Math.max(0, ...snapshots.map(s => s.detectIntervalMs)),
        lowestMeanConfidence: confidences.length > 0 ? Math.min(...confidences) : 0,
        maxTrackingLoops: Math.max(0, ...snapshots.map(s => s.activeTrackingLoops)),
        maxCameraTracks: Math.max(0, ...snapshots.map(s => s.activeCameraTracks)),
        latest,
      };
    },
    reset() {
      snapshots = [];
      latest = null;
    },
  };
}

export type DiagnosticsDeviceInfo = {
  userAgent?: string;
  viewport?: string;
  orientation?: string;
  pixelRatio?: number;
};

const f = (value: number, digits = 1) => (Number.isFinite(value) ? value.toFixed(digits) : "-");
const r = (value: DiagnosticsRange, digits = 1) => `${f(value.min, digits)} / ${f(value.median, digits)} / ${f(value.max, digits)}`;

/**
 * Plain text a tester can paste into a message. It holds the browser's numbers
 * and the device description the browser itself reports, never camera images
 * or body points.
 */
export function formatMovementDiagnosticsReport(input: {
  app: string;
  feature: string;
  generatedAt: Date;
  device: DiagnosticsDeviceInfo;
  summary: DiagnosticsSessionSummary;
  extraLines?: readonly string[];
}): string {
  const { summary } = input;
  const last = summary.latest;
  const lines = [
    `Movement diagnostics report (${input.app})`,
    `Feature: ${input.feature}`,
    `Made: ${input.generatedAt.toISOString()}`,
    `Browser: ${input.device.userAgent ?? "-"}`,
    `Screen: ${input.device.viewport ?? "-"}, ${input.device.orientation ?? "-"}, pixel ratio ${f(input.device.pixelRatio ?? NaN, 2)}`,
    "",
    `Seconds with camera frames: ${summary.samples}`,
    `Camera frames/s (low / median / high): ${r(summary.cameraFps)}`,
    `Tracker runs/s (low / median / high): ${r(summary.inferenceFps)}`,
    `Worst tracker ms p95: ${f(summary.worstTrackerP95Ms)}`,
    `Worst browser processing ms p95: ${f(summary.worstProcessingP95Ms)}`,
    `Slowest read every (ms): ${f(summary.slowestReadEveryMs, 0)}`,
    `Lowest tracking confidence (mean of a window): ${f(summary.lowestMeanConfidence, 2)}`,
    `Most tracking loops / camera tracks at once: ${summary.maxTrackingLoops} / ${summary.maxCameraTracks}`,
  ];
  if (last) {
    lines.push(
      `Skipped frames (stale / hidden / not ready / error): ${last.skippedFrames.stale} / ${last.skippedFrames.hidden} / ${last.skippedFrames.notReady} / ${last.skippedFrames.error}`,
      `Calibration failures: ${last.calibrationFailures}`,
      `Moves / duplicates held back: ${last.eventsEmitted} / ${last.duplicateEvents}`,
      `Time out of frame (s): ${f(last.outOfFrameMs / 1000)}`,
    );
  } else {
    lines.push("No camera frames were seen.");
  }
  if (input.extraLines && input.extraLines.length > 0) lines.push("", ...input.extraLines);
  lines.push("", "Numbers only: no camera images or body points. Processing time leaves out camera capture and the screen.");
  return lines.join("\n");
}

/** What the browser says about the device and screen, for the report. */
export function readDiagnosticsDeviceInfo(): DiagnosticsDeviceInfo {
  if (typeof window === "undefined") return {};
  const orientation =
    (typeof screen !== "undefined" && screen.orientation?.type) ||
    (window.innerWidth > window.innerHeight ? "landscape" : "portrait");
  return {
    userAgent: typeof navigator !== "undefined" ? navigator.userAgent : undefined,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    orientation,
    pixelRatio: window.devicePixelRatio,
  };
}
