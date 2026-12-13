import { describe, expect, it } from "vitest";
import { measureCapture } from "@/lib/motion-capture/legacy-extraction-bridge";
import type { MotionCaptureResult } from "@/lib/motion-capture/types";
import { buildSession, keyed, times } from "./synthetic-body";

const depth = keyed([[0, 0], [500, 0], [1500, 1], [2000, 1], [2800, 0], [3500, 0], [4500, 1], [5000, 1], [5800, 0], [6500, 0]]);
const session = buildSession(times(0, 6500, 30), (t) => ({ ankle: { x: 400, y: 1700 }, shin: 30 * depth(t), thigh: 80 * depth(t), trunk: 30 * depth(t) }));

describe("V2 bridge measurement hook", () => {
  it("measures a successful capture with the challenge's dedicated profile", () => {
    const rec = measureCapture({ ok: true, session } as unknown as MotionCaptureResult, { challengeId: "just-lift-squat-tempo-control" });
    expect(rec?.profileId).toBe("just-lift.squat-tempo-control");
    expect(rec?.attemptMetrics.find((m) => m.metricId === "rep_count")?.value).toBe(2);
  });

  it("falls back to the core profile for a V1 movement id", () => {
    const rec = measureCapture({ ok: true, session } as unknown as MotionCaptureResult, { movementId: "basic-jump-takeoff" });
    expect(rec?.profileId).toBe("core.jump-takeoff");
  });

  it("returns nothing for a failed capture or an unknown target", () => {
    expect(measureCapture({ ok: false, reason: "no_person" } as unknown as MotionCaptureResult, { challengeId: "just-lift-squat-tempo-control" })).toBeNull();
    expect(measureCapture({ ok: true, session } as unknown as MotionCaptureResult, { challengeId: "nope" })).toBeNull();
  });
});
