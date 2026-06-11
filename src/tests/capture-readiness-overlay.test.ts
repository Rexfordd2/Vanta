import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { assessCaptureReadiness } from "@/lib/capture/capture-readiness";
import { isRepUnconfident } from "@/components/athlete/unconfident-clip-guidance";

const overlaySource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/capture-readiness-overlay.tsx"),
  "utf8"
);
const guidanceSource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/unconfident-clip-guidance.tsx"),
  "utf8"
);
const gameScreensSource = readFileSync(
  resolve(process.cwd(), "src/components/game-modes/game-mode-screens.tsx"),
  "utf8"
);

function mockImageData(width: number, height: number, luma: number) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = luma;
    data[i + 1] = luma;
    data[i + 2] = luma;
    data[i + 3] = 255;
  }
  return { width, height, data } as ImageData;
}

describe("capture-readiness overlay module", () => {
  it("exports overlay with setup indicator pills", () => {
    expect(overlaySource).toContain("CaptureReadinessOverlay");
    expect(overlaySource).toContain("Setup check");
    expect(overlaySource).toContain("IndicatorPill");
  });

  it("exports stop/submit confirmation for poor setup", () => {
    expect(overlaySource).toContain("CaptureReadinessConfirm");
    expect(overlaySource).toContain("Submit anyway");
    expect(overlaySource).toContain("Re-record");
    expect(overlaySource).toContain("Upload instead");
  });

  it("live capture wires overlay and poor-setup confirm flow", () => {
    const liveCaptureSource = readFileSync(
      resolve(process.cwd(), "src/components/athlete/live-capture-panel.tsx"),
      "utf8"
    );
    expect(liveCaptureSource).toContain("CaptureReadinessOverlay");
    expect(liveCaptureSource).toContain("CaptureReadinessConfirm");
    expect(liveCaptureSource).toContain("readinessSnapshot");
  });

  it("assessment includes core setup indicators", () => {
    const snapshot = assessCaptureReadiness({
      cameraAngle: "side",
      isRecording: false,
      brightness: 120,
      motionLevel: null,
      stability: 0.9,
      rhythmEnabled: true,
      rhythmActive: true,
      rhythmSoundActive: true,
      videoReady: true,
    });
    const ids = snapshot.indicators.map((i) => i.id);
    expect(ids).toContain("full_body");
    expect(ids).toContain("lighting");
    expect(ids).toContain("angle");
    expect(ids).toContain("rhythm");
  });
});

describe("capture-readiness brightness and motion (mock ImageData)", () => {
  it("detects brighter vs darker frames", async () => {
    const { estimateBrightnessFromImageData, estimateMotionFromImageData } =
      await import("@/lib/capture/capture-readiness");
    const bright = mockImageData(32, 24, 200);
    const dark = mockImageData(32, 24, 20);
    expect(estimateBrightnessFromImageData(bright)).toBeGreaterThan(150);
    expect(estimateBrightnessFromImageData(dark)).toBeLessThan(40);
  });

  it("detects motion between consecutive frames", async () => {
    const { estimateMotionFromImageData } = await import("@/lib/capture/capture-readiness");
    const a = mockImageData(32, 24, 100);
    const b = mockImageData(32, 24, 100);
    b.data[0] = 220;
    expect(estimateMotionFromImageData(a, b)).toBeGreaterThan(0);
  });
});

describe("unconfident clip guidance", () => {
  it("detects unconfident reps from confidence score and insufficient video grading", () => {
    expect(
      isRepUnconfident({
        confidenceKnown: true,
        confidenceScore: 12,
        confidenceLevel: "low",
        requiresReview: true,
        metricScores: [],
        videoGrading: { sufficient: false } as never,
      })
    ).toBe(true);
  });

  it("renders actionable guidance copy and CTAs in module source", () => {
    expect(guidanceSource).toContain("Could not confidently grade this clip");
    expect(guidanceSource).toContain("Confidence:");
    expect(guidanceSource).toContain("Re-record with setup guide");
    expect(guidanceSource).toContain("Upload another clip");
    expect(guidanceSource).toContain("Try side angle");
    expect(guidanceSource).toContain("Return to game challenge");
  });

  it("game result screen links low-confidence failures back to re-record", () => {
    const componentsSource = readFileSync(
      resolve(process.cwd(), "src/components/game-modes/game-mode-components.tsx"),
      "utf8"
    );
    expect(gameScreensSource).toContain("GameLowConfidenceResultCard");
    expect(componentsSource).toContain("Re-record with setup guide");
  });
});
