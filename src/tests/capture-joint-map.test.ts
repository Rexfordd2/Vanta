import { describe, expect, it } from "vitest";
import {
  assessJointMapPose,
  drawJointMapOnCanvas,
  mapBlazePoseLandmarks,
  type LivePoseLandmarks,
} from "@/lib/capture/capture-joint-map";

function sampleFullBodyLandmarks(): LivePoseLandmarks {
  const pts = {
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
  };
  return pts;
}

describe("capture joint map", () => {
  it("maps blaze pose array to keyed landmarks", () => {
    const raw = Array.from({ length: 33 }, (_, i) => ({
      x: 0.5,
      y: 0.1 + i * 0.02,
      visibility: 0.9,
    }));
    const mapped = mapBlazePoseLandmarks(raw);
    expect(mapped.nose?.x).toBe(0.5);
    expect(mapped.left_ankle).toBeDefined();
  });

  it("assesses full body pose as good when centered", () => {
    const snapshot = assessJointMapPose(sampleFullBodyLandmarks());
    expect(snapshot.fullBodyVisible).toBe(true);
    expect(snapshot.centered).toBe(true);
    expect(snapshot.quality).toBe("good");
  });

  it("warns when ankles missing", () => {
    const partial = sampleFullBodyLandmarks();
    delete partial.left_ankle;
    delete partial.right_ankle;
    const snapshot = assessJointMapPose(partial);
    expect(snapshot.fullBodyVisible).toBe(false);
    expect(snapshot.helperText).toMatch(/ankles/i);
  });

  it("draws skeleton without throwing", () => {
    const canvas = {
      width: 320,
      height: 480,
      getContext: () => ({
        clearRect: () => undefined,
        strokeRect: () => undefined,
        setLineDash: () => undefined,
        beginPath: () => undefined,
        moveTo: () => undefined,
        lineTo: () => undefined,
        stroke: () => undefined,
        arc: () => undefined,
        fill: () => undefined,
        strokeStyle: "",
        fillStyle: "",
        lineWidth: 0,
        lineCap: "",
      }),
    } as unknown as HTMLCanvasElement;
    const ctx = canvas.getContext("2d")!;
    expect(() =>
      drawJointMapOnCanvas(ctx, sampleFullBodyLandmarks(), {
        width: 320,
        height: 480,
        quality: "good",
      })
    ).not.toThrow();
  });
});
