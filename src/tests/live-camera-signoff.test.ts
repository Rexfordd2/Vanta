/**
 * Live camera sign-off checks (docs/VANTA_ANALYSIS_PIPELINE.md "Live camera"):
 * MIME via isTypeSupported, recorder start/stop edge cases, full cleanup,
 * throttled React updates, and VIDEO landmarker disposal that leaves upload
 * sampling's IMAGE landmarker alone.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LiveCaptureError,
  pickSupportedRecordingMime,
  requestLiveCaptureSession,
  resolveRecorderMimeType,
} from "@/lib/capture/media-recorder";
import {
  createSnapshotGate,
  jointMapSnapshotKey,
  readinessSnapshotKey,
} from "@/lib/capture/live-capture-throttle";
import { assessJointMapPose } from "@/lib/capture/capture-joint-map";
import type { CaptureReadinessSnapshot } from "@/lib/capture/capture-readiness";

type FakeTrack = { stop: ReturnType<typeof vi.fn> };

const fakeMediapipe = vi.hoisted(() => ({
  closes: [] as Array<{ mode: string; close: () => void; calls: number }>,
}));

// Only the landmarker disposal tests load the client; the fake keeps WASM out of Node.
vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: { forVisionTasks: async () => ({}) },
  PoseLandmarker: {
    createFromOptions: async (_fs: unknown, opts: { runningMode: string }) => {
      const entry = {
        mode: opts.runningMode,
        calls: 0,
        close() {
          entry.calls += 1;
        },
      };
      fakeMediapipe.closes.push(entry);
      return { close: () => entry.close(), detect: () => ({}), detectForVideo: () => ({}) };
    },
  },
}));

class FakeMediaRecorder {
  static supported = new Set<string>();
  static defaultMime = "video/mp4";
  static throwOnConstruct = false;
  static instances: FakeMediaRecorder[] = [];
  static isTypeSupported(mime: string) {
    return FakeMediaRecorder.supported.has(mime);
  }

  state: "inactive" | "recording" = "inactive";
  mimeType: string;
  options: { mimeType?: string } | undefined;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(_stream: unknown, options?: { mimeType?: string }) {
    if (FakeMediaRecorder.throwOnConstruct) {
      throw Object.assign(new Error("not supported"), { name: "NotSupportedError" });
    }
    this.options = options;
    this.mimeType = options?.mimeType ?? FakeMediaRecorder.defaultMime;
    FakeMediaRecorder.instances.push(this);
  }

  start() {
    this.state = "recording";
  }

  stop() {
    if (this.state === "inactive") {
      throw Object.assign(new Error("inactive"), { name: "InvalidStateError" });
    }
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["frame"], { type: this.mimeType }) });
    queueMicrotask(() => this.onstop?.());
  }

  /** Simulates the browser stopping the recorder on its own (track ended). */
  endFromBrowser() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["frame"], { type: this.mimeType }) });
    this.onstop?.();
  }
}

let tracks: FakeTrack[];

