import { describe, expect, it } from "vitest";
import { evaluateGameResult, gameResultDefinition } from "@/lib/game-results";
import { measureSession, PROFILES_BY_ID } from "@/lib/measurement";
import type { MeasurementRecord } from "@/lib/measurement/types";
import { scoreMeasurement } from "@/lib/scoring-v2";
import type { V2ScoreResult } from "@/lib/scoring-v2/types";
import { buildSession, keyed, times, type BodyPose } from "../measurement/synthetic-body";
import { record } from "../scoring-v2/fixtures";
import { landingAssessment } from "../reports/fixtures";

const NOW = () => new Date("2026-12-14T00:00:00.000Z");
const def = (k: string) => {
  const d = gameResultDefinition(k);
  if (!d) throw new Error(k);
  return d;
};

function squatSession() {
  const keys: Array<[number, number]> = [[0, 0], [500, 0]];
  let t = 500;
  for (let i = 0; i < 5; i++) {
    keys.push([t + 1000, 1], [t + 1500, 1], [t + 2500, 0]);
    t += 3200;
    keys.push([t, 0]);
  }
  const depth = keyed(keys);
  const pose = (d: number): BodyPose => ({ ankle: { x: 400, y: 1700 }, shin: 30 * d, thigh: 80 * d, trunk: 30 * d });
  return buildSession(times(0, t, 30), (x) => pose(depth(x)), { width: 1080, height: 1920 });
}
const SQUAT = PROFILES_BY_ID.get("just-lift.squat-tempo-control")!;
const bottoms = (r: MeasurementRecord) => r.events.filter((e) => e.kind === "rep_bottom").map((e) => e.timestampMs);

