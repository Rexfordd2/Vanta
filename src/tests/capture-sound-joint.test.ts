import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { assessCaptureReadiness } from "@/lib/capture/capture-readiness";
import { assessJointMapPose } from "@/lib/capture/capture-joint-map";

const liveCaptureSource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/live-capture-panel.tsx"),
  "utf8"
);
const soundSheetSource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/capture-sound-settings-sheet.tsx"),
  "utf8"
);
const jointOverlaySource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/capture-joint-map-overlay.tsx"),
  "utf8"
);
const fullScreenSource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/full-screen-capture-viewer.tsx"),
  "utf8"
);

describe("capture sound settings flow", () => {
  it("opens sound settings sheet without tying to record", () => {
    expect(liveCaptureSource).toContain("CaptureSoundSettingsSheet");
    expect(liveCaptureSource).toContain("soundSettingsOpen");
    expect(liveCaptureSource).toContain("setSoundSettingsOpen(true)");
    expect(liveCaptureSource).toContain("handleRecord");
    expect(liveCaptureSource).not.toContain("autoStart={soundSettingsOpen");
  });

  it("sound sheet closes on Done and mode selection", () => {
    expect(soundSheetSource).toContain("Done");
    expect(soundSheetSource).toContain("onClose()");
    expect(soundSheetSource).toContain("selectMode");
  });

  it("recording starts only from Start Recording button", () => {
    expect(liveCaptureSource).toContain('onClick={handleRecord}');
    expect(liveCaptureSource).toContain("Start Recording");
    expect(liveCaptureSource).not.toContain("autoStart={soundSettingsOpen");
  });

  it("Enable Sound and Test Beep use pointer handlers", () => {
    expect(soundSheetSource).toContain("onPointerDown");
    expect(soundSheetSource).toContain("Enable Sound");
    expect(soundSheetSource).toContain("Test Beep");
  });

  it("shows blocked state copy in sheet", () => {
    expect(soundSheetSource).toContain("Sound is blocked");
  });

  it("metronome starts only when recording phase is active", () => {
    expect(liveCaptureSource).toContain("if (!isRecording)");
    expect(liveCaptureSource).toContain("rhythm.start()");
  });
});

describe("capture joint map overlay wiring", () => {
  it("renders joint map canvas over video", () => {
    expect(liveCaptureSource).toContain("CaptureJointMapOverlay");
    expect(jointOverlaySource).toContain("capture-joint-map-canvas");
    expect(jointOverlaySource).toContain("pointer-events-none");
  });

  it("fullscreen viewer shows compact sound status with mode", () => {
    expect(fullScreenSource).toContain("soundMode");
    expect(fullScreenSource).toContain("compactSoundStatusLabel");
  });
});

describe("readiness uses joint visibility", () => {
  it("marks full body good when pose snapshot is complete", () => {
    const pose = assessJointMapPose({
      nose: { x: 0.5, y: 0.15, visibility: 0.95 },
      left_shoulder: { x: 0.42, y: 0.28, visibility: 0.95 },
      right_shoulder: { x: 0.58, y: 0.28, visibility: 0.95 },
      left_elbow: { x: 0.38, y: 0.42, visibility: 0.9 },
      right_elbow: { x: 0.62, y: 0.42, visibility: 0.9 },
      left_wrist: { x: 0.35, y: 0.55, visibility: 0.88 },
      right_wrist: { x: 0.65, y: 0.55, visibility: 0.88 },
      left_hip: { x: 0.44, y: 0.52, visibility: 0.92 },
      right_hip: { x: 0.56, y: 0.52, visibility: 0.92 },
      left_knee: { x: 0.43, y: 0.7, visibility: 0.9 },
      right_knee: { x: 0.57, y: 0.7, visibility: 0.9 },
      left_ankle: { x: 0.42, y: 0.88, visibility: 0.85 },
      right_ankle: { x: 0.58, y: 0.88, visibility: 0.85 },
    });
    const snapshot = assessCaptureReadiness({
      cameraAngle: "side",
      isRecording: false,
      brightness: 120,
      motionLevel: null,
      stability: 0.9,
      rhythmEnabled: true,
      rhythmActive: false,
      rhythmSoundActive: false,
      videoReady: true,
      poseSnapshot: pose,
    });
    const fullBody = snapshot.indicators.find((i) => i.id === "full_body");
    expect(fullBody?.status).toBe("good");
  });
});
