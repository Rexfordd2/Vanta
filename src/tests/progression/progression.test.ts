import { describe, expect, it } from "vitest";
import { measureSession, PROFILES_BY_ID } from "@/lib/measurement";
import { scoreMeasurement } from "@/lib/scoring-v2/score";
import { BENCHMARK_BETTER } from "@/lib/reports/build";
import {
  buildMovementHistory,
  checkComparable,
  compareBenchmarks,
  judgeCorrection,
  planCorrection,
  progressionModeFor,
  runCorrectionLoop,
  type ComparableAttempt,
  type HistoryAttempt,
} from "@/lib/progression";
import { record } from "../scoring-v2/fixtures";
import { buildSession, keyed, times, type BodyPose } from "../measurement/synthetic-body";

const NOW = () => new Date("2026-12-14T00:00:00.000Z");
const SQUAT = "just-lift.squat-tempo-control";
const PUSH = "just-lift.push-up-rhythm-test";

let n = 0;
function attempt(profileId: string, reps: Array<Record<string, number | { value: number; plusMinus?: number }>>, opts: { view?: "sagittal" | "frontal"; rateHz?: number; attempt?: Record<string, number>; at?: string } = {}): HistoryAttempt {
  const rec = record(profileId, opts.attempt ?? {}, reps, { view: opts.view, rateHz: opts.rateHz });
  return { repId: `r${++n}`, capturedAt: opts.at ?? `2026-12-1${n % 10}T10:00:00.000Z`, record: rec, score: scoreMeasurement(rec), movementLabel: "Squat" };
}
const squat = (...depths: number[]) => attempt(SQUAT, depths.map((d) => ({ thigh_angle_at_bottom_deg: d })));

