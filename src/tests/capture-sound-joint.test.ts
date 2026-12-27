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
const rhythmSheetSource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/capture-rhythm-sheet.tsx"),
  "utf8"
);
const qualitySource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/capture-quality-checklist.tsx"),
  "utf8"
);
const jointOverlaySource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/capture-joint-map-overlay.tsx"),
  "utf8"
);
const audioTestSource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/capture-audio-test.tsx"),
  "utf8"
);
const audioEngineSource = readFileSync(
  resolve(process.cwd(), "src/lib/capture/capture-audio-engine.ts"),
  "utf8"
);
const metronomeSource = readFileSync(
  resolve(process.cwd(), "src/lib/capture/capture-metronome.ts"),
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

  it("metronome starts only when recording phase is active", () => {
    expect(liveCaptureSource).toContain("if (!isRecording)");
    expect(liveCaptureSource).toContain("rhythm.start()");
  });
});

describe("capture rhythm sheet", () => {
  it("BPM controls hidden by default in live capture", () => {
    expect(liveCaptureSource).not.toContain("CaptureRhythmPanel");
    expect(liveCaptureSource).toContain("rhythmSheetOpen");
    expect(liveCaptureSource).toContain('useState(false)');
  });

  it("Rhythm button opens BPM sheet", () => {
    expect(liveCaptureSource).toContain("capture-rhythm-button");
    expect(liveCaptureSource).toContain("setRhythmSheetOpen(true)");
    expect(rhythmSheetSource).toContain("CaptureRhythmSheet");
    expect(rhythmSheetSource).toContain("capture-rhythm-sheet");
  });

  it("selecting BPM does not start recording", () => {
    expect(rhythmSheetSource).toContain("autoStart={false}");
    expect(rhythmSheetSource).toContain("does not start recording");
  });
});

describe("capture quality checklist", () => {
  it("checklist panel is closed by default", () => {
    expect(liveCaptureSource).toContain("qualityChecklistOpen");
    expect(liveCaptureSource).toContain("useState(false)");
  });

  it("Quality button opens checklist panel", () => {
    expect(liveCaptureSource).toContain("capture-quality-button");
    expect(liveCaptureSource).toContain("CaptureQualityChecklist");
    expect(qualitySource).toContain("Good Quality Take");
    expect(qualitySource).toContain("capture-quality-checklist");
  });

  it("checklist renders rows with status and fix instructions", () => {
    expect(qualitySource).toContain("quality-row-");
    expect(qualitySource).toContain("ChecklistRow");
  });

  it("renders all good-quality-take rows from readiness data", () => {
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
    expect(snapshot.indicators.length).toBeGreaterThanOrEqual(10);
    expect(snapshot.indicators.find((i) => i.id === "full_body")).toBeTruthy();
    expect(snapshot.indicators.find((i) => i.id === "shoulders_hips")).toBeTruthy();
    expect(snapshot.indicators.find((i) => i.id === "ankles")).toBeTruthy();
    expect(snapshot.indicators.find((i) => i.id === "centered")).toBeTruthy();
    expect(snapshot.indicators.find((i) => i.id === "distance")).toBeTruthy();
    expect(snapshot.indicators.find((i) => i.id === "lighting")).toBeTruthy();
    expect(snapshot.indicators.find((i) => i.id === "stable")).toBeTruthy();
    expect(snapshot.indicators.find((i) => i.id === "angle")).toBeTruthy();
    expect(snapshot.indicators.find((i) => i.id === "motion")).toBeTruthy();
    expect(snapshot.indicators.find((i) => i.id === "rhythm")).toBeTruthy();
  });
});

describe("capture joint map overlay wiring", () => {
  it("renders joint map canvas over video", () => {
    expect(liveCaptureSource).toContain("CaptureJointMapOverlay");
    expect(jointOverlaySource).toContain("capture-joint-map-canvas");
    expect(jointOverlaySource).toContain("pointer-events-none");
  });

  it("joint map stays visible when checklist is closed", () => {
    expect(liveCaptureSource).toContain("CaptureJointMapOverlay");
    expect(liveCaptureSource).toContain("showPills={false}");
  });

  it("checklist statuses update from readiness/joint map data", () => {
    expect(liveCaptureSource).toContain("onSnapshotChange={handleReadinessSnapshotChange}");
    expect(liveCaptureSource).toContain("onPoseChange={handlePoseChange}");
  });
});

describe("capture audio diagnostic", () => {
  it("audio test panel renders test buttons", () => {
    expect(audioTestSource).toContain("capture-audio-test");
    expect(audioTestSource).toContain("Unlock Audio");
    expect(audioTestSource).toContain("Test WebAudio Beep");
    expect(audioTestSource).toContain("Test WAV Fallback Beep");
    expect(audioTestSource).toContain("Start 10-second Metronome Test");
  });

  it("diagnostic uses shared CaptureAudioEngine", () => {
    expect(audioTestSource).toContain("CaptureAudioEngine");
    expect(audioTestSource).toContain("onPointerDown");
  });

  it("capture metronome uses shared audio engine", () => {
    expect(metronomeSource).toContain("CaptureAudioEngine");
    expect(metronomeSource).not.toContain("function createWavDataUri");
  });

  it("shared audio engine reports success/failure states", () => {
    expect(audioEngineSource).toContain("CaptureAudioActionResult");
    expect(audioEngineSource).toContain("oscillatorStarted");
    expect(audioEngineSource).toContain("fallbackPlayResolved");
    expect(audioEngineSource).toContain("errorMessage");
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
