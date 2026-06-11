import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  GRADE_CAMERA_OPTIONS,
  GRADE_METRICS,
} from "@/lib/capture/grade-clip-config";

const gradeScreenSource = readFileSync(
  resolve(process.cwd(), "src/components/athlete/grade-clip-screen.tsx"),
  "utf8"
);

describe("Grade tab UX config", () => {
  it("exposes camera angle options including side and rear", () => {
    const ids = GRADE_CAMERA_OPTIONS.map((opt) => opt.id);
    expect(ids).toContain("front");
    expect(ids).toContain("side");
    expect(ids).toContain("rear_45");
    expect(ids).toContain("rear");
  });

  it("lists what Vanta grades without movement-type chooser labels", () => {
    expect(GRADE_METRICS.join(" ")).toMatch(/form/i);
    expect(GRADE_METRICS.join(" ")).toMatch(/rhythm/i);
    expect(GRADE_METRICS.join(" ")).toMatch(/range of motion/i);
  });

  it("does not render a movement-type chooser on the Grade screen", () => {
    expect(gradeScreenSource).not.toContain("grade-movement-label");
    expect(gradeScreenSource).not.toContain("setMovementId");
  });

  it("includes record/upload actions, recent results, and game-mode next steps", () => {
    expect(gradeScreenSource).toContain("Record live video");
    expect(gradeScreenSource).toContain("Upload from camera roll");
    expect(gradeScreenSource).toContain("Recent results");
    expect(gradeScreenSource).toContain("Try another game mode");
    expect(gradeScreenSource).toContain("Continue previous game attempt");
    expect(gradeScreenSource).toContain("Submit another clip");
  });

  it("passes live-record source and rhythm metadata into the upload pipeline", () => {
    const liveCaptureSource = readFileSync(
      resolve(process.cwd(), "src/components/athlete/live-capture-panel.tsx"),
      "utf8"
    );
    expect(liveCaptureSource).toContain('source: "record"');
    expect(gradeScreenSource).toContain("rhythmCapture");
    expect(gradeScreenSource).toContain("durationMs");
  });

  it("launches full-screen live capture with readiness overlay wiring", () => {
    expect(gradeScreenSource).toContain("FullScreenCaptureViewer");
    expect(gradeScreenSource).toContain("LiveCapturePanel");
    expect(gradeScreenSource).toContain("setCaptureOpen(true)");
  });
});
