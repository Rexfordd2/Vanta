import { describe, expect, it } from "vitest";
import {
  splitReps,
  MAX_TIMING_RESOLUTION_MS,
  REP_CONFIDENCE_FLOOR,
} from "@/lib/rep-analysis/rep-analysis";
import { measureHeightScale } from "@/lib/rep-analysis/height-scale";
import { getRepAnalysisAvailability, cmAllowedForView, getRepAnalysisExercise } from "@/lib/rep-analysis/rep-analysis-exercises";
import { readJoints } from "@/lib/rep-analysis/rep-joints";
import { buildDenseSampleTimestampsMs, assertSamplePlanValid } from "@/lib/capture/pose-adaptive-sampling";
import { REP_ANALYSIS_MAX_SAMPLES, POSE_HARD_MAX_SAMPLES } from "@/lib/capture/pose-stage-budgets";
import type { LiveCoachAssess } from "@/lib/capture/live-coach-engine";
import type { MovementId } from "@/types/movements";
import { JUMP, SIZE, clip, fault, frame, run, scoring, segment } from "@/tests/fixtures/rep-analysis-fixture";

// Synthetic harness only: these tests check the logic, never real-world accuracy.

describe("availability", () => {
  it("offers only exercises where the live coach is experimental or better, from its cue angles", () => {
    expect(getRepAnalysisAvailability({ movementId: JUMP, cameraAngle: "side", experimentalAllowed: true }).available).toBe(true);
    expect(getRepAnalysisAvailability({ movementId: JUMP, cameraAngle: "side", experimentalAllowed: false }).available).toBe(false);
    expect(getRepAnalysisAvailability({ movementId: JUMP, cameraAngle: "front", experimentalAllowed: true }).available).toBe(false);
    expect(getRepAnalysisAvailability({ movementId: "landing-mechanics", cameraAngle: "front_45", experimentalAllowed: true }).available).toBe(true);
    for (const id of ["sprint-mechanics", "first-step-acceleration"] as MovementId[]) {
      const a = getRepAnalysisAvailability({ movementId: id, cameraAngle: "side", experimentalAllowed: true });
      expect(a.available).toBe(false);
      if (!a.available) expect(a.message).toMatch(/Rep analysis/);
    }
  });

  it("returns no reps and the reason when the exercise is unavailable", () => {
    const a = run({ movementId: "sprint-mechanics" });
    expect(a.reps).toEqual([]);
    expect(a.verdict.tone).toBe("none");
    expect(a.verdict.text).toMatch(/Rep analysis/);
  });
});

describe("rep splitting", () => {
  it("finds each complete rep once, in order, the way the live coach does", () => {
    const reps = splitReps(clip(6), JUMP, "side", segment);
    expect(reps.map((r) => r.endMs)).toEqual([1500, 3000, 4500]);
    expect(reps[1]!.phases.map((p) => p.id)).toEqual(["countermovement", "reversal", "propulsion", "takeoff"]);
  });

  it("drops the window across a gap in tracking instead of joining across it", () => {
    const frames = clip(6).filter((f) => f.timestampMs < 2000 || f.timestampMs > 3200);
    const reps = splitReps(frames, JUMP, "side", segment);
    expect(reps.map((r) => r.endMs)).not.toContain(3000);
  });
});

describe("scores", () => {
  it("scores each rep with the existing engine and averages the scored reps for the set", () => {
    let n = 0;
    const a = run({ analyze: () => scoring([80, 71, 92][n++ % 3]!, []) });
    expect(a.reps.map((r) => r.score)).toEqual([80, 71, 92]);
    expect(a.setScore).toBe(81);
    expect(a.scoredCount).toBe(3);
  });
});

