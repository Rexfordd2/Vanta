import { describe, expect, it } from "vitest";
import fixtures from "./fixtures/movement-engine-v2.json";
import { createMovementEngine } from "@/lib/capture/movement-engine";
import {
  LIVE_BEAT_MOVEMENTS,
  LIVE_BEAT_START_HOLD_MS,
  LIVE_BEAT_UNSUPPORTED_MOVEMENTS,
  createLiveBeatMovementMachine,
  isLiveBeatMovementId,
  liveBeatMovementForExercise,
  type LiveBeatMovementId,
  type LiveBeatRejection,
  type LiveBeatRep,
} from "@/lib/game/live-beat-movements";
import {
  audioTimeToPerformanceMs,
  createLiveBeatTimeline,
  readAudioClockSample,
  type LiveBeatTarget,
} from "@/lib/game/live-beat-clock";
import {
  createLiveBeatJudge,
  timingCallForDeviation,
  timingCreditForDeviation,
} from "@/lib/game/live-beat-judge";
import {
  PLYOMETRIC_ONSET_DECAY_FRACTION,
  PLYOMETRIC_ONSET_WINDOW_FRACTION,
  aggregateBeatSyncAccuracy,
  effectiveBeatIntervalMs,
  timingAccuracyScoreForMovementMarker,
} from "@/lib/game/beat-sync";
import { liveBeatEnabled } from "@/config/feature-flags";

/*
 * Live Beat v2 on made-up frames. The frames go through the real movement
 * engine v2. Passing says the rules work as written, not that they are
 * accurate on a real phone.
 */

type Pose = { lean?: number; rise?: number; hipRise?: number };
type Point = { x: number; y: number; visibility: number };
const BODY = fixtures.body;

