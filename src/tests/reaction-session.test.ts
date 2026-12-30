import { describe, expect, it } from "vitest";
import {
  createReactionSession,
  type ReactionSessionFrame,
} from "@/lib/capture/reaction-session";
import type { TrialDirection, TrialKind, TrialRules } from "@/lib/capture/reaction-trial";

/**
 * Shared session cases: the same file runs in Vanta and GameSpeed. Synthetic
 * frames only, read every 33 ms; they check the round flow, not accuracy.
 */

const RULES: TrialRules = { windowMs: 2000, floorMs: 180, minConfidence: 0.5, maxFrameGapMs: 250 };
const ROUNDS = [
  { cue: "left" as const, delayMs: 1500 },
  { cue: "right" as const, delayMs: 2000 },
  { cue: "up" as const, delayMs: 1700 },
];

type Overrides = Partial<ReactionSessionFrame>;

function driver(kind: TrialKind = "choice") {
  const session = createReactionSession({ kind, rounds: ROUNDS, rules: RULES, holdMs: 500 });
  let now = 0;
  const frame = (o: Overrides = {}) =>
    session.frame({
      nowMs: now,
      mediaTimeS: (now - 40) / 1000,
      detected: true,
      ready: true,
      neutral: true,
      trackingQuality: "good",
      event: null,
      ...o,
    });
  const step = (ms: number, o: Overrides = {}) => {
    let snap = session.snapshot();
    const end = now + ms;
    while (now < end) {
      now += 33;
      snap = frame(o);
    }
    return snap;
  };
  const untilPhase = (phase: string, o: Overrides = {}) => {
    let snap = session.snapshot();
    for (let i = 0; i < 400 && snap.phase !== phase; i += 1) {
      now += 33;
      snap = frame(o);
    }
    expect(snap.phase).toBe(phase);
    return snap;
  };
  const presentNow = () => {
    now += 16;
    return session.present({ atMs: now, mediaTimeS: (now - 40) / 1000 });
  };
  const move = (direction: TrialDirection, o: Overrides = {}) => {
    now += 33;
    return frame({ neutral: false, event: { direction, startedAtMs: now, confidence: 0.9 }, ...o });
  };
  return { session, frame, step, untilPhase, presentNow, move, now: () => now };
}

