// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { BodyReactionBreakdown } from "@/components/arena/body-reaction-breakdown";

afterEach(cleanup);

const view = {
  label: "Camera-estimated response time",
  measurementSource: "Phone camera body tracking, read on this phone",
  cueMode: "visual" as const,
  trials: 6,
  valid: 4,
  invalid: 2,
  medianMs: 412,
  bestMs: 380,
  consistencyMs: 24,
  falseStarts: 1,
  wrongDirections: 1,
  missed: 0,
  lowConfidence: 0,
  trackingInterruptions: 0,
  directionAccuracyPct: 80,
};

describe("body reaction results", () => {
  it("shows every result the brief asks for, labelled as a camera estimate", () => {
    render(<BodyReactionBreakdown view={view} />);
    for (const text of [
      "Camera-estimated response time",
      "4 of 6",
      "412 ms",
      "380 ms",
      "± 24 ms",
      "80%",
      /Measured by: Phone camera body tracking/,
      /not laboratory reaction times/,
    ]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.getByText("False starts").nextSibling?.textContent).toBe("1");
    expect(screen.getByText("Tracking interruptions").nextSibling?.textContent).toBe("0");
  });

  it("shows dashes, not zeros, when there are too few valid rounds", () => {
    render(<BodyReactionBreakdown view={{ ...view, valid: 2, medianMs: null, bestMs: null, consistencyMs: null }} />);
    expect(screen.getByText("Median").nextSibling?.textContent).toBe("—");
    expect(screen.getByText("Best valid").nextSibling?.textContent).toBe("—");
  });

  it("never calls a body time a reaction time or processing speed", () => {
    const sources = [
      "src/components/arena/body-reaction-breakdown.tsx",
      "src/components/arena/move-on-cue-play-panel.tsx",
      "src/app/app/arena-pack-actions.ts",
    ].map((path) => readFileSync(resolve(process.cwd(), path), "utf8"));
    for (const src of sources) {
      expect(src).not.toMatch(/processing speed|neurological|lab-grade|laboratory-grade/i);
      for (const line of src.split("\n").filter((l) => /reaction time/i.test(l))) {
        expect(line).toMatch(/not (laboratory|a laboratory)|not lab/i);
      }
    }
  });
});