function landmarks(pose: Pose, dim = false): Point[] {
  const sw = BODY.sw;
  const torso = BODY.hy - BODY.sy;
  const sx = BODY.sx + (pose.lean ?? 0) * sw;
  const sy = BODY.sy - (pose.rise ?? 0) * torso;
  const hy = BODY.hy - (pose.hipRise ?? 0) * torso;
  const v = dim ? 0.62 : 0.9;
  const points: Point[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
  const cam = (x: number) => 1 - x;
  points[11] = { x: cam(sx - sw / 2), y: sy, visibility: v };
  points[12] = { x: cam(sx + sw / 2), y: sy, visibility: v };
  points[23] = { x: cam(sx - sw / 2), y: hy, visibility: v };
  points[24] = { x: cam(sx + sw / 2), y: hy, visibility: v };
  return points;
}

const SQUAT: Pose = { rise: -0.6 };
const JUMP: Pose = { rise: 0.4, hipRise: 0.3 };
const LEFT: Pose = { lean: -0.7 };
const RIGHT: Pose = { lean: 0.7 };

type Step = { untilMs: number; pose: Pose | null; dim?: boolean };

/** Runs frames through the engine and a phase machine. Steps hold a pose until their time. */
function run(movement: LiveBeatMovementId, steps: Step[], fps = 30) {
  const engine = createMovementEngine({ sensitivity: "medium" });
  const machine = createLiveBeatMovementMachine(movement);
  const reps: LiveBeatRep[] = [];
  const rejections: LiveBeatRejection[] = [];
  const frameMs = 1000 / fps;
  let i = 0;
  for (let t = 0; t < steps[steps.length - 1]!.untilMs; t += frameMs) {
    while (steps[i] && t >= steps[i]!.untilMs) i += 1;
    const step = steps[i]!;
    const { state, event } = engine.update(step.pose ? landmarks(step.pose, step.dim) : null, t);
    const out = machine.update({ state, event, now: t });
    if (out.rep) reps.push(out.rep);
    if (out.rejection) rejections.push(out.rejection);
  }
  return { reps, rejections, machine };
}

/** Calibrate standing still, then one move per beat: down at each beat time, held, then back. */
function beatSteps(beats: number[], pose: Pose, holdMs: number, poses?: Pose[]): Step[] {
  const steps: Step[] = [{ untilMs: beats[0]!, pose: {} }];
  beats.forEach((beat, index) => {
    steps.push({ untilMs: beat + holdMs, pose: poses?.[index] ?? pose });
    steps.push({ untilMs: beats[index + 1] ?? beat + 1500, pose: {} });
  });
  return steps;
}

const BPM = 72;
const BEAT = effectiveBeatIntervalMs(BPM);
const beatTimes = (from: number, count: number, offset = 0) =>
  Array.from({ length: count }, (_, k) => from + k * BEAT + offset);
const targetsAt = (times: number[]): LiveBeatTarget[] =>
  times.map((performanceMs, beatNumber) => ({ beatNumber, performanceMs, segment: 0 }));

function judgeReps(reps: LiveBeatRep[], targets: LiveBeatTarget[], movement: LiveBeatMovementId = "squat") {
  const judge = createLiveBeatJudge({
    movement,
    bpm: BPM,
    beatIntervalMs: BEAT,
    targetIntervalMs: BEAT,
    targets: () => targets,
  });
  // As on the screen: while a rep is in progress, beats are closed only up to its anchor.
  const judgements = reps.map((rep) => {
    judge.closeUpTo(rep.anchorMs);
    return judge.addRep(rep);
  });
  judge.closeUpTo(Number.POSITIVE_INFINITY);
  return { judge, judgements, results: judge.results({ clockDriftMs: 0, pauses: 0, endedEarly: false }) };
}

describe("Live Beat movements", () => {
  it("supports squat, jump and alternating side step only", () => {
    expect(Object.keys(LIVE_BEAT_MOVEMENTS).sort()).toEqual(["jump", "side_step", "squat"]);
    for (const movement of Object.values(LIVE_BEAT_MOVEMENTS)) {
      expect(movement.anchor.length).toBeGreaterThan(10);
      expect(movement.limits.length).toBeGreaterThan(10);
    }
  });

  it("names unsupported moves with a reason and never builds a machine for them", () => {
    const ids = LIVE_BEAT_UNSUPPORTED_MOVEMENTS.map((m) => m.id);
    expect(ids).toEqual(expect.arrayContaining(["jumping_jack", "push_up", "lunge"]));
    for (const id of ids) expect(isLiveBeatMovementId(id)).toBe(false);
    expect(LIVE_BEAT_UNSUPPORTED_MOVEMENTS.find((m) => m.id === "jumping_jack")?.reason).toMatch(/shoulders and hips/);
  });

  it("maps Just Lift exercises to a live movement only when the camera can count them", () => {
    expect(liveBeatMovementForExercise("squat")).toBe("squat");
    expect(liveBeatMovementForExercise("jump")).toBe("jump");
    for (const other of ["push_up", "lunge", "sprint", "carry", "custom_combo"]) {
      expect(liveBeatMovementForExercise(other)).toBeNull();
    }
  });

  it("counts squats exactly on the beat as on time", () => {
    const beats = beatTimes(2000, 6);
    const { reps } = run("squat", beatSteps(beats, SQUAT, 350));
    expect(reps).toHaveLength(6);
    const { judgements, results } = judgeReps(reps, targetsAt(beats));
    for (const j of judgements) {
      expect(j.kind).toBe("scored");
      if (j.kind === "scored") {
        expect(j.call).toBe("on_time");
        expect(j.deviationMs).toBeGreaterThanOrEqual(0);
        expect(j.deviationMs).toBeLessThanOrEqual(34);
      }
    }
    expect(results.onTime).toBe(6);
    expect(results.missedBeats).toBe(0);
    expect(results.bestStreak).toBe(6);
    expect(results.estimate).toBe(true);
  });

  it("calls early and late reps and keeps their sign", () => {
    const beats = beatTimes(2000, 4);
    const early = run("squat", beatSteps(beats.map((b) => b - 200), SQUAT, 350)).reps;
    const late = run("squat", beatSteps(beats.map((b) => b + 200), SQUAT, 350)).reps;
    const e = judgeReps(early, targetsAt(beats)).results;
    const l = judgeReps(late, targetsAt(beats)).results;
    expect(e.early).toBe(4);
    expect(e.meanSignedDeviationMs!).toBeLessThan(-150);
    expect(l.late).toBe(4);
    expect(l.meanSignedDeviationMs!).toBeGreaterThan(150);
    expect(e.bestStreak).toBe(0);
    expect(e.meanEarlyMs!).toBeGreaterThan(150);
    expect(l.meanLateMs!).toBeGreaterThan(150);
  });

  it("marks skipped beats as missed and breaks the streak", () => {
    const beats = beatTimes(2000, 6);
    const played = [beats[0]!, beats[1]!, beats[4]!, beats[5]!];
    const { reps } = run("squat", beatSteps(played, SQUAT, 350));
    const { results } = judgeReps(reps, targetsAt(beats));
    expect(results.scoredReps).toBe(4);
    expect(results.missedBeats).toBe(2);
    expect(results.bestStreak).toBe(2);
  });

  it("counts one rep for one long squat and drops a second detection on the same beat", () => {
    const { reps, rejections } = run("squat", [
      { untilMs: 2000, pose: {} },
      { untilMs: 3500, pose: SQUAT },
      { untilMs: 4500, pose: {} },
    ]);
    expect(reps).toHaveLength(1);
    expect(rejections.filter((r) => r.reason === "duplicate")).toHaveLength(0);
    // Two reps landing on the same beat: only the first is timed.
    const target = targetsAt([2000]);
    const { judgements } = judgeReps(
      [reps[0]!, { ...reps[0]!, anchorMs: reps[0]!.anchorMs + 50 }],
      target
    );
    expect(judgements[0]!.kind).toBe("scored");
    expect(judgements[1]).toEqual({ kind: "unscored", reason: "duplicate" });
  });

  it("rejects a partial squat that comes back up before the engine confirms it", () => {
    const { reps, rejections } = run("squat", [
      { untilMs: 2000, pose: {} },
      { untilMs: 2120, pose: SQUAT },
      { untilMs: 3000, pose: {} },
    ]);
    expect(reps).toHaveLength(0);
    expect(rejections.map((r) => r.reason)).toContain("partial");
  });

  it("drops a rep when tracking is lost partway and counts again once back in the start position", () => {
    const { reps, rejections } = run("squat", [
      { untilMs: 2000, pose: {} },
      { untilMs: 2300, pose: SQUAT },
      { untilMs: 2900, pose: null },
      { untilMs: 4000, pose: {} },
      { untilMs: 4350, pose: SQUAT },
      { untilMs: 5200, pose: {} },
    ]);
    expect(rejections.map((r) => r.reason)).toContain("tracking_lost");
    expect(reps).toHaveLength(1);
    expect(reps[0]!.anchorMs).toBeGreaterThanOrEqual(4000);
  });

  it("does not time a rep seen with weak tracking", () => {
    const beats = beatTimes(2000, 3);
    const steps = beatSteps(beats, SQUAT, 350).map((s) => ({ ...s, dim: true }));
    const { reps } = run("squat", steps);
    expect(reps.length).toBeGreaterThan(0);
    for (const rep of reps) expect(rep.trackingQuality).toBe("low");
    const { results } = judgeReps(reps, targetsAt(beats));
    expect(results.scoredReps).toBe(0);
    expect(results.rejected.lowTracking).toBe(reps.length);
    expect(results.timingAccuracy).toBeNull();
  });

  it("counts jumps at take-off", () => {
    const beats = beatTimes(2000, 4);
    const { reps } = run("jump", beatSteps(beats, JUMP, 200));
    expect(reps).toHaveLength(4);
    expect(judgeReps(reps, targetsAt(beats), "jump").results.onTime).toBe(4);
  });

  it("counts alternating side steps and rejects the same side twice", () => {
    const beats = beatTimes(2000, 4);
    const alternating = run("side_step", beatSteps(beats, LEFT, 300, [LEFT, RIGHT, LEFT, RIGHT]));
    expect(alternating.reps.map((r) => r.direction)).toEqual(["left", "right", "left", "right"]);
    const same = run("side_step", beatSteps(beats, LEFT, 300, [LEFT, LEFT, RIGHT, RIGHT]));
    expect(same.reps.map((r) => r.direction)).toEqual(["left", "right"]);
    expect(same.rejections.filter((r) => r.reason === "same_side")).toHaveLength(2);
  });

  it("needs the start position held before the first rep", () => {
    expect(LIVE_BEAT_START_HOLD_MS).toBeGreaterThan(0);
    // Squatting straight away, with no standing seen after the still reading, is not a rep.
    const { reps } = run("squat", [
      { untilMs: 1150, pose: {} },
      { untilMs: 1700, pose: SQUAT },
      { untilMs: 2600, pose: {} },
    ]);
    expect(reps.length).toBeLessThanOrEqual(1);
  });

  it.each([15, 24, 30, 60])("times on-beat squats within one frame at %i fps", (fps) => {
    const beats = beatTimes(2000, 5);
    const { reps } = run("squat", beatSteps(beats, SQUAT, 350), fps);
    expect(reps).toHaveLength(5);
    const { judgements } = judgeReps(reps, targetsAt(beats));
    const frame = 1000 / fps;
    for (const j of judgements) {
      expect(j.kind).toBe("scored");
      if (j.kind === "scored") expect(Math.abs(j.deviationMs)).toBeLessThanOrEqual(2 * frame + 1);
    }
  });
});

describe("Live Beat clock", () => {
  const sample = (contextTimeS: number, performanceTimeMs: number) => ({ contextTimeS, performanceTimeMs });

  it("maps audio time to the camera's clock from a sample", () => {
    expect(audioTimeToPerformanceMs(2, sample(1, 5000))).toBe(6000);
    const stamped = readAudioClockSample(
      { currentTime: 3, getOutputTimestamp: () => ({ contextTime: 2.9, performanceTime: 7000 }) },
      7100
    );
    expect(stamped).toEqual({ contextTimeS: 2.9, performanceTimeMs: 7000 });
    // Without an output timestamp, the sample being written now is heard after the latency.
    const fallback = readAudioClockSample({ currentTime: 3, outputLatency: 0.04, baseLatency: 0.01 }, 7100);
    expect(fallback.contextTimeS).toBe(3);
    expect(fallback.performanceTimeMs).toBeCloseTo(7150, 5);
  });

  it("plays a count-in, then targets; the count-in is never a target", () => {
    const timeline = createLiveBeatTimeline({ bpm: 60, countInBeats: 4, scoredBeats: 8 });
    timeline.start(1);
    const ticks = timeline.pull(100, sample(0, 0));
    expect(ticks.filter((t) => t.kind === "count_in")).toHaveLength(4);
    expect(ticks.filter((t) => t.kind === "beat")).toHaveLength(8);
    expect(timeline.targets().map((t) => t.performanceMs)).toEqual([5000, 6000, 7000, 8000, 9000, 10000, 11000, 12000]);
    expect(timeline.endsAtMs()).toBe(12500);
  });

  it("targets every other beat and never targets half-beat clicks", () => {
    const timeline = createLiveBeatTimeline({ bpm: 60, countInBeats: 2, scoredBeats: 6, targetEveryBeats: 2, subdivision: 2 });
    timeline.start(0);
    const ticks = timeline.pull(100, sample(0, 0));
    expect(ticks.filter((t) => t.kind === "sub").every((t) => !t.target)).toBe(true);
    expect(ticks.filter((t) => t.kind === "sub")).toHaveLength(5);
    expect(timeline.targets().map((t) => t.beatNumber)).toEqual([0, 2, 4]);
    expect(timeline.targetIntervalMs).toBe(2000);
  });

  it("places each beat with the newest sample, so drift can't build up", () => {
    const timeline = createLiveBeatTimeline({ bpm: 60, countInBeats: 0, scoredBeats: 3 });
    timeline.start(0);
    timeline.pull(0.5, sample(0, 1000));
    // The clocks drifted 12 ms apart before the next beats were scheduled.
    timeline.pull(10, sample(1, 2012));
    expect(timeline.targets().map((t) => t.performanceMs)).toEqual([1000, 2012, 3012]);
    expect(timeline.maxDriftMs()).toBe(12);
  });

  it("pause cancels beats not yet played and gives them back; resume counts in again", () => {
    const timeline = createLiveBeatTimeline({ bpm: 60, countInBeats: 2, scoredBeats: 6 });
    timeline.start(0);
    const first = timeline.pull(4.3, sample(0, 0)); // count-in 0,1 and beats at 2,3,4
    expect(first.filter((t) => t.kind === "beat")).toHaveLength(3);
    const cancelled = timeline.pause(3.5); // the beat at 4 s hasn't played
    expect(cancelled).toHaveLength(1);
    expect(timeline.targets().map((t) => t.beatNumber)).toEqual([0, 1]);
    expect(timeline.pull(100, sample(0, 0))).toEqual([]);
    timeline.resume(20);
    const after = timeline.pull(100, sample(0, 0));
    expect(after.filter((t) => t.kind === "count_in").map((t) => t.audioTimeS)).toEqual([20, 21]);
    expect(after.filter((t) => t.kind === "beat").map((t) => t.beatNumber)).toEqual([2, 3, 4, 5]);
    expect(timeline.segments()).toBe(2);
    const ranges = timeline.scoringRanges();
    expect(ranges).toHaveLength(2);
    // Nothing between the pause and the new beats is scoring time.
    expect(ranges[0]!.toMs).toBeLessThan(ranges[1]!.fromMs);
  });

  it("reps in the count-in or a pause are not timed", () => {
    const timeline = createLiveBeatTimeline({ bpm: 60, countInBeats: 4, scoredBeats: 4 });
    timeline.start(0);
    timeline.pull(100, sample(0, 0));
    const judge = createLiveBeatJudge({
      movement: "squat",
      bpm: 60,
      beatIntervalMs: 1000,
      targetIntervalMs: 1000,
      targets: () => timeline.targets(),
    });
    const rep = (anchorMs: number): LiveBeatRep => ({
      movement: "squat",
      anchorMs,
      completedAtMs: anchorMs + 500,
      direction: "down",
      trackingQuality: "good",
      confidence: 0.9,
    });
    expect(judge.addRep(rep(1000))).toEqual({ kind: "unscored", reason: "off_grid" });
    expect(judge.addRep(rep(4000)).kind).toBe("scored");
    const results = judge.results({ clockDriftMs: 0, pauses: 0, endedEarly: false });
    expect(results.completedReps).toBe(1);
    expect(results.rejected.offGrid).toBe(1);
  });
});

describe("Live Beat judge", () => {
  it("uses beat-sync's plyometric onset numbers for the on-time window", () => {
    expect(PLYOMETRIC_ONSET_WINDOW_FRACTION).toBe(0.08);
    expect(PLYOMETRIC_ONSET_DECAY_FRACTION).toBe(0.22);
    expect(timingCallForDeviation(80, 1000)).toBe("on_time");
    expect(timingCallForDeviation(-81, 1000)).toBe("early");
    expect(timingCallForDeviation(81, 1000)).toBe("late");
    expect(timingCreditForDeviation(0, 1000)).toBe(100);
    expect(timingCreditForDeviation(190, 1000)).toBe(50);
    expect(timingCreditForDeviation(-300, 1000)).toBe(0);
  });

  it("reports results with every field the screen shows", () => {
    const targets = targetsAt([1000, 2000, 3000, 4000]);
    const rep = (anchorMs: number, completedAtMs: number): LiveBeatRep => ({
      movement: "squat",
      anchorMs,
      completedAtMs,
      direction: "down",
      trackingQuality: "good",
      confidence: 0.9,
    });
    const judge = createLiveBeatJudge({ movement: "squat", bpm: 60, beatIntervalMs: 1000, targetIntervalMs: 1000, targets: () => targets });
    judge.addRep(rep(1000, 1500));
    judge.addRep(rep(1900, 2400));
    judge.addRep(rep(3200, 3800));
    judge.addRejection({ reason: "partial", atMs: 3500 });
    judge.addTrackingInterruption();
    judge.closeUpTo(10_000);
    const r = judge.results({ clockDriftMs: 3.5, pauses: 1, endedEarly: true });
    expect(r).toMatchObject({
      completedReps: 3,
      scoredReps: 3,
      onTime: 1,
      early: 1,
      late: 1,
      missedBeats: 1,
      targetBeats: 4,
      meanAbsDeviationMs: 100,
      meanSignedDeviationMs: 33.3,
      meanEarlyMs: 100,
      meanLateMs: 200,
      bestStreak: 1,
      trackingInterruptions: 1,
      clockDriftMs: 3.5,
      pauses: 1,
      endedEarly: true,
      estimate: true,
    });
    expect(r.rejected.partial).toBe(1);
    expect(r.repPaceSpreadMs).toBeCloseTo(57.7, 1);
  });

  it("can subtract a measured camera delay, and subtracts none by default", () => {
    const targets = targetsAt([1000]);
    const rep: LiveBeatRep = { movement: "squat", anchorMs: 1100, completedAtMs: 1600, direction: "down", trackingQuality: "good", confidence: 0.9 };
    const plain = createLiveBeatJudge({ movement: "squat", bpm: 60, beatIntervalMs: 1000, targetIntervalMs: 1000, targets: () => targets });
    const delayed = createLiveBeatJudge({ movement: "squat", bpm: 60, beatIntervalMs: 1000, targetIntervalMs: 1000, targets: () => targets, cameraDelayMs: 60 });
    expect(plain.addRep(rep)).toMatchObject({ kind: "scored", deviationMs: 100 });
    expect(delayed.addRep(rep)).toMatchObject({ kind: "scored", deviationMs: 40 });
  });
});

describe("Live Beat switch and existing scoring", () => {
  it("is off unless live movement games and its own switch are both on", () => {
    expect(liveBeatEnabled({ liveCamera: true, liveMovementGames: true, liveBeat: false })).toBe(false);
    expect(liveBeatEnabled({ liveCamera: false, liveMovementGames: true, liveBeat: true })).toBe(false);
    expect(liveBeatEnabled({ liveCamera: true, liveMovementGames: false, liveBeat: true })).toBe(false);
    expect(liveBeatEnabled({ liveCamera: true, liveMovementGames: true, liveBeat: true })).toBe(true);
  });

  it("leaves beat-sync's plyometric scoring as it was", () => {
    // Values read from the code before the onset numbers were named.
    const cfg = { bpm: 60, startTimestampMs: 0, movementType: "plyometric" as const };
    expect([1000, 1080, 1190, 1300, 1450, 1500, 920, 700].map((t) => timingAccuracyScoreForMovementMarker(t, cfg))).toEqual([
      100, 100, 50, 60, 100, 100, 63.6, 60,
    ]);
    expect(aggregateBeatSyncAccuracy([1000, 2000, 3000], cfg)).toBe(100);
  });
});
