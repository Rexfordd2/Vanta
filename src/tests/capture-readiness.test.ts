import { describe, expect, it } from "vitest";
import {
  assessCaptureReadiness,
  estimateStabilityFromMotion,
} from "@/lib/capture/capture-readiness";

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

describe("capture-readiness brightness detection", () => {
  it("returns higher luma for bright frames", async () => {
    const { estimateBrightnessFromImageData } = await import("@/lib/capture/capture-readiness");
    const bright = mockImageData(32, 24, 200);
    const dark = mockImageData(32, 24, 20);
    expect(estimateBrightnessFromImageData(bright)).toBeGreaterThan(150);
    expect(estimateBrightnessFromImageData(dark)).toBeLessThan(40);
  });

  it("flags bad lighting in readiness assessment", () => {
    const snapshot = assessCaptureReadiness({
      cameraAngle: "side",
      isRecording: false,
      brightness: 25,
      motionLevel: null,
      stability: 0.9,
      rhythmEnabled: false,
      rhythmActive: false,
      videoReady: true,
    });
    const lighting = snapshot.indicators.find((i) => i.id === "lighting");
    expect(lighting?.status).toBe("bad");
  });
});

describe("capture-readiness motion detection", () => {
  it("detects motion between consecutive frames", async () => {
    const { estimateMotionFromImageData } = await import("@/lib/capture/capture-readiness");
    const a = mockImageData(32, 24, 100);
    const b = mockImageData(32, 24, 100);
    b.data[0] = 220;
    expect(estimateMotionFromImageData(a, b)).toBeGreaterThan(0);
  });

  it("maps stability inversely from motion", () => {
    expect(estimateStabilityFromMotion(0.01)).toBeGreaterThan(0.9);
    expect(estimateStabilityFromMotion(0.2)).toBeLessThan(0.5);
  });

  it("warns when no movement during recording", () => {
    const snapshot = assessCaptureReadiness({
      cameraAngle: "side",
      isRecording: true,
      brightness: 120,
      motionLevel: 0.001,
      stability: 0.95,
      rhythmEnabled: true,
      rhythmActive: false,
      videoReady: true,
    });
    const motion = snapshot.indicators.find((i) => i.id === "motion");
    expect(motion?.status).toBe("warning");
  });
});

describe("assessCaptureReadiness poor setup", () => {
  it("collects poor reasons for warning/bad indicators", () => {
    const snapshot = assessCaptureReadiness({
      cameraAngle: "front",
      isRecording: true,
      brightness: 30,
      motionLevel: 0.001,
      stability: 0.4,
      rhythmEnabled: true,
      rhythmActive: false,
      videoReady: true,
    });
    expect(snapshot.poorReasons.length).toBeGreaterThan(0);
    expect(snapshot.overall === "warning" || snapshot.overall === "bad").toBe(true);
  });
});
