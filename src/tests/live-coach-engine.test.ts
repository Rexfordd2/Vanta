import { describe, expect, it } from "vitest";
import {
  createLiveCoachEngine,
  LIVE_COACH_TIMING,
  type LiveCoachAnalyze,
  type LiveCoachAssess,
  type LiveCoachSegment,
} from "@/lib/capture/live-coach-engine";
import {
  getLiveCoachAvailability,
  getLiveCoachRequiredLandmarks,
  listLiveCoachExercises,
} from "@/lib/capture/live-coach-exercises";
import { buildLiveCoachSummary } from "@/lib/capture/live-coach-summary";
import type { LivePoseLandmarks } from "@/lib/capture/capture-joint-map";
import { getJointMapCameraPolicy } from "@/modules/joint-map/observability";
import type { MovementScoringResult } from "@/types/analysis";
import type { DetectedFault } from "@/types/faults";
import type { MovementId } from "@/types/movements";

// Synthetic harness only: these tests check engine logic, never real-world accuracy.

const JUMP: MovementId = "basic-jump-takeoff";
const LANDING: MovementId = "landing-mechanics";

function pose(movementId: MovementId, drop: string[] = []): LivePoseLandmarks {
  const out: Record<string, { x: number; y: number; visibility: number }> = {};
  for (const name of [...getLiveCoachRequiredLandmarks(movementId), "nose"]) {
    if (drop.includes(name)) continue;
    out[name] = { x: 0.5, y: 0.5, visibility: 0.9 };
  }
  return out as LivePoseLandmarks;
}

function fault(movementId: MovementId, faultId: string, severity: DetectedFault["severity"]): DetectedFault {
  return { faultId, movementId, name: faultId, severity, metricId: "m", impactScore: 20, confidenceScore: 80 };
}

function result(faults: DetectedFault[], published = true): MovementScoringResult {
  return {
    publishedToAthlete: published,
    metricScores: published ? [{ metricId: "m" }] : [],
    detectedFaults: faults,
    confidenceRating: { score: published ? 80 : 40, level: published ? "high" : "low", reasons: ["synthetic"], requiresReview: !published },
  } as unknown as MovementScoringResult;
}

const goodAssess: LiveCoachAssess = () =>
  ({ decision: "score", confidenceCap: 100, reasons: [] }) as unknown as ReturnType<LiveCoachAssess>;

/** A segmentation fake that reports one complete rep every `repEveryMs` of window time. */
function repEvery(repEveryMs: number): LiveCoachSegment {
  return (input) => {
    const last = input.frames[input.frames.length - 1]!.timestampMs;
    const first = input.frames[0]!.timestampMs;
    const repEnd = Math.floor(last / repEveryMs) * repEveryMs;
    const complete = repEnd > first;
    return {
      movementId: input.movementId,
      events: complete
        ? [{ phaseId: "takeoff", label: "Takeoff", frameIndex: 0, timestampMs: repEnd, confidenceScore: 80, evidenceClass: "derived", proxy: true, method: "fake", evidence: [] }]
        : [{ phaseId: "countermovement", label: "Countermovement", frameIndex: 0, timestampMs: first, confidenceScore: 80, evidenceClass: "derived", proxy: true, method: "fake", evidence: [] }],
      confidenceScore: 80,
      complete,
      proxy: true,
      notes: [],
    };
  };
}

