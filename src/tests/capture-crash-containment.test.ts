import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyEnhancementWarnings,
  createCaptureSessionManifest,
  finalizeManifestForSubmit,
} from "@/lib/capture/capture-session-manifest";

const liveCaptureSource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/live-capture-panel.tsx"),
  "utf8"
);
const jointOverlaySource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/capture-joint-map-overlay.tsx"),
  "utf8"
);
const readinessSource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/capture-readiness-overlay.tsx"),
  "utf8"
);
const boundarySource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/capture-enhancements-boundary.tsx"),
  "utf8"
);
const gradeScreenSource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/grade-clip-screen.tsx"),
  "utf8"
);
const readinessLibSource = readFileSync(
  resolve(process.cwd(), "src/lib/capture/capture-readiness.ts"),
  "utf8"
);

const sessionId = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";

describe("capture crash containment wiring", () => {
  it("isolates enhancements behind an error boundary", () => {
    expect(liveCaptureSource).toContain("CaptureEnhancementsBoundary");
    expect(boundarySource).toContain("CaptureEnhancementsBoundary");
    expect(liveCaptureSource).toContain("onEnhancementFailed");
  });

  it("uses stable pose callbacks to avoid effect restart loops", () => {
    expect(liveCaptureSource).toContain("useCallback");
    expect(liveCaptureSource).toContain("handlePoseChange");
    expect(jointOverlaySource).toContain("onPoseChangeRef");
    expect(jointOverlaySource).not.toMatch(/}, \[enabled, videoRef, onPoseChange\]/);
  });

  it("tracks joint map status and shows unavailable message", () => {
    expect(liveCaptureSource).toContain("jointMapStatus");
    expect(liveCaptureSource).toContain("poseDetectionEnabled");
    expect(jointOverlaySource).toContain("JointMapStatus");
    expect(jointOverlaySource).toContain('"unavailable"');
    expect(jointOverlaySource).toContain("capture-joint-map-unavailable");
    expect(jointOverlaySource).toContain(
      "Joint map unavailable — video capture still works."
    );
  });

  it("keeps record and upload controls when enhancements fail", () => {
    expect(liveCaptureSource).toContain("capture-record-button");
    expect(liveCaptureSource).toContain("capture-upload-instead");
    expect(liveCaptureSource).toContain("capture-stop-button");
    expect(liveCaptureSource).toContain("enhancementsFailed");
  });

  it("shows camera failure fallback with retry and upload", () => {
    expect(liveCaptureSource).toContain("capture-camera-unavailable");
    expect(liveCaptureSource).toContain("capture-retry-camera");
    expect(liveCaptureSource).toContain("capture-upload-fallback");
    expect(liveCaptureSource).toContain("Camera unavailable. Upload a video instead.");
  });

  it("waits for video metadata before pose detection", () => {
    expect(jointOverlaySource).toContain("waitForVideoDimensions");
    expect(jointOverlaySource).toContain("loadedmetadata");
    expect(jointOverlaySource).toContain("video.videoWidth === 0");
  });

  it("wraps joint map and readiness ticks in try/catch", () => {
    expect(jointOverlaySource).toContain("joint_map_tick_failed");
    expect(readinessSource).toContain("readiness_tick_failed");
  });

  it("cancels RAF/intervals and disposes pose landmarker on unmount", () => {
    expect(jointOverlaySource).toContain("cancelAnimationFrame");
    // One self-scheduling loop (no interval), so frames can't pile up in the background.
    expect(jointOverlaySource).toContain("clearTimeout");
    expect(jointOverlaySource).not.toContain("setInterval");
    expect(jointOverlaySource).toContain("disposeVideoPoseLandmarker");
    expect(liveCaptureSource).toContain("activeSessionRef.current.release");
  });

  it("shows readiness limited message without blocking record", () => {
    expect(readinessSource).toContain("capture-readiness-limited");
    expect(readinessSource).toContain(
      "Setup checklist limited — record or upload still works."
    );
  });

  it("grade tab gates live capture behind FLAGS.liveCamera", () => {
    expect(gradeScreenSource).toContain("FLAGS.liveCamera");
    expect(gradeScreenSource).toContain("LiveCapturePanel");
    expect(gradeScreenSource).toContain("FullScreenCaptureViewer");
  });
});

describe("capture manifest when enhancements fail", () => {
  it("still creates manifest with null joint map snapshot", () => {
    const manifest = createCaptureSessionManifest({
      source: "record",
      movementId: "basic-jump-takeoff",
      cameraAngle: "side",
      captureSessionId: sessionId,
    });
    const finalized = finalizeManifestForSubmit(manifest, {
      durationMs: 4000,
      jointMapSnapshot: null,
      readinessSnapshot: null,
      jointMapAvailable: false,
      readinessLimited: true,
    });
    expect(finalized.jointMapSnapshot).toBeUndefined();
    expect(finalized.warnings).toContain("joint_map_unavailable");
    expect(finalized.warnings).toContain("readiness_limited");
    expect(finalized.captureQualityScore).toBeTypeOf("number");
  });

  it("preserves game mode attemptId when joint map fails", () => {
    const manifest = createCaptureSessionManifest({
      source: "record",
      movementId: "landing-mechanics",
      cameraAngle: "side",
      captureSessionId: sessionId,
      gameContext: {
        gameModeId: "just-lift",
        challengeId: "just-lift-squat-tempo-control",
        attemptId: "11111111-2222-3333-4444-555555555555",
      },
    });
    const finalized = finalizeManifestForSubmit(manifest, {
      durationMs: 5000,
      jointMapSnapshot: null,
      jointMapAvailable: false,
    });
    expect(finalized.attemptId).toBe("11111111-2222-3333-4444-555555555555");
    expect(finalized.resultDestination).toBe("game_result");
    expect(finalized.entryPoint).toBe("game_mode");
    expect(finalized.captureTag).toMatch(/^VANTA-JUSTLIFT-/);
  });

  it("applyEnhancementWarnings merges unique warning codes", () => {
    const manifest = createCaptureSessionManifest({
      source: "upload",
      movementId: "basic-jump-takeoff",
      cameraAngle: "side",
      captureSessionId: sessionId,
    });
    const warned = applyEnhancementWarnings(manifest, {
      jointMapAvailable: false,
      readinessLimited: true,
    });
    expect(warned.warnings).toEqual(
      expect.arrayContaining(["joint_map_unavailable", "readiness_limited"])
    );
  });
});

describe("sampleVideoFrame with zero dimensions", () => {
  it("guards zero width/height before drawing frames", () => {
    expect(readinessLibSource).toContain("video.videoWidth === 0 || video.videoHeight === 0");
    expect(readinessLibSource).toContain("return null");
  });
});