beforeEach(() => {
  FakeMediaRecorder.supported = new Set();
  FakeMediaRecorder.defaultMime = "video/mp4";
  FakeMediaRecorder.throwOnConstruct = false;
  FakeMediaRecorder.instances = [];
  tracks = [{ stop: vi.fn() }];
  const stream = { getTracks: () => tracks, getVideoTracks: () => tracks };
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
  vi.stubGlobal("navigator", {
    mediaDevices: { getUserMedia: vi.fn(async () => stream) },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("live camera MIME selection", () => {
  it("returns null when the browser supports none of the preferred types", () => {
    expect(resolveRecorderMimeType()).toBeNull();
    // Label fallback stays a non-empty string for existing callers.
    expect(pickSupportedRecordingMime()).toBe("video/webm");
  });

  it("prefers VP9 WebM when supported", () => {
    FakeMediaRecorder.supported = new Set(["video/webm;codecs=vp9", "video/mp4"]);
    expect(resolveRecorderMimeType()).toBe("video/webm;codecs=vp9");
  });

  it("builds the recorder without a mimeType when none is supported (iOS Safari)", async () => {
    FakeMediaRecorder.defaultMime = "video/mp4;codecs=avc1";
    const session = await requestLiveCaptureSession();
    session.start();
    expect(FakeMediaRecorder.instances[0].options).toBeUndefined();
    expect(session.mimeType).toBe("video/mp4;codecs=avc1");
    const file = await session.stop();
    expect(file.name).toBe("live-capture.mp4");
    expect(file.type).toBe("video/mp4");
  });

  it("passes the supported mimeType to the recorder", async () => {
    FakeMediaRecorder.supported = new Set(["video/webm;codecs=vp8"]);
    const session = await requestLiveCaptureSession();
    session.start();
    expect(FakeMediaRecorder.instances[0].options).toEqual({
      mimeType: "video/webm;codecs=vp8",
    });
    const file = await session.stop();
    expect(file.name).toBe("live-capture.webm");
  });
});

describe("live camera permission handling", () => {
  it.each([
    ["NotAllowedError", "camera_permission_denied"],
    ["NotFoundError", "camera_not_found"],
    ["NotReadableError", "camera_unavailable"],
  ])("maps %s to %s", async (name, code) => {
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: vi.fn(async () => {
          throw Object.assign(new Error(name), { name });
        }),
      },
    });
    await expect(requestLiveCaptureSession()).rejects.toMatchObject({ code });
  });

  it("reports unavailable when mediaDevices is missing (insecure page, in-app browser)", async () => {
    vi.stubGlobal("navigator", {});
    await expect(requestLiveCaptureSession()).rejects.toMatchObject({
      code: "camera_unavailable",
    });
  });

  it("never asks for the microphone unless audio is requested", async () => {
    await requestLiveCaptureSession();
    const nav = navigator as unknown as {
      mediaDevices: { getUserMedia: ReturnType<typeof vi.fn> };
    };
    expect(nav.mediaDevices.getUserMedia).toHaveBeenCalledWith({ video: true, audio: false });
  });
});

describe("live camera recorder edge cases", () => {
  it("turns a recorder constructor failure into a readable error", async () => {
    FakeMediaRecorder.throwOnConstruct = true;
    const session = await requestLiveCaptureSession();
    expect(() => session.start()).toThrow(LiveCaptureError);
    // A failed start does not count as started.
    await expect(session.stop()).rejects.toMatchObject({ code: "record_failed" });
  });

  it("stop() settles when the browser already stopped the recorder", async () => {
    const session = await requestLiveCaptureSession();
    session.start();
    FakeMediaRecorder.instances[0].endFromBrowser();
    const file = await session.stop();
    expect(file.size).toBeGreaterThan(0);
    expect(tracks[0].stop).toHaveBeenCalled();
  });

  it("release() stops camera tracks and blocks a later start", async () => {
    const session = await requestLiveCaptureSession();
    session.release();
    expect(tracks[0].stop).toHaveBeenCalled();
    expect(() => session.start()).toThrow(LiveCaptureError);
    expect(FakeMediaRecorder.instances).toHaveLength(0);
  });

  it("release() while recording stops the recorder and is safe to repeat", async () => {
    const session = await requestLiveCaptureSession();
    session.start();
    session.release();
    session.release();
    expect(FakeMediaRecorder.instances[0].state).toBe("inactive");
    expect(tracks[0].stop).toHaveBeenCalled();
  });
});

describe("live capture throttling", () => {
  it("publishes when the summary changes, not on every identical frame", () => {
    const gate = createSnapshotGate(jointMapSnapshotKey, 1000);
    const checking = assessJointMapPose(null);
    expect(gate.shouldPublish(checking, 0)).toBe(true);
    expect(gate.shouldPublish({ ...checking }, 100)).toBe(false);
    expect(gate.shouldPublish({ ...checking }, 250)).toBe(false);
    expect(gate.shouldPublish({ ...checking, visibleJointCount: 5 }, 300)).toBe(true);
  });

  it("still refreshes after the max interval", () => {
    const gate = createSnapshotGate(jointMapSnapshotKey, 1000);
    const snap = assessJointMapPose(null);
    expect(gate.shouldPublish(snap, 0)).toBe(true);
    expect(gate.shouldPublish(snap, 999)).toBe(false);
    expect(gate.shouldPublish(snap, 1000)).toBe(true);
  });

  it("reset() lets the next snapshot through", () => {
    const gate = createSnapshotGate(jointMapSnapshotKey, 10_000);
    const snap = assessJointMapPose(null);
    gate.shouldPublish(snap, 0);
    gate.reset();
    expect(gate.shouldPublish(snap, 1)).toBe(true);
  });

  it("readiness key ignores object identity but tracks indicator status", () => {
    const base: CaptureReadinessSnapshot = {
      indicators: [{ id: "lighting", label: "Lighting", status: "good" }],
      overall: "good",
      poorReasons: [],
      isExtremelyBad: false,
    };
    const same: CaptureReadinessSnapshot = {
      ...base,
      indicators: [{ ...base.indicators[0] }],
    };
    const worse: CaptureReadinessSnapshot = {
      ...base,
      indicators: [{ ...base.indicators[0], status: "bad" }],
    };
    expect(readinessSnapshotKey(base)).toBe(readinessSnapshotKey(same));
    expect(readinessSnapshotKey(base)).not.toBe(readinessSnapshotKey(worse));
  });
});

describe("pose landmarker disposal by mode", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("window", {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true }))
    );
  });

  async function loadClientWithFakeMediapipe() {
    fakeMediapipe.closes.length = 0;
    const mod = await import("@/lib/capture/pose-landmarker-client");
    return { mod, closes: fakeMediapipe.closes };
  }

  it("disposeVideoPoseLandmarker closes VIDEO and keeps IMAGE", async () => {
    const { mod, closes } = await loadClientWithFakeMediapipe();
    const image = await mod.getPoseLandmarkerForImage();
    const video = await mod.getPoseLandmarker();
    expect(image).not.toBeNull();
    expect(video).not.toBeNull();

    mod.disposeVideoPoseLandmarker();
    const videoEntry = closes.find((c) => c.mode === "VIDEO")!;
    const imageEntry = closes.find((c) => c.mode === "IMAGE")!;
    expect(videoEntry.calls).toBe(1);
    expect(imageEntry.calls).toBe(0);
    // Upload sampling still gets the same warmed instance.
    expect(await mod.getPoseLandmarkerForImage()).toBe(image);
    mod.resetPoseLandmarkerSingletonForTests();
    expect(imageEntry.calls).toBe(1);
  });

  it("a dispose during init does not leak the next session's landmarker", async () => {
    const { mod, closes } = await loadClientWithFakeMediapipe();
    const first = mod.getPoseLandmarker();
    mod.disposeVideoPoseLandmarker(); // overlay unmounted mid-load
    const second = await mod.getPoseLandmarker(); // overlay mounted again
    expect(await first).toBeNull();
    expect(second).not.toBeNull();

    mod.disposeVideoPoseLandmarker();
    const videoCloses = closes.filter((c) => c.mode === "VIDEO");
    expect(videoCloses.length).toBeGreaterThanOrEqual(1);
    // Every VIDEO landmarker that was built got closed exactly once.
    expect(videoCloses.every((c) => c.calls === 1)).toBe(true);
    mod.resetPoseLandmarkerSingletonForTests();
  });
});