describe("judging a correction against measurement uncertainty", () => {
  it("counts a squat that reaches depth beyond the uncertainty as achieved", () => {
    const v = judgeCorrection(squat(25, 25, 25), squat(-5, -5, -5), "squat.depth");
    expect(v.outcome).toBe("achieved");
    expect(v.change).toBe(30);
    expect(v.uncertainty).toBeCloseTo(7.07, 1); // sqrt(5² + 5²)
  });

  it("doesn't count a met/not-met flip that sits inside the uncertainty", () => {
    const before = squat(6, 6, 6); // just outside the 5° tolerance: not met
    const after = squat(4, 4, 4); // just inside: met (benefit of the doubt)
    expect(before.score!.criteria.find((c) => c.criterionId === "squat.depth")!.status).toBe("not_met");
    expect(after.score!.criteria.find((c) => c.criterionId === "squat.depth")!.status).toBe("met");
    const v = judgeCorrection(before, after, "squat.depth");
    expect(v.outcome).toBe("within_uncertainty");
    expect(v.detail).toMatch(/isn't counted/);
  });

  it("widens the band when the metric reports a larger ± resolution", () => {
    const v = judgeCorrection(
      attempt(SQUAT, [{ thigh_angle_at_bottom_deg: { value: 30, plusMinus: 12 } }]),
      attempt(SQUAT, [{ thigh_angle_at_bottom_deg: { value: 15, plusMinus: 12 } }]),
      "squat.depth"
    );
    expect(v.uncertainty).toBeCloseTo(16.97, 1);
    expect(v.outcome).toBe("within_uncertainty");
  });

  it("reports progress toward a target that isn't met yet as improved, and the reverse as regressed", () => {
    expect(judgeCorrection(squat(40, 40), squat(20, 20), "squat.depth").outcome).toBe("improved");
    expect(judgeCorrection(squat(0, 0), squat(20, 20), "squat.depth").outcome).toBe("regressed");
    expect(judgeCorrection(squat(-10), squat(-12), "squat.depth").outcome).toBe("held");
  });

  it("refuses to compare different camera views, profiles or scoring versions", () => {
    const side = squat(20);
    const front = attempt(SQUAT, [{ thigh_angle_at_bottom_deg: -5 }], { view: "frontal" });
    const c = checkComparable(side, front);
    expect(c.comparable).toBe(false);
    expect(c.reasons.join(" ")).toMatch(/camera view differs/);
    expect(judgeCorrection(side, front, "squat.depth").outcome).toBe("not_comparable");
    const push = attempt(PUSH, [{ rep_min_joint_angle: 80 }]);
    expect(checkComparable(side, push).reasons.join(" ")).toMatch(/different movements/);
    const old: ComparableAttempt = { ...side, score: { ...side.score!, scoringProfileVersion: "1.0.0" } };
    expect(checkComparable(old, squat(0)).reasons.join(" ")).toMatch(/different scoring versions/);
  });

  it("flags different frame rates as a caution without blocking the comparison", () => {
    const c = checkComparable(attempt(SQUAT, [{ thigh_angle_at_bottom_deg: 20 }], { rateHz: 30 }), attempt(SQUAT, [{ thigh_angle_at_bottom_deg: 0 }], { rateHz: 120 }));
    expect(c.comparable).toBe(true);
    expect(c.cautions.join(" ")).toMatch(/frame rates differ/);
  });

  it("needs more than one rep's worth of change on share-of-reps checks", () => {
    const four = (pct: number) => attempt(SQUAT, [{}, {}, {}, {}].map(() => ({ thigh_angle_at_bottom_deg: -5 })), { attempt: { beats_on_time_pct: pct } });
    const crit = four(50).score!.criteria.find((c) => c.objective === "rhythm")!;
    expect(judgeCorrection(four(50), four(75), crit.criterionId).outcome).toBe("within_uncertainty");
    expect(judgeCorrection(four(25), four(75), crit.criterionId).outcome).toBe("improved");
  });

  it("is not_measured when the check wasn't measured on both attempts", () => {
    const blank = attempt(SQUAT, [{ rep_duration_s: 2 }]);
    expect(judgeCorrection(blank, squat(0), "squat.depth").outcome).toBe("not_measured");
  });
});

describe("the correction loop", () => {
  it("plans the scorer's primary correction with the moments, a drill and a retry instruction", () => {
    const a = squat(25, 25, 25);
    const plan = planCorrection(a);
    expect("criterionId" in plan && plan.criterionId).toBe("squat.depth");
    if (!("criterionId" in plan)) return;
    expect(plan.cue).toMatch(/thighs/);
    expect(plan.retryInstruction).toMatch(/same spot and camera view/);
    expect(plan.source).toBe("scoring");
  });

  it("uses a coach-assigned target first (Vanta Trials)", () => {
    const plan = planCorrection(attempt(PUSH, [{ rep_min_joint_angle: 80, top_joint_angle_deg: 170, body_line_min_deg: 150 }]), { assignedCriterionId: "push_up.body_line", coachCue: "Squeeze your glutes." });
    expect("criterionId" in plan && plan.criterionId).toBe("push_up.body_line");
    expect("cue" in plan && plan.cue).toBe("Squeeze your glutes.");
    expect("source" in plan && plan.source).toBe("coach");
  });

  it("asks for a retry with one cue when there's no earlier attempt", () => {
    const a = squat(25);
    const r = runCorrectionLoop({ mode: "core", current: a, plan: planCorrection(a) });
    expect(r.recommendation.action).toBe("retry");
    expect(r.verdict).toBeNull();
  });

  it("asks for a recapture when the views differ", () => {
    const before = squat(25);
    const after = attempt(SQUAT, [{ thigh_angle_at_bottom_deg: -5 }], { view: "frontal" });
    const r = runCorrectionLoop({ mode: "core", current: after, previous: before, plan: planCorrection(before) });
    expect(r.recommendation.action).toBe("recapture");
  });

  it("recommends progression once the correction is achieved, in the mode's own terms", () => {
    const before = squat(25, 25);
    const after = squat(-5, -5);
    const plan = planCorrection(before);
    expect(runCorrectionLoop({ mode: "just-lift", current: after, previous: before, plan }).recommendation.headline).toMatch(/harder set/);
    expect(runCorrectionLoop({ mode: "vanta-trials", current: after, previous: before, plan }).recommendation.headline).toMatch(/target met/);
    const arena = runCorrectionLoop({ mode: "arena", current: after, previous: before, plan });
    expect(arena.limits.join(" ")).toMatch(/never change a ranked result/);
  });

  it("doesn't count objective progress while another technique check got worse", () => {
    const before = attempt(PUSH, [{ rep_min_joint_angle: 120, top_joint_angle_deg: 178, body_line_min_deg: 178 }]);
    const after = attempt(PUSH, [{ rep_min_joint_angle: 85, top_joint_angle_deg: 178, body_line_min_deg: 140 }]);
    const plan = planCorrection(before);
    expect("criterionId" in plan && plan.criterionId).toBe("push_up.elbow_depth");
    const jl = runCorrectionLoop({ mode: "just-lift", current: after, previous: before, plan });
    expect(jl.verdict!.outcome).toBe("achieved");
    expect(jl.regressions.map((r) => r.criterionId)).toContain("push_up.body_line");
    expect(jl.recommendation.action).toBe("retry");
    expect(jl.recommendation.notCounted).toMatch(/isn't counted/);
    const apoc = runCorrectionLoop({ mode: "apocalyptic", current: after, previous: before, plan });
    expect(apoc.recommendation.notCounted).toMatch(/Mission progress isn't counted/);
    const vt = runCorrectionLoop({ mode: "vanta-trials", current: after, previous: before, plan });
    expect(vt.recommendation.action).toBe("review");
  });

  it("tells an Apocalyptic player to rest when quality drops attempt after attempt", () => {
    const a = squat(25);
    const r = runCorrectionLoop({ mode: "apocalyptic", current: a, plan: planCorrection(a), sessionQuality: [90, 75, 60] });
    expect(r.recommendation.action).toBe("rest");
  });

  it("sends three flat retries in a row to review", () => {
    const before = squat(25);
    const after = squat(23);
    const plan = planCorrection(before);
    expect(runCorrectionLoop({ mode: "core", current: after, previous: before, plan }).recommendation.action).toBe("retry");
    expect(runCorrectionLoop({ mode: "core", current: after, previous: before, plan, earlierVerdicts: ["within_uncertainty", "within_uncertainty"] }).recommendation.action).toBe("review");
  });

  it("sets the rhythm practice tempo from the share of reps on the beat", () => {
    const at = (pct: number) => attempt(SQUAT, [{ thigh_angle_at_bottom_deg: -5 }, { thigh_angle_at_bottom_deg: -5 }], { attempt: { beats_on_time_pct: pct } });
    const slow = at(40);
    expect(runCorrectionLoop({ mode: "rhythm", current: slow, plan: planCorrection(slow), tempoBpm: 80 }).recommendation.tempoBpm).toBe(70);
    const good = at(100);
    const r = runCorrectionLoop({ mode: "rhythm", current: good, plan: planCorrection(good), tempoBpm: 80 });
    expect(r.recommendation.tempoBpm).toBe(85);
  });

  it("goes to review for low-confidence results and for coaches, and labels a coach's override", () => {
    const a = squat(25);
    const c = runCorrectionLoop({ mode: "coach", current: a, plan: planCorrection(a), coachOverride: { action: "progress", note: "Depth is fine for this athlete." } });
    expect(c.recommendation.action).toBe("review");
    expect(c.recommendation.coachDecision).toEqual({ action: "progress", note: "Depth is fine for this athlete." });
    const review: HistoryAttempt = { ...a, score: { ...a.score!, status: "review" } };
    expect(runCorrectionLoop({ mode: "core", current: review, plan: planCorrection(review) }).recommendation.action).toBe("review");
  });

  it("asks for a recapture when an essential check couldn't be measured", () => {
    const blank = attempt(SQUAT, [{ rep_duration_s: 2 }]);
    expect(blank.score!.status).toBe("withheld");
    expect(runCorrectionLoop({ mode: "core", current: blank, plan: planCorrection(blank) }).recommendation.action).toBe("recapture");
  });

  it("maps screens to progression rules", () => {
    expect(progressionModeFor({ hudMode: "perfect-rep" })).toBe("arena");
    expect(progressionModeFor({ hudMode: "beat-drop" })).toBe("rhythm");
    expect(progressionModeFor({ hudMode: "just-lift", rhythm: true })).toBe("rhythm");
    expect(progressionModeFor({ hudMode: "core", viewer: "coach" })).toBe("coach");
    expect(progressionModeFor({ hudMode: "apocalyptic" })).toBe("apocalyptic");
  });
});

describe("end to end from synthetic squat clips", () => {
  function clip(thighDeg: number) {
    const keys: Array<[number, number]> = [[0, 0], [500, 0]];
    let t = 500;
    for (const up of [900, 1000, 1100]) {
      keys.push([t + 1000, 1], [t + 1500, 1], [t + 1500 + up, 0]);
      t += 1500 + up + 700;
      keys.push([t, 0]);
    }
    const d = keyed(keys);
    const pose = (x: number): BodyPose => ({ ankle: { x: 400, y: 1000 }, shin: 30 * x, thigh: thighDeg * x, trunk: 35 * x });
    const rec = measureSession(buildSession(times(0, t, 30), (tt) => pose(d(tt)), { width: 1080, height: 1920, view: "sagittal" }), PROFILES_BY_ID.get(SQUAT)!, {}, NOW);
    return { repId: `clip-${thighDeg}`, capturedAt: null, record: rec, score: scoreMeasurement(rec) };
  }

  it("plans from the measured miss, with timestamps, then validates the deeper retry", () => {
    const high = clip(60);
    const deep = clip(100);
    const plan = planCorrection(high);
    if (!("criterionId" in plan)) throw new Error(plan.reason);
    expect(plan.moments.length).toBeGreaterThan(0);
    plan.moments.forEach((m) => expect(m.tMs).toBeGreaterThan(0));
    const r = runCorrectionLoop({ mode: "just-lift", current: deep, previous: high, plan });
    expect(r.verdict!.outcome).toBe("achieved");
    expect(r.recommendation.action).toBe("progress");
    // Nearly the same depth: no claim.
    expect(judgeCorrection(clip(90), clip(92), "squat.depth").outcome).toMatch(/within_uncertainty|held/);
  });
});

describe("benchmarks", () => {
  it("compares only measured values beyond their uncertainty, and never estimates", () => {
    const j = (v: number, pm: number, rateHz = 240) => {
      const rec = record("trial.vertical-power", { flight_time_s: { value: v, plusMinus: pm } }, [], { rateHz });
      return { repId: `j${v}`, capturedAt: null, record: rec, score: scoreMeasurement(rec) };
    };
    const ft = (rows: ReturnType<typeof compareBenchmarks>) => rows.find((r) => r.metricId === "flight_time_s")!;
    const better = ft(compareBenchmarks(j(0.5, 0.005), j(0.55, 0.005), BENCHMARK_BETTER));
    expect(better.outcome).toBe("better");
    expect(better.change).toBeCloseTo(0.05, 3);
    expect(ft(compareBenchmarks(j(0.5, 0.01), j(0.51, 0.01), BENCHMARK_BETTER)).outcome).toBe("within_uncertainty");
    // 30 Hz: flight time is only an estimate, so it isn't compared.
    expect(ft(compareBenchmarks(j(0.5, 0.03, 30), j(0.6, 0.03, 30), BENCHMARK_BETTER)).outcome).toBe("not_comparable");
  });
});

describe("movement history", () => {
  it("groups comparable attempts and finds recurring deviations, strengths and retry outcomes", () => {
    const xs: HistoryAttempt[] = [
      attempt(PUSH, [{ rep_min_joint_angle: 120, top_joint_angle_deg: 178, body_line_min_deg: 178 }], { at: "2026-12-01T10:00:00.000Z" }),
      attempt(PUSH, [{ rep_min_joint_angle: 118, top_joint_angle_deg: 179, body_line_min_deg: 177 }], { at: "2026-12-02T10:00:00.000Z" }),
      attempt(PUSH, [{ rep_min_joint_angle: 85, top_joint_angle_deg: 178, body_line_min_deg: 178 }], { at: "2026-12-03T10:00:00.000Z" }),
      attempt(PUSH, [{ rep_min_joint_angle: 80 }], { at: "2026-12-04T10:00:00.000Z", view: "frontal" }),
      { repId: "broken", capturedAt: "2026-12-05T10:00:00.000Z", record: null, score: null, movementLabel: "Push-up" },
    ];
    const h = buildMovementHistory({ attempts: xs, generatedAt: "2026-12-14T00:00:00.000Z", annotations: [{ repId: xs[0]!.repId, author: "coach", text: "Chest lower.", at: null }] });
    expect(h.computed).toBe(true);
    expect(h.excluded).toEqual([{ repId: "broken", reason: expect.any(String) }]);
    expect(h.groups).toHaveLength(2);
    const side = h.groups.find((g) => g.view === "sagittal")!;
    expect(side.assessments).toHaveLength(3);
    expect(side.recurringDeviations.map((r) => r.criterionId)).toContain("push_up.elbow_depth");
    // 178° against a 180° line is met only within the error band, so it isn't listed as a strength.
    expect(side.strengths.map((s) => s.criterionId)).not.toContain("push_up.body_line");
    expect(side.retryOutcomes.map((r) => r.outcome)).toEqual(["within_uncertainty", "achieved"]);
    expect(side.coachAnnotations).toHaveLength(1);
    expect(side.evidenceQuality.attempts).toBe(3);
    expect(h.note).toMatch(/isn't a medical diagnosis/);
  });

  it("lists a check met clearly on most attempts as a strength", () => {
    const h = buildMovementHistory({ attempts: [squat(-10, -12), squat(-15), squat(-9)], generatedAt: "2026-12-14T00:00:00.000Z" });
    expect(h.groups[0]!.strengths.map((s) => s.criterionId)).toContain("squat.depth");
    expect(h.groups[0]!.recurringDeviations).toEqual([]);
  });
});