function harness(opts: {
  movementId?: MovementId;
  cameraAngle?: "side" | "front" | "front_45";
  experimentalAllowed?: boolean;
  analyze?: LiveCoachAnalyze;
  segment?: LiveCoachSegment;
  assess?: LiveCoachAssess;
}) {
  const movementId = opts.movementId ?? JUMP;
  const engine = createLiveCoachEngine({
    movementId,
    cameraAngle: opts.cameraAngle ?? (movementId === LANDING ? "front_45" : "side"),
    experimentalAllowed: opts.experimentalAllowed ?? true,
    analyze: opts.analyze ?? (() => result([])),
    segment: opts.segment ?? repEvery(1500),
    assess: opts.assess ?? goodAssess,
  });
  let t = 0;
  const statuses: string[] = [];
  const cues: { at: number; cueId: string; faultId: string }[] = [];
  function run(ms: number, frame: (at: number) => LivePoseLandmarks | null = () => pose(movementId)) {
    const end = t + ms;
    while (t < end) {
      t += 33;
      engine.push(frame(t), t);
      if (t % 250 < 33) {
        const s = engine.tick(t);
        statuses.push(s.status);
        if (s.status === "cue" && s.cue && cues[cues.length - 1]?.at !== s.cue.shownAtMs) {
          cues.push({ at: s.cue.shownAtMs, cueId: s.cue.cueId, faultId: s.cue.faultId });
        }
      }
    }
  }
  return { engine, run, statuses, cues, now: () => t };
}