describe("poor tracking", () => {
  it("marks a rep not scored, with the reason, when required points are out of view", () => {
    const frames = clip(6, 83, { drop: (t) => (t > 1500 && t <= 3000 ? ["left_knee", "right_knee"] : []) });
    const a = run({ frames });
    const rep2 = a.reps.find((r) => r.endMs === 3000)!;
    expect(rep2.scored).toBe(false);
    expect(rep2.score).toBeNull();
    expect(rep2.notScoredReason).toMatch(/knee/);
    expect(rep2.checks.every((c) => c.status === "waiting")).toBe(true);
    expect(rep2.numbers.lowering?.seconds).toBeNull();
    expect(a.setScore).not.toBeNull();
  });

  it("marks a rep not scored when the capture gate says recapture or is below the published level", () => {
    let i = 0;
    const assess: LiveCoachAssess = () =>
      ({ decision: i++ === 0 ? "recapture" : "review", confidenceCap: i === 1 ? 20 : REP_CONFIDENCE_FLOOR - 1, reasons: ["Body partly out of frame."] }) as unknown as ReturnType<LiveCoachAssess>;
    const a = run({ assess });
    expect(a.reps.every((r) => !r.scored)).toBe(true);
    expect(a.reps[0]!.notScoredReason).toBe("Body partly out of frame.");
    expect(a.setScore).toBeNull();
    expect(a.verdict.tone).toBe("none");
    expect(a.verdict.text).toMatch(/No rep could be scored/);
  });

  it("does not show a score the engine declined to publish", () => {
    const a = run({ analyze: () => scoring(88, [], false) });
    expect(a.reps.every((r) => r.score == null)).toBe(true);
    expect(a.reps[0]!.notScoredReason).toBe("Too little evidence.");
  });

  it("says why when the engine throws", () => {
    const a = run({
      analyze: () => {
        throw new Error("boom");
      },
    });
    expect(a.reps[0]!.notScoredReason).toMatch(/could not be read/);
  });
});

describe("checks and verdict", () => {
  it("passes, fails or waits per fault, never guessing an unmeasured one", () => {
    const a = run({ analyze: () => scoring(62, [fault("poor_triple_extension", "critical", "hipKneeAnkleSequencing")]) });
    const checks = a.reps[0]!.checks;
    expect(checks.find((c) => c.faultId === "poor_triple_extension")!.status).toBe("fail");
    expect(checks.find((c) => c.faultId === "shallow_or_chaotic_load")!.status).toBe("pass");
    const arm = checks.find((c) => c.faultId === "passive_or_late_arm_swing")!;
    expect(arm.status).toBe("waiting");
    expect(arm.reason).toMatch(/Not measured/);
  });

  it("picks one fix: highest severity, with the measured number and the registry boundary as the target", () => {
    const a = run({
      analyze: () =>
        scoring(60, [fault("collapsing_chest_or_trunk", "major", "trunkPosition"), fault("poor_triple_extension", "critical", "hipKneeAnkleSequencing")]),
    });
    expect(a.verdict.tone).toBe("fix");
    expect(a.verdict.faultId).toBe("poor_triple_extension");
    expect(a.verdict.text).toBe("Extend hips, knees, ankles.");
    expect(a.verdict.measured).toBe("Triple extension: 151.2 deg, score 41 of 100");
    expect(a.verdict.target).toBe("aim for a triple extension score above 58");
    expect(a.verdict.repsSeen).toBe(3);
  });

  it("says nothing was flagged when scored reps show no fault", () => {
    expect(run().verdict).toMatchObject({ tone: "good" });
  });

  it("lists AI notes with the engine's confidence", () => {
    const a = run({ analyze: () => scoring(60, [fault("poor_triple_extension", "critical", "hipKneeAnkleSequencing")]) });
    expect(a.aiNotes[0]).toMatchObject({ repIndex: 1, confidence: 72 });
  });
});