describe("body reaction session (shared)", () => {
  it("runs calibration, the middle check, the wait and the cue", () => {
    const d = driver();
    expect(d.session.start().phase).toBe("calibrating");
    d.step(100, { ready: false });
    expect(d.session.snapshot().phase).toBe("calibrating");
    d.untilPhase("wait");
    d.untilPhase("cue");
    expect(d.presentNow().phase).toBe("go");
    d.step(300);
    const snap = d.move("left");
    expect(snap.phase).toBe("result");
    expect(snap.lastOutcome).toMatchObject({ status: "valid", direction: "left" });
  });

  it("a move during the wait is a false start", () => {
    const d = driver();
    d.session.start();
    d.untilPhase("wait");
    d.step(500);
    expect(d.move("left").lastOutcome).toEqual({ status: "false_start", reason: "before_cue" });
  });

  it("a move after the wait but before the cue is drawn is a false start", () => {
    const d = driver();
    d.session.start();
    d.untilPhase("cue");
    expect(d.move("left").lastOutcome).toEqual({ status: "false_start", reason: "before_cue" });
  });

  it("a lean held into the cue without a new move is a false start", () => {
    const d = driver();
    d.session.start();
    d.untilPhase("wait");
    d.untilPhase("cue", { neutral: false });
    expect(d.presentNow().lastOutcome).toEqual({ status: "false_start", reason: "moving_at_cue" });
  });

  it("the round does not start until the athlete stands in the middle", () => {
    const d = driver();
    d.session.start();
    d.step(1000, { neutral: false });
    expect(d.session.snapshot().phase).toBe("center");
    d.untilPhase("wait");
  });

  it("the wrong way is counted and the next round follows", () => {
    const d = driver();
    d.session.start();
    d.untilPhase("cue");
    d.presentNow();
    d.step(300);
    expect(d.move("right").lastOutcome).toMatchObject({ status: "wrong_direction", direction: "right" });
    d.untilPhase("center");
    expect(d.session.snapshot().roundIndex).toBe(1);
  });

  it("in simple trials any direction answers", () => {
    const d = driver("simple");
    d.session.start();
    d.untilPhase("cue");
    d.presentNow();
    d.step(300);
    expect(d.move("up").lastOutcome).toMatchObject({ status: "valid", direction: "up" });
  });

  it("repeated moves after the first do not change the round", () => {
    const d = driver();
    d.session.start();
    d.untilPhase("cue");
    d.presentNow();
    d.step(300);
    const first = d.move("left").lastOutcome;
    d.move("right");
    d.move("up");
    expect(d.session.snapshot().outcomes).toEqual([first]);
  });

  it("losing the body during the wait restarts the wait with no outcome", () => {
    const d = driver();
    d.session.start();
    d.untilPhase("wait");
    d.step(200, { ready: false, trackingQuality: "lost" });
    expect(d.session.snapshot()).toMatchObject({ phase: "center", outcomes: [] });
  });

  it("losing the body after the cue makes the round tracking_lost", () => {
    const d = driver();
    d.session.start();
    d.untilPhase("cue");
    d.presentNow();
    d.step(100);
    const snap = d.step(66, { ready: false, trackingQuality: "lost" });
    expect(snap.lastOutcome).toEqual({ status: "tracking_lost" });
  });

  it("a low-confidence move after the cue is not counted as valid", () => {
    const d = driver();
    d.session.start();
    d.untilPhase("cue");
    d.presentNow();
    d.step(300);
    expect(d.move("left", { event: { direction: "left", startedAtMs: d.now() + 33, confidence: 0.2 } }).lastOutcome)
      .toEqual({ status: "low_confidence", direction: "left", matched: true });
  });

  it("no move in the window is a miss", () => {
    const d = driver();
    d.session.start();
    d.untilPhase("cue");
    d.presentNow();
    expect(d.step(2100).lastOutcome).toEqual({ status: "missed" });
  });

  it("frames that keep coming without tracker reads become a frame gap", () => {
    const d = driver();
    d.session.start();
    d.untilPhase("cue");
    d.presentNow();
    expect(d.step(400, { detected: false }).lastOutcome).toMatchObject({ status: "frame_gap" });
  });

  it("pausing before the cue records nothing and the round runs again", () => {
    const d = driver();
    d.session.start();
    d.untilPhase("wait");
    expect(d.session.pause()).toMatchObject({ phase: "paused", outcomes: [], pausedAfterCue: false });
    d.step(500);
    expect(d.session.snapshot().phase).toBe("paused");
    expect(d.session.resume().phase).toBe("calibrating");
    d.untilPhase("wait");
    expect(d.session.snapshot().roundIndex).toBe(0);
  });

  it("pausing (or the screen going dark) after the cue records the round as interrupted", () => {
    const d = driver();
    d.session.start();
    d.untilPhase("cue");
    d.presentNow();
    d.step(100);
    expect(d.session.pause()).toMatchObject({
      phase: "paused",
      outcomes: [{ status: "interrupted" }],
      pausedAfterCue: true,
    });
    d.session.resume();
    d.untilPhase("wait");
    expect(d.session.snapshot().roundIndex).toBe(1);
  });

  it("recalibrating restarts the round from the still reading", () => {
    const d = driver();
    d.session.start();
    d.untilPhase("wait");
    expect(d.session.recalibrate().phase).toBe("calibrating");
    d.untilPhase("wait");
    expect(d.session.snapshot().outcomes).toEqual([]);
  });

  it("finishes after the last round", () => {
    const d = driver();
    d.session.start();
    for (const round of ROUNDS) {
      d.untilPhase("cue");
      d.presentNow();
      d.step(300);
      d.move(round.cue);
    }
    const done = d.untilPhase("done");
    expect(done.outcomes.map((o) => o.status)).toEqual(["valid", "valid", "valid"]);
  });
});