describe("live coach exercise readiness", () => {
  it("validates nothing yet and offers only the two in-place candidates", () => {
    const list = listLiveCoachExercises();
    expect(list.filter((e) => e.validation === "validated")).toEqual([]);
    expect(list.filter((e) => e.validation === "experimental").map((e) => e.movementId).sort()).toEqual([
      "basic-jump-takeoff",
      "landing-mechanics",
    ]);
    for (const e of list.filter((x) => x.validation === "experimental")) {
      for (const angle of e.cueAngles) {
        const policy = getJointMapCameraPolicy(e.movementId, angle);
        expect(policy?.support).toBe("preferred");
        expect(policy?.scoringSupport).toBe("full");
      }
    }
  });

  it("keeps unvalidated feedback off without the experimental switch", () => {
    const a = getLiveCoachAvailability({ movementId: JUMP, cameraAngle: "side", experimentalAllowed: false });
    expect(a).toMatchObject({ available: false, reason: "experimental_off" });
  });

  it("marks sprint and first step clearly unavailable", () => {
    for (const movementId of ["sprint-mechanics", "first-step-acceleration"] as const) {
      const a = getLiveCoachAvailability({ movementId, cameraAngle: "side", experimentalAllowed: true });
      expect(a.available).toBe(false);
      if (!a.available) {
        expect(a.reason).toBe("exercise_unavailable");
        expect(a.message).toMatch(/isn't available/);
      }
    }
  });
});

describe("live coach engine", () => {
  it("stable movement: one cue only after the fault shows on two reps in a row", () => {
    const h = harness({ analyze: () => result([fault(JUMP, "knees_caving_on_load", "critical")]) });
    h.run(2000);
    expect(h.cues).toHaveLength(0);
    h.run(2500);
    expect(h.cues).toHaveLength(1);
    expect(h.cues[0]!.cueId).toBe("own_the_load");
    expect(h.engine.state().repsAnalyzed).toBeGreaterThanOrEqual(2);
  });

  it("waits for a full rep before judging", () => {
    let calls = 0;
    const h = harness({
      analyze: () => {
        calls += 1;
        return result([]);
      },
      segment: repEvery(10_000_000),
    });
    h.run(5000);
    expect(calls).toBe(0);
    expect(h.engine.state().status).toBe("waiting_for_rep");
  });

  it("intermittent landmark loss: clears the window, stays silent and never cues across the gap", () => {
    const h = harness({ analyze: () => result([fault(JUMP, "knees_caving_on_load", "critical")]) });
    h.run(9000, (at) => (Math.floor(at / 700) % 2 === 0 ? pose(JUMP) : null));
    expect(h.cues).toHaveLength(0);
    expect(h.statuses).toContain("warming_up");
  });

  it("missing required points: says tracking is unreliable and drops a showing cue", () => {
    const h = harness({ analyze: () => result([fault(JUMP, "knees_caving_on_load", "critical")]) });
    h.run(4500);
    expect(h.engine.state().status).toBe("cue");
    h.run(800, () => pose(JUMP, ["left_ankle", "right_ankle"]));
    const s = h.engine.state();
    expect(s.status).toBe("tracking_unreliable");
    expect(s.cue).toBeNull();
    expect(s.signal?.missingLandmarks).toEqual(expect.arrayContaining(["left_ankle", "right_ankle"]));
  });

  it("incorrect camera angle: front view for the jump is unavailable and silent", () => {
    let calls = 0;
    const h = harness({
      cameraAngle: "front",
      analyze: () => {
        calls += 1;
        return result([fault(JUMP, "knees_caving_on_load", "critical")]);
      },
    });
    h.run(6000);
    expect(calls).toBe(0);
    const s = h.engine.state();
    expect(s.status).toBe("unavailable");
    expect(s.availability).toMatchObject({ available: false, reason: "camera_angle" });
    expect(h.cues).toHaveLength(0);
  });

  it("low confidence: unpublished results are uncertain, unscored and never cued", () => {
    const h = harness({ analyze: () => result([fault(JUMP, "knees_caving_on_load", "critical")], false) });
    h.run(8000);
    expect(h.cues).toHaveLength(0);
    expect(h.engine.state().status).toBe("uncertain");
    expect(h.engine.events().some((e) => e.type === "rep_unscored")).toBe(true);
  });

  it("low capture confidence from the existing gate is uncertain before any analysis", () => {
    let calls = 0;
    const h = harness({
      assess: () => ({ decision: "review", confidenceCap: 54, reasons: ["Fallback view"] }) as unknown as ReturnType<LiveCoachAssess>,
      analyze: () => {
        calls += 1;
        return result([]);
      },
    });
    h.run(5000);
    expect(calls).toBe(0);
    expect(h.engine.state().status).toBe("uncertain");
  });

  it("repeated fault events: cooldown between showings, then suppressed after the cap", () => {
    const h = harness({ analyze: () => result([fault(JUMP, "knees_caving_on_load", "critical")]) });
    h.run(120_000);
    expect(h.cues).toHaveLength(LIVE_COACH_TIMING.maxShowsPerCue);
    const gap = h.cues[1]!.at - h.cues[0]!.at;
    expect(gap).toBeGreaterThanOrEqual(LIVE_COACH_TIMING.sameCueCooldownMs);
    expect(h.engine.events().filter((e) => e.type === "cue_suppressed")).toHaveLength(1);
  });

  it("conflicting cues: one cue at a time, the more severe fault first", () => {
    const h = harness({
      analyze: () =>
        result([fault(JUMP, "shallow_or_chaotic_load", "major"), fault(JUMP, "knees_caving_on_load", "critical")]),
    });
    h.run(12_000);
    expect(h.cues[0]!.faultId).toBe("knees_caving_on_load");
    for (let i = 1; i < h.cues.length; i += 1) {
      expect(h.cues[i]!.at - h.cues[i - 1]!.at).toBeGreaterThanOrEqual(LIVE_COACH_TIMING.minCueGapMs);
    }
    expect(h.engine.state().cue == null || h.engine.state().cue!.text.length > 0).toBe(true);
  });

  it("resolution: a cued fault that stops showing is reported as resolved", () => {
    let fixed = false;
    const h = harness({
      analyze: () => result(fixed ? [] : [fault(JUMP, "knees_caving_on_load", "critical")]),
    });
    h.run(4500);
    expect(h.cues).toHaveLength(1);
    fixed = true;
    h.run(4000);
    expect(h.statuses).toContain("resolved");
    expect(h.engine.events().some((e) => e.type === "cue_resolved")).toBe(true);
  });

  it("movement pattern change: a new fault must build its own evidence", () => {
    let faultId = "knees_caving_on_load";
    const h = harness({ analyze: () => result([fault(JUMP, faultId, "critical")]) });
    h.run(4500);
    expect(h.cues).toHaveLength(1);
    faultId = "poor_triple_extension";
    h.run(1000);
    expect(h.engine.state().pattern?.faultId).toBe("poor_triple_extension");
    expect(h.engine.state().pattern!.reps).toBeLessThan(LIVE_COACH_TIMING.repsBeforeCue);
    expect(h.cues).toHaveLength(1);
    h.run(8000);
    expect(h.cues[1]?.faultId).toBe("poor_triple_extension");
  });

  it("exercise change: cue memory starts over and an unsupported exercise is unavailable", () => {
    const h = harness({ analyze: () => result([fault(JUMP, "knees_caving_on_load", "critical")]) });
    h.run(4500);
    expect(h.engine.state().status).toBe("cue");
    const s = h.engine.changeExercise("sprint-mechanics", "side", h.now());
    expect(s.status).toBe("unavailable");
    expect(s.cue).toBeNull();
    expect(h.engine.events().some((e) => e.type === "exercise_changed")).toBe(true);
    const back = h.engine.changeExercise(LANDING, "front_45", h.now());
    expect(back.status).toBe("warming_up");
    expect(back.pattern).toBeNull();
  });

  it("camera interruption: pauses, clears the cue and needs fresh reps", () => {
    const h = harness({ analyze: () => result([fault(JUMP, "knees_caving_on_load", "critical")]) });
    h.run(4500);
    expect(h.engine.state().status).toBe("cue");
    const s = h.engine.interrupt("camera_stopped", h.now());
    expect(s.status).toBe("paused");
    expect(s.cue).toBeNull();
    h.run(1000);
    expect(h.engine.state().status).not.toBe("cue");
  });
});

describe("live coach summary", () => {
  it("lists cues, repeated observations, tracking and existing guidance without body points", () => {
    const h = harness({ analyze: () => result([fault(JUMP, "knees_caving_on_load", "critical")]) });
    h.run(6000);
    h.engine.interrupt("camera_stopped", h.now());
    h.run(500, () => null);
    h.run(3000);
    h.engine.interrupt("set_finished", h.now());
    const summary = buildLiveCoachSummary({
      state: h.engine.state(),
      events: h.engine.events(),
      statusTime: h.engine.statusTime(),
      faultRepCounts: h.engine.faultRepCounts(),
    });
    expect(summary.available).toBe(true);
    expect(summary.repsScored).toBeGreaterThanOrEqual(2);
    expect(summary.cues[0]).toMatchObject({ cueId: "own_the_load", shown: 1 });
    expect(summary.repeatedObservations[0]?.faultId).toBe("knees_caving_on_load");
    expect(summary.tracking.interruptions).toBe(1);
    expect(summary.guidance[0]?.explanation).toBeTruthy();
    const text = JSON.stringify(summary);
    expect(text).not.toMatch(/"x":|"y":|visibility|landmarks/);
  });

  it("an unavailable exercise summarises as unavailable", () => {
    const h = harness({ movementId: "sprint-mechanics", cameraAngle: "side" });
    h.run(2000);
    const summary = buildLiveCoachSummary({
      state: h.engine.state(),
      events: h.engine.events(),
      statusTime: h.engine.statusTime(),
      faultRepCounts: h.engine.faultRepCounts(),
    });
    expect(summary.available).toBe(false);
    expect(summary.unavailableMessage).toMatch(/isn't available/);
  });
});

describe("live coach engine with the real joint-map gates", () => {
  it("still frames never produce a rep or a cue", () => {
    const engine = createLiveCoachEngine({ movementId: JUMP, cameraAngle: "side", experimentalAllowed: true });
    let t = 0;
    for (let i = 0; i < 200; i += 1) {
      t += 33;
      engine.push(pose(JUMP), t);
      if (i % 8 === 0) engine.tick(t);
    }
    const s = engine.tick(t + 600);
    expect(s.status).not.toBe("cue");
    expect(engine.events().filter((e) => e.type === "cue_shown")).toHaveLength(0);
  });
});