describe("game results from the measurement record", () => {
  const session = squatSession();
  const plain = measureSession(session, SQUAT, {}, NOW);
  const beatTimes = bottoms(plain).map((t) => t + 30);
  const onBeat = measureSession(session, SQUAT, { beats: { timestampsMs: beatTimes, clock: "video", source: "test" }, rhythm: true }, NOW);

  it("shows reps on the beat when the beat was heard on the recording", () => {
    expect(beatTimes.length).toBeGreaterThanOrEqual(3);
    const v = evaluateGameResult({ definition: def("arcade:just-lift-squat-tempo-control"), record: onBeat, score: scoreMeasurement(onBeat), beatsSource: "test beats" });
    expect(v.headline).toMatchObject({ label: "Reps on the beat", status: "measured", display: "100%", settle: "rhythm" });
    expect(v.capture.met).toBe(true);
    expect(v.settle.level).toBe("strongest");
    expect(v.settle.label).toMatch(/labeled clips/);
    expect(v.moments.length).toBe(beatTimes.length);
    expect(v.reference.beats).toBe("test beats");
    expect(v.reference.rulesVersion).toBe("vanta.game-results.v1.0");
  });

  it("drops reps that miss the beat", () => {
    const late = measureSession(session, SQUAT, { beats: { timestampsMs: bottoms(plain).map((t, i) => t + (i % 2 ? 400 : 20)), clock: "video", source: "test" }, rhythm: true }, NOW);
    const v = evaluateGameResult({ definition: def("arena:beat-drop:squat"), record: late, score: scoreMeasurement(late), beatsSource: "test beats" });
    expect(v.headline.value).toBeGreaterThan(0);
    expect(v.headline.value).toBeLessThan(100);
  });

  it("shows no rhythm result when no beat was heard, even if a value exists", () => {
    const v = evaluateGameResult({ definition: def("arena:beat-drop:squat"), record: onBeat, score: scoreMeasurement(onBeat), beatsSource: null });
    expect(v.headline).toMatchObject({ status: "unavailable", value: null, display: "–" });
    expect(v.metrics.find((m) => m.settle === "rhythm")?.status).toBe("unavailable");
    expect(v.capture.checks.find((c) => c.label === "Beat")?.ok).toBe(false);
    expect(v.capture.met).toBe(false);
    expect(v.settle.level).toBe("not_yet");
  });

  it("shows nothing as a number when there's no movement record", () => {
    const v = evaluateGameResult({ definition: def("arcade:trial-first-step-explosion"), record: null, score: null });
    expect(v.headline.status).toBe("unavailable");
    expect(v.headline.value).toBeNull();
    expect(v.metrics.every((m) => m.value == null)).toBe(true);
    expect(v.moments).toEqual([]);
    expect(v.settle.level).toBe("not_yet");
  });

  it("explains a measurement the clip couldn't support", () => {
    const r = record("trial.first-step-explosion", {}, [], { view: "sagittal", rateHz: 60 });
    const v = evaluateGameResult({ definition: def("arcade:trial-first-step-explosion"), record: r, score: null });
    expect(v.headline.status).toBe("unavailable");
    expect(v.headline.reason).toMatch(/doesn't show the moment/);
  });

  it("marks frame-timed results as estimates below the frame rate a fair contest needs", () => {
    const at = (hz: number) => {
      const r = record("trial.vertical-power", { jump_count: 1, flight_time_s: { value: 0.52, plusMinus: 1000 / hz / 2 / 1000 } }, [], { view: "sagittal", rateHz: hz });
      return evaluateGameResult({ definition: def("arcade:trial-vertical-power"), record: r, score: scoreMeasurement(r) });
    };
    const slow = at(120);
    expect(slow.headline).toMatchObject({ status: "measured", estimate: true, display: "0.52 s" });
    expect(slow.settle.level).toBe("not_yet");
    expect(slow.settle.reasons.join(" ")).toMatch(/120 fps.*240 fps/);
    const fast = at(240);
    expect(fast.headline.estimate).toBe(false);
    expect(fast.settle.level).toBe("strongest");
  });

  it("flags a clip below the game's minimum frame rate, a wrong camera angle and a cut-off body", () => {
    const r = record("apoc.carry-the-wounded", { step_count: 20, trunk_lateral_lean_median_deg: 3 }, [], { view: "sagittal", rateHz: 20 });
    r.source.framesUsed = 90;
    const v = evaluateGameResult({ definition: def("arcade:apoc-carry-the-wounded"), record: r, score: null });
    const check = (l: string) => v.capture.checks.find((c) => c.label === l)?.ok;
    expect(check("Frame rate")).toBe(false);
    expect(check("Camera angle")).toBe(false);
    expect(check("Whole body in view")).toBe(false);
    expect(v.settle.level).toBe("not_yet");
    r.source.view = "unknown";
    expect(evaluateGameResult({ definition: def("arcade:apoc-carry-the-wounded"), record: r, score: null }).capture.checks.find((c) => c.label === "Camera angle")?.ok).toBeNull();
  });

  it("puts technique games in bands, and holds back a score that waits for review", () => {
    const a = landingAssessment();
    const withOverall = (overall: number | null, status: V2ScoreResult["status"] = "scored"): V2ScoreResult => ({ ...a.score!, overall, status });
    const d = def("arena:perfect-rep:landing-mechanics");
    expect(evaluateGameResult({ definition: d, record: a.record, score: withOverall(88) }).tier?.label).toBe("Gold");
    expect(evaluateGameResult({ definition: d, record: a.record, score: withOverall(70) }).tier?.label).toBe("Silver");
    expect(evaluateGameResult({ definition: d, record: a.record, score: withOverall(56) }).tier?.label).toBe("Bronze");
    expect(evaluateGameResult({ definition: d, record: a.record, score: withOverall(40) }).tier?.label).toBe("No tier");
    const review = evaluateGameResult({ definition: d, record: a.record, score: withOverall(88, "review") });
    expect(review.headline.status).toBe("review");
    expect(review.tier).toBeNull();
    expect(review.settle.level).toBe("not_yet");
    const withheld = evaluateGameResult({ definition: d, record: a.record, score: { ...withOverall(null, "withheld"), withheldReason: "Knee not visible at contact." } });
    expect(withheld.headline).toMatchObject({ status: "withheld", value: null, reason: "Knee not visible at contact." });
    expect(withheld.tier).toBeNull();
  });

  it("points the deciding moments at the frames the result rests on", () => {
    const a = landingAssessment();
    const v = evaluateGameResult({ definition: def("arena:flight:landing"), record: a.record, score: a.score });
    expect(v.moments.map((m) => m.label)).toEqual(["Takeoff", "Landing", "Settled"]);
    const m = evaluateGameResult({ definition: def("arena:flight:landing"), record: a.record, score: a.score }).metrics.find((x) => x.label === "Knee bend on landing");
    expect(m?.evidenceMs).toEqual([1650, 1700, 1800]);
  });
});