const root = process.cwd();
const panelSource = readFileSync(
  path.join(root, "src/components/athlete/live-capture-panel.tsx"),
  "utf8"
);
const overlaySource = readFileSync(
  path.join(root, "src/components/athlete/capture-joint-map-overlay.tsx"),
  "utf8"
);

describe("live capture panel wiring", () => {
  it("releases a camera stream that arrives after the panel closed", () => {
    expect(panelSource).toContain("startRequestIdRef");
    expect(panelSource).toContain("camera_stream_released_stale");
    expect(panelSource).toMatch(/!mountedRef\.current \|\| requestId !== startRequestIdRef\.current/);
  });

  it("guards against a second camera request while one is open", () => {
    expect(panelSource).toContain("if (startInFlightRef.current) return;");
  });

  it("catches a recorder start failure after the countdown", () => {
    expect(panelSource).toMatch(/try \{\s*session\.start\(\);/);
  });

  it("does not rebuild the metronome on every render", () => {
    expect(panelSource).toContain("}, [targetBpm, setRhythmBpm]);");
    expect(panelSource).not.toContain("}, [targetBpm, rhythm]);");
  });

  it("throttles pose and readiness state updates", () => {
    expect(panelSource).toContain("poseGateRef.current.shouldPublish");
    expect(panelSource).toContain("onSnapshotChange={handleReadinessSnapshotChange}");
  });

  it("handles the camera turning off from outside", () => {
    expect(panelSource).toContain('addEventListener("ended"');
    expect(panelSource).toContain('removeEventListener("ended"');
  });

  it("live overlay disposes only the VIDEO landmarker", () => {
    expect(overlaySource).toContain("disposeVideoPoseLandmarker()");
    expect(overlaySource).not.toMatch(/\bdisposePoseLandmarker\(\)/);
  });
});