describe("rep numbers and travel", () => {
  it("times each phase from the phase events", () => {
    const n = run().reps[0]!.numbers;
    expect(n.lowering).toEqual({ label: "Dip time", seconds: 0.4 });
    expect(n.pause).toEqual({ label: "Pause at the bottom", seconds: 0.2 });
    expect(n.lift).toEqual({ label: "Drive time", seconds: 0.6 });
    expect(n.peakSpeed).toBeGreaterThan(0);
  });

  it("shows waiting, not a time, when frames are too far apart to time phases", () => {
    const a = run({ frames: clip(6, MAX_TIMING_RESOLUTION_MS + 50) });
    for (const rep of a.reps.filter((r) => r.scored)) expect(rep.numbers.lowering?.seconds).toBeNull();
    expect(a.notes.join(" ")).toMatch(/too few frames/);
  });

  it("converts to cm from height over the measured head-to-floor pixels, and shows both", () => {
    const a = run();
    expect(a.unit).toBe("cm");
    expect(a.scale.ok).toBe(true);
    if (a.scale.ok) {
      expect(a.scale.scale.spanPx).toBeCloseTo(0.7 * 1920, 0);
      expect(a.scale.scale.cmPerPx).toBeCloseTo(172.7 / 1344, 4);
    }
    // 5% of 1920 px at 0.1285 cm per px is about 12.3 cm of dip.
    const lowest = Math.min(...a.travel.map((s) => s.value ?? 0));
    expect(lowest).toBeLessThan(-11);
    expect(lowest).toBeGreaterThan(-13);
  });

  it("falls back to a share of height without a height, or for a view where cm does not hold", () => {
    expect(run({ heightCm: null }).unit).toBe("percent_height");
    const landing = getRepAnalysisExercise("landing-mechanics")!;
    expect(cmAllowedForView(landing, "front_45")).toBe(false);
    const a = run({ movementId: "landing-mechanics", cameraAngle: "front_45" });
    expect(a.unit).toBe("percent_height");
    expect(a.notes.join(" ")).toMatch(/can't be converted/);
  });

  it("refuses a scale without a height, a video size or enough frames", () => {
    expect(measureHeightScale(clip(2), null, SIZE)).toEqual({ ok: false, reason: "no_height" });
    expect(measureHeightScale(clip(2), 170, null)).toEqual({ ok: false, reason: "no_video_size" });
    expect(measureHeightScale(clip(2).slice(0, 2), 170, SIZE)).toEqual({ ok: false, reason: "too_few_frames" });
  });
});

describe("live joints", () => {
  it("numbers each joint and leaves an unseen one waiting", () => {
    const exercise = getRepAnalysisExercise(JUMP)!;
    const seen = readJoints(exercise, frame(0, 0), SIZE, -3.2, "cm");
    expect(seen.map((r) => r.number)).toEqual([1, 2, 3, 4]);
    expect(seen[0]!.value).toMatch(/°$/);
    expect(seen[3]!.value).toBe("-3.2 cm");
    const hidden = readJoints(exercise, frame(0, 0, { drop: ["left_knee", "right_knee"] }), SIZE, null, "cm");
    expect(hidden[0]!.value).toBeNull();
    expect(hidden[3]!.value).toBeNull();
  });
});

describe("dense sampling for Rep Analysis only", () => {
  it("samples evenly at the asked rate, capped, without changing the grading cap", () => {
    const ts = buildDenseSampleTimestampsMs(6, 12);
    expect(ts.length).toBeGreaterThan(POSE_HARD_MAX_SAMPLES);
    expect(ts.length).toBeLessThanOrEqual(REP_ANALYSIS_MAX_SAMPLES);
    expect(assertSamplePlanValid(6, ts)).toBe(false);
    expect(assertSamplePlanValid(6, ts, REP_ANALYSIS_MAX_SAMPLES)).toBe(true);
    expect(buildDenseSampleTimestampsMs(90, 12).length).toBe(REP_ANALYSIS_MAX_SAMPLES);
    expect(buildDenseSampleTimestampsMs(6, 0)).toEqual([]);
  });
});
