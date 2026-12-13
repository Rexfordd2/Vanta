import { describe, expect, it } from "vitest";
import { measureSession, MEASUREMENT_PROFILES, PROFILES_BY_ID } from "@/lib/measurement";
import { METRICS } from "@/lib/measurement/catalog";
import { buildValidArenaResult } from "@/lib/arena/result-validity";
import { ARENA_SCORING_VERSION } from "@/lib/arena/types";
import {
  EVIDENCE_BY_ID,
  GAME_RULES,
  SCORING_PROFILES,
  SCORING_PROFILES_BY_ID,
  SCORING_V2_VERSION,
  adaptV2ToTrainingGameScore,
  assessCorrection,
  buildArenaDraftV2,
  buildModeView,
  scoreMeasurement,
  v2CategoryRows,
  type V2ScoreResult,
} from "@/lib/scoring-v2";
import { buildSession, keyed, times, type BodyPose } from "../measurement/synthetic-body";
import { record } from "./fixtures";
import { TRAINING_GAME_CHALLENGES, getTrainingGameMode } from "@/lib/game/training-game-config";
import { mapTrainingGameScoreToResultViewModel } from "@/lib/scoring/training-game-result-mapper";
import { PROFILE_BY_CHALLENGE } from "@/lib/measurement/profiles";

const NOW = () => new Date("2026-12-13T00:00:00.000Z");
const crit = (r: V2ScoreResult, id: string) => {
  const c = r.criteria.find((x) => x.criterionId === id);
  if (!c) throw new Error(`no criterion ${id}`);
  return c;
};

// ── Registry integrity ──────────────────────────────────────────────────────

describe("V2 scoring registry", () => {
  it("has one versioned scoring profile for every measurement profile", () => {
    expect(SCORING_PROFILES.map((p) => p.id).sort()).toEqual(MEASUREMENT_PROFILES.map((p) => p.id).sort());
    for (const p of SCORING_PROFILES) expect(p.version).toBe("2.0.0");
  });

  it("only scores metrics the movement's measurement profile records", () => {
    const rhythm = ["beat_offset_mean_abs_ms", "beat_offset_sd_ms", "beats_on_time_pct"];
    for (const sp of SCORING_PROFILES) {
      const mp = PROFILES_BY_ID.get(sp.id)!;
      for (const c of sp.criteria) {
        const ok = (mp.metrics as string[]).includes(c.metricId) || (mp.family === "cyclic" && rhythm.includes(c.metricId));
        expect(ok, `${sp.id} ${c.id} uses ${c.metricId}`).toBe(true);
        expect(METRICS[c.metricId as keyof typeof METRICS].level, c.id).toBe(c.level);
      }
      for (const b of sp.benchmarks) expect((mp.metrics as string[]).includes(b.metricId), `${sp.id} benchmark ${b.metricId}`).toBe(true);
    }
  });

  it("records every criterion field the plan asks for, with real sources", () => {
    const ids = new Set<string>();
    for (const sp of SCORING_PROFILES) {
      for (const g of sp.essential) for (const id of g) expect(sp.criteria.some((c) => c.id === id), `${sp.id} essential ${id}`).toBe(true);
      for (const id of sp.evidence) expect(EVIDENCE_BY_ID.has(id), `${sp.id} cites ${id}`).toBe(true);
      for (const c of sp.criteria) {
        expect(c.movementObjective && c.phase && c.limitations && c.coaching.cue && c.coaching.correction && c.coaching.strength).toBeTruthy();
        expect(c.weight).toBeGreaterThan(0);
        expect(c.minConfidence).toBeGreaterThan(0);
        for (const e of c.evidence) expect(EVIDENCE_BY_ID.has(e), `${c.id} cites ${e}`).toBe(true);
        if (c.evidenceQuality !== "game_rule") expect(c.evidence.length, `${c.id} needs a source`).toBeGreaterThan(0);
        ids.add(c.id);
      }
    }
    expect(ids.size).toBe(SCORING_PROFILES.reduce((a, p) => a + p.criteria.length, 0));
  });

  it("grades technique only where there is published support", () => {
    for (const id of ["core.sprint-mechanics", "core.jump-takeoff", "just-lift.lunge-flow-challenge", "trial.deceleration-control", "trial.reactive-agility", "apoc.outrun-the-horde", "trial.vertical-power"]) {
      expect(SCORING_PROFILES_BY_ID.get(id)!.criteria.some((c) => c.objective === "technique"), id).toBe(false);
    }
  });

  it("keeps the frozen game rules", () => {
    expect(GAME_RULES).toEqual({ CONSISTENCY_BAND_PCT: 15, CONSISTENCY_MIN_REPS: 3, TEMPO_TOLERANCE_PCT: 20, BEAT_WINDOW_MS: 100 });
  });
});

// ── Every challenge and game: nothing measured means no grade, never a zero ──

describe("every challenge and game with nothing measured", () => {
  for (const mp of MEASUREMENT_PROFILES) {
    it(`${mp.id} gives no grade and no zero`, () => {
      const r = scoreMeasurement(record(mp.id, {}, [], { view: mp.preferredView === "unknown" ? "sagittal" : mp.preferredView }));
      expect(r.scoringVersion).toBe(SCORING_V2_VERSION);
      expect(r.scoringProfileId).toBe(mp.id);
      expect(r.overall).toBeNull();
      expect(["withheld", "measurements_only"]).toContain(r.status);
      for (const c of r.criteria) {
        expect(c.status).toBe("unavailable");
        expect(c.score).toBeNull();
      }
      for (const o of r.objectives) expect(o.score).toBeNull();
      expect(r.notInferred).toContain("Injury risk");
    });
  }
});

// ── Squat, end to end from a synthetic clip ─────────────────────────────────

function squatClip(thighDeg: number, opts: { width: number; height: number; view?: "sagittal" | "frontal" }) {
  const keys: Array<[number, number]> = [[0, 0], [500, 0]];
  let t = 500;
  for (const up of [900, 1000, 1100]) {
    keys.push([t + 1000, 1], [t + 1500, 1], [t + 1500 + up, 0]);
    t += 1500 + up + 700;
    keys.push([t, 0]);
  }
  const d = keyed(keys);
  const pose = (x: number): BodyPose => ({ ankle: { x: 400, y: 1000 }, shin: 30 * x, thigh: thighDeg * x, trunk: 35 * x });
  return buildSession(times(0, t, 30), (tt) => pose(d(tt)), { width: opts.width, height: opts.height, view: opts.view ?? "sagittal" });
}
const squat = PROFILES_BY_ID.get("just-lift.squat-tempo-control")!;

describe("squat scoring from a synthetic clip", () => {
  it("passes a below-parallel squat and fails a high one, beyond the tolerance", () => {
    const deep = scoreMeasurement(measureSession(squatClip(100, { width: 1080, height: 1920 }), squat, {}, NOW));
    expect(crit(deep, "squat.depth").status).toBe("met");
    expect(deep.status).toBe("scored");
    expect(deep.overall).toBe(100);
    const high = scoreMeasurement(measureSession(squatClip(60, { width: 1080, height: 1920 }), squat, {}, NOW));
    expect(crit(high, "squat.depth").status).toBe("not_met");
    expect(high.overall).toBe(0);
    expect(high.coaching.primaryCorrection?.criterionId).toBe("squat.depth");
    expect(high.coaching.nextAction).toMatch(/^Next set:/);
  });

  it("scores the same squat the same on a tall and a wide video", () => {
    const tall = scoreMeasurement(measureSession(squatClip(92, { width: 1080, height: 1920 }), squat, {}, NOW));
    const wide = scoreMeasurement(measureSession(squatClip(92, { width: 1920, height: 1080 }), squat, {}, NOW));
    const a = crit(tall, "squat.depth");
    const b = crit(wide, "squat.depth");
    expect(a.values.length).toBe(3);
    a.values.forEach((v, i) => expect(v).toBeCloseTo(b.values[i]!, 0));
    expect(a.values[0]!).toBeLessThan(0); // thigh 92° from vertical: hip just below the knee
    expect(tall.overall).toBe(wide.overall);
  });

  it("uses the athlete's own depth target instead of one ideal", () => {
    const clip = measureSession(squatClip(70, { width: 1080, height: 1920 }), squat, {}, NOW);
    expect(crit(scoreMeasurement(clip), "squat.depth").status).toBe("not_met");
    expect(crit(scoreMeasurement(clip, { squatDepthTargetDeg: 25 }), "squat.depth").status).toBe("met");
  });

  it("treats a missing tempo target as unavailable, not failed", () => {
    const rec = measureSession(squatClip(100, { width: 1080, height: 1920 }), squat, {}, NOW);
    const none = scoreMeasurement(rec);
    expect(crit(none, "squat.tempo_eccentric")).toMatchObject({ status: "unavailable", unavailableReason: "input_not_provided", score: null });
    expect(none.objectives.find((o) => o.id === "tempo")!.score).toBeNull();
    expect(none.overall).toBe(100);
    const withTarget = scoreMeasurement(rec, { targets: { eccentric_s: 0.8, bottom_pause_s: 0.5, concentric_s: 0.8 } });
    expect(withTarget.objectives.find((o) => o.id === "tempo")!.score).not.toBeNull();
    expect(withTarget.overall).toBe(100);
  });

  it("scores consistency against the athlete's own median rep and leaves velocity unmeasured", () => {
    const r = scoreMeasurement(measureSession(squatClip(100, { width: 1080, height: 1920 }), squat, {}, NOW));
    expect(crit(r, "squat.consistency").status).toBe("met");
    expect(r.objectives.find((o) => o.id === "velocity")).toMatchObject({ score: null });
    const view = buildModeView(r, "just-lift");
    expect(view).toMatchObject({ mode: "just-lift", technique: 100, consistency: 100, velocity: null });
  });

  it("withholds the grade and asks for a side view when filmed from the front", () => {
    const r = scoreMeasurement(measureSession(squatClip(100, { width: 1080, height: 1920, view: "frontal" }), squat, { view: "frontal" }, NOW));
    expect(r.status).toBe("withheld");
    expect(r.overall).toBeNull();
    expect(crit(r, "squat.depth").unavailableReason).toBe("view_not_supported");
    expect(r.coaching.recapture.join(" ")).toMatch(/side/);
    expect(r.coaching.nextAction).toMatch(/side/);
  });
});

// ── Landing ─────────────────────────────────────────────────────────────────

describe("landing scoring", () => {
  const stand = 600, dip = 300, push = 200, flight = 400, absorb = 200, recover = 300;
  const tTake = stand + dip + push;
  const tLand = tTake + flight;
  const depth = keyed([[0, 0], [stand, 0], [stand + dip, 0.5], [tTake, 0], [tLand, 0], [tLand + absorb, 0.5], [tLand + absorb + recover, 0]]);
  const lift = (t: number) => (t > tTake && t < tLand ? 150 * 4 * ((t - tTake) / flight) * (1 - (t - tTake) / flight) : 0);
  const session = buildSession(times(0, tLand + 1500, 60), (t) => ({ ankle: { x: 500, y: 1700 }, shin: 30 * depth(t), thigh: 80 * depth(t), trunk: 30 * depth(t), footLift: lift(t) }));

  it("grades a stiff-legged touchdown from the side and names it as the correction", () => {
    const r = scoreMeasurement(measureSession(session, PROFILES_BY_ID.get("core.landing-mechanics")!, { view: "sagittal" }, NOW));
    expect(crit(r, "landing.knee_flexion_at_contact").status).toBe("not_met");
    expect(crit(r, "landing.knee_flexion_displacement").status).toBe("met");
    expect(crit(r, "landing.trunk_flexion_displacement").status).toBe("met");
    expect(crit(r, "landing.knee_medial")).toMatchObject({ status: "unavailable", unavailableReason: "view_not_supported" });
    expect(r.status).not.toBe("withheld");
    expect(r.overall).toBe(75); // (0×1 + 100×2 + 100×1) / 4; the front-view check is excluded, not failed
    expect(r.coaching.primaryCorrection?.criterionId).toBe("landing.knee_flexion_at_contact");
    expect(r.coaching.strengths).toHaveLength(2);
    const core = buildModeView(r, "core");
    expect(core).toMatchObject({ mode: "core", score: 75 });
    expect((core as { primaryCue: string }).primaryCue).toMatch(/bending/);
  });

  it("grades a front-view landing on the knee drift alone", () => {
    const caved = scoreMeasurement(record("core.landing-mechanics", { knee_medial_max_deg: 18 }, [], { view: "frontal" }));
    expect(caved.status).not.toBe("withheld");
    expect(crit(caved, "landing.knee_medial").status).toBe("not_met");
    expect(caved.overall).toBe(0);
    const ok = scoreMeasurement(record("core.landing-mechanics", { knee_medial_max_deg: 6 }, [], { view: "frontal" }));
    expect(crit(ok, "landing.knee_medial")).toMatchObject({ status: "met", withinErrorBand: true });
    expect(ok.coaching.strengths).toHaveLength(0); // within measurement error, so not called a strength
  });

  it("doesn't use the touchdown knee check below 30 fps", () => {
    const r = scoreMeasurement(record("core.landing-mechanics", { knee_flexion_at_contact_deg: 2, knee_flexion_displacement_deg: 60 }, [], { rateHz: 24 }));
    expect(crit(r, "landing.knee_flexion_at_contact").unavailableReason).toBe("sample_rate_too_low");
    expect(r.overall).toBe(100);
  });

  it("withholds the grade when neither essential check can be measured", () => {
    const r = scoreMeasurement(record("core.landing-mechanics", { knee_flexion_at_contact_deg: 35, trunk_flexion_displacement_deg: 10 }));
    expect(r.status).toBe("withheld");
    expect(r.overall).toBeNull();
    expect(r.withheldReason).toMatch(/knees keep bending/i);
  });

  it("sends a low-confidence grade to coach review and keeps it out of Arena", () => {
    const r = scoreMeasurement(record("core.landing-mechanics", { knee_flexion_displacement_deg: { value: 60, confidence: 0.62 } }));
    expect(r.overall).toBe(100);
    expect(r.confidence.level).toBe("low");
    expect(r.status).toBe("review");
    const arena = buildArenaDraftV2({ gameSlug: "perfect-rep", option: "landing-mechanics", result: r });
    expect(arena.draft.score).toBeNull();
    expect(arena.draft.measurementClass).toBe("unavailable");
    expect(arena.display.note).toMatch(/coach review/);
  });

  it("treats a measurement below the confidence floor as unavailable", () => {
    const r = scoreMeasurement(record("core.landing-mechanics", { knee_flexion_displacement_deg: { value: 10, confidence: 0.3 }, knee_flexion_at_contact_deg: 35 }));
    expect(crit(r, "landing.knee_flexion_displacement").unavailableReason).toBe("low_confidence");
    expect(r.status).toBe("withheld");
    expect(r.coaching.recapture.join(" ")).toMatch(/whole body/);
  });
});

// ── Push-up, carry, first step ─────────────────────────────────────────────

describe("push-up, carry and first-step scoring", () => {
  it("scores push-up depth, lockout and body line per rep", () => {
    const reps = [
      { rep_min_joint_angle: 85, top_joint_angle_deg: 172, body_line_min_deg: 176, rep_duration_s: 2.0 },
      { rep_min_joint_angle: 95, top_joint_angle_deg: 170, body_line_min_deg: 158, rep_duration_s: 2.1 },
      { rep_min_joint_angle: 125, top_joint_angle_deg: 171, body_line_min_deg: 150, rep_duration_s: 1.9 },
    ];
    const r = scoreMeasurement(record("just-lift.push-up-rhythm-test", { beats_on_time_pct: 66.7 }, reps));
    expect(crit(r, "push_up.elbow_depth").score).toBeCloseTo(66.7, 1);
    expect(crit(r, "push_up.lockout").status).toBe("met");
    expect(crit(r, "push_up.body_line").score).toBeCloseTo(33.3, 1);
    expect(crit(r, "push_up.on_beat").score).toBeCloseTo(66.7, 1);
    expect(r.coaching.primaryCorrection?.criterionId).toBe("push_up.body_line");
    const view = buildModeView(r, "just-lift") as { rhythm: number | null; technique: number | null };
    expect(view.rhythm).toBeCloseTo(66.7, 1);
    expect(view.technique).toBe(r.overall);
  });

  it("flags a sideways lean on a carry only from a front view", () => {
    expect(crit(scoreMeasurement(record("apoc.carry-the-wounded", { trunk_lateral_lean_median_deg: 12 }, [], { view: "frontal" })), "carry.lateral_lean").status).toBe("not_met");
    expect(crit(scoreMeasurement(record("apoc.carry-the-wounded", { trunk_lateral_lean_median_deg: 5 }, [], { view: "frontal" })), "carry.lateral_lean").status).toBe("met");
    const side = scoreMeasurement(record("apoc.carry-the-wounded", { trunk_lateral_lean_median_deg: { abstain: "view_not_supported" } }));
    expect(side.status).toBe("withheld");
    expect(side.coaching.recapture.join(" ")).toMatch(/front/);
  });

  it("faults a backward start lean only beyond the tolerance", () => {
    const back = scoreMeasurement(record("trial.first-step-explosion", { trunk_inclination_at_onset_deg: -12, shin_angle_at_onset_deg: 20 }));
    expect(crit(back, "trial_first_step.trunk_lean").status).toBe("not_met");
    const upright = scoreMeasurement(record("trial.first-step-explosion", { trunk_inclination_at_onset_deg: -3, shin_angle_at_onset_deg: 20 }));
    expect(crit(upright, "trial_first_step.trunk_lean")).toMatchObject({ status: "met", withinErrorBand: true });
  });
});

// ── Measurements-only movements and benchmarks ─────────────────────────────

describe("movements reported without a technique grade", () => {
  it("reports sprint values as estimates below 120 fps and never grades them", () => {
    const r = scoreMeasurement(record("core.sprint-mechanics", { step_count: 8, contact_time_mean_s: 0.3, cadence_steps_per_s: 4.2 }));
    expect(r.status).toBe("measurements_only");
    expect(r.overall).toBeNull();
    const contact = r.benchmarks.find((b) => b.metricId === "contact_time_mean_s")!;
    expect(contact).toMatchObject({ value: 0.3, estimate: true });
    expect(contact.note).toMatch(/30 Hz/);
  });

  it("never ranks jump height from video and shows flight time as an estimate below 240 fps", () => {
    const r = scoreMeasurement(record("trial.vertical-power", { jump_count: 1, jump_height: { abstain: "no_validated_method" } }, [{ flight_time_s: 0.42 }], { rateHz: 60 }));
    expect(r.benchmarks.find((b) => b.metricId === "jump_height")!.value).toBeNull();
    expect(r.benchmarks.find((b) => b.metricId === "flight_time_s")).toMatchObject({ value: 0.42, estimate: true });
    const trials = buildModeView(r, "athletic-trials");
    expect(trials).toMatchObject({ mode: "athletic-trials", technique: null });
  });

  it("keeps game-rule objectives on movements without a grade", () => {
    const r = scoreMeasurement(record("trial.strength-endurance", { cycle_count: 4 }, [{ rep_duration_s: 2 }, { rep_duration_s: 2.1 }, { rep_duration_s: 1.95 }, { rep_duration_s: 3.0 }]));
    expect(r.status).toBe("measurements_only");
    expect(crit(r, "strength_endurance.consistency").score).toBe(75);
  });

  it("needs three reps before judging consistency", () => {
    const r = scoreMeasurement(record("apoc.shelter-builder", {}, [{ rep_duration_s: 2 }, { rep_duration_s: 2.1 }]));
    expect(crit(r, "shelter.consistency").unavailableReason).toBe("too_few_reps");
  });
});

// ── Beat Drop rhythm on a squat and a lunge ─────────────────────────────────

describe("Beat Drop rhythm", () => {
  const clip = squatClip(100, { width: 1080, height: 1920 });
  it("records rhythm on profiles whose own challenge doesn't list it, and abstains without beats", () => {
    const lunge = PROFILES_BY_ID.get("just-lift.lunge-flow-challenge")!;
    const noBeats = measureSession(clip, lunge, { rhythm: true }, NOW);
    expect(noBeats.attemptMetrics.find((m) => m.metricId === "beats_on_time_pct")).toMatchObject({ status: "abstained", abstainReason: "input_not_provided" });
    const withBeats = measureSession(clip, lunge, { beats: { timestampsMs: [1500, 4100, 6900], clock: "video", source: "test" } }, NOW);
    expect(withBeats.attemptMetrics.find((m) => m.metricId === "beats_on_time_pct")?.status).toBe("measured");
    const plain = measureSession(clip, lunge, {}, NOW);
    expect(plain.attemptMetrics.some((m) => m.metricId === "beats_on_time_pct")).toBe(false);
  });

  it("ranks Beat Drop on rhythm only", () => {
    const r = scoreMeasurement(record("just-lift.squat-tempo-control", { beats_on_time_pct: 80 }, [{ thigh_angle_at_bottom_deg: -5 }]));
    const out = buildArenaDraftV2({ gameSlug: "beat-drop", option: "squat", result: r });
    expect(out.draft).toMatchObject({ score: 80, measurementClass: "camera_estimated", scoringVersion: SCORING_V2_VERSION });
    expect(out.display.technique).toBeNull();
    const noBeats = buildArenaDraftV2({ gameSlug: "beat-drop", option: "squat", result: scoreMeasurement(record("just-lift.squat-tempo-control", {}, [{ thigh_angle_at_bottom_deg: -5 }])) });
    expect(noBeats.draft.score).toBeNull();
  });
});

// ── Arena ──────────────────────────────────────────────────────────────────

describe("Arena drafts", () => {
  const graded = scoreMeasurement(record("core.landing-mechanics", { knee_flexion_displacement_deg: 60, knee_flexion_at_contact_deg: 35, trunk_flexion_displacement_deg: 8 }));

  it("ranks Perfect Rep on the V2 technique score in its own comparable group", () => {
    const out = buildArenaDraftV2({ gameSlug: "perfect-rep", option: "landing-mechanics", result: graded, completedAt: "2026-12-13T00:00:00.000Z" });
    const v = buildValidArenaResult(out.draft);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.score).toBe(100);
    expect(v.scoringVersion).toBe(SCORING_V2_VERSION);
    expect(v.comparableKey).toContain("vanta.scoring.v2.0");
    expect(v.comparableKey).toContain("camera_estimated");
    expect(v.comparableKey).not.toContain(ARENA_SCORING_VERSION);
    const v1 = buildValidArenaResult({ gameSlug: "perfect-rep", score: 100, measurementClass: "camera_estimated", completedAt: "2026-12-13T00:00:00.000Z" });
    expect(v1.ok && v1.comparableKey).not.toBe(v.comparableKey);
  });

  it("ranks Flight and Launch only from connected hardware and shows technique separately", () => {
    const flight = buildArenaDraftV2({ gameSlug: "flight", option: "landing", result: graded });
    expect(flight.draft).toMatchObject({ score: null, measurementClass: "unavailable" });
    expect(flight.display.technique).toBe(100);
    const mat = buildArenaDraftV2({ gameSlug: "flight", option: "takeoff", result: graded, hardware: { value: 0.41, adapter: "jump_mat" } });
    expect(mat.draft).toMatchObject({ score: 0.41, measurementClass: "connected_hardware" });
    const launch = buildArenaDraftV2({ gameSlug: "launch", option: "first-step", result: graded });
    expect(launch.draft.score).toBeNull();
    expect(launch.display.rankedOn).toMatch(/timing gates/);
  });

  it("passes React through untouched", () => {
    const react = { gameSlug: "react", score: 245, measurementClass: "local_device" as const, scoringVersion: ARENA_SCORING_VERSION };
    expect(buildArenaDraftV2({ gameSlug: "react", react }).draft).toBe(react);
  });

  it("ranks Just Lift on the objective the player chose", () => {
    const r = scoreMeasurement(record("just-lift.squat-tempo-control", {}, [{ thigh_angle_at_bottom_deg: -5, rep_duration_s: 2 }, { thigh_angle_at_bottom_deg: 20, rep_duration_s: 2 }, { thigh_angle_at_bottom_deg: -2, rep_duration_s: 2.1 }]));
    expect(buildArenaDraftV2({ gameSlug: "just-lift", result: r, objective: "consistency" }).draft.score).toBe(100);
    const tech = buildArenaDraftV2({ gameSlug: "just-lift", result: r, objective: "technique" }).draft;
    expect(tech.score).toBeCloseTo(66.7, 1);
    expect(tech.comparableKeyParts).toMatchObject({ objective: "technique" });
  });
});

// ── Apocalyptic, Vanta Trials and the legacy adapters ───────────────────────

describe("modes and legacy adapters", () => {
  it("keeps Apocalyptic mission results as game mechanics", () => {
    const r = scoreMeasurement(record("apoc.escape-the-collapse", { trunk_inclination_at_onset_deg: 20, shin_angle_at_onset_deg: 15 }));
    const v = buildModeView(r, "apocalyptic-training", { mission: { completed: true, objectivesMet: 2, objectivesTotal: 3 } });
    expect(v).toMatchObject({ missionCompletion: { completed: true }, movementQuality: 100, difficultyObjectives: 67 });
    expect((v as { note: string }).note).toMatch(/game mechanics/);
  });

  it("calls a correction improved only beyond measurement error", () => {
    const at = (deg: number) => scoreMeasurement(record("core.landing-mechanics", { knee_medial_max_deg: deg }, [], { view: "frontal" }));
    expect(assessCorrection(at(15), at(8), "landing.knee_medial").outcome).toBe("improved");
    expect(assessCorrection(at(30), at(25), "landing.knee_medial").outcome).toBe("no_change_within_error");
    expect(assessCorrection(at(30), at(15), "landing.knee_medial").outcome).toBe("improved");
    expect(assessCorrection(at(5), at(14), "landing.knee_medial").outcome).toBe("regressed");
    const side = scoreMeasurement(record("core.landing-mechanics", { knee_flexion_displacement_deg: 60 }));
    expect(assessCorrection(at(15), side, "landing.knee_medial").outcome).toBe("not_measured");
  });

  it("adds V2 to the legacy score without inventing a grade", () => {
    const base = { captureId: "c1", userId: "u1", startedAt: "2026-12-13T00:00:00.000Z" };
    const withheld = adaptV2ToTrainingGameScore(base, scoreMeasurement(record("core.landing-mechanics")));
    expect(withheld).toMatchObject({ status: "failed", metrics: { totalScore: 0 }, confidence: { requiresReview: true } });
    expect(withheld.v2?.status).toBe("withheld");
    expect(withheld.feedback.summary).toMatch(/No grade/);
    const ok = adaptV2ToTrainingGameScore(base, scoreMeasurement(record("core.landing-mechanics", { knee_flexion_displacement_deg: 60, knee_flexion_at_contact_deg: 35 })));
    expect(ok).toMatchObject({ status: "complete", metrics: { totalScore: 100, formScore: 100 } });
    expect(ok.v2?.scoringVersion).toBe(SCORING_V2_VERSION);
  });

  it("shows speed, strength and reaction as not measured instead of deriving them", () => {
    const r = scoreMeasurement(record("trial.first-step-explosion", { trunk_inclination_at_onset_deg: 20, shin_angle_at_onset_deg: 15 }));
    const rows = v2CategoryRows(r, "athletic-trials");
    for (const id of ["speed", "strength", "reaction"]) expect(rows.find((x) => x.id === id)).toMatchObject({ value: null, note: "Not measured from video" });
    expect(rows.find((x) => x.id === "total")!.value).toBe(100);
  });
});

// ── Every training-game challenge through the result screen mapper ─────────


describe("every training-game challenge on the result screen", () => {
  for (const ch of TRAINING_GAME_CHALLENGES) {
    it(`${ch.id} maps a withheld V2 result without inventing values`, () => {
      const mp = PROFILE_BY_CHALLENGE.get(ch.id);
      expect(mp, `no measurement profile for ${ch.id}`).toBeTruthy();
      const mode = getTrainingGameMode(ch.modeId)!;
      const v2 = scoreMeasurement(record(mp!.id, {}, [], { view: mp!.preferredView }));
      const score = adaptV2ToTrainingGameScore({ captureId: "c", userId: "u", startedAt: "2026-12-13T00:00:00.000Z" }, v2);
      const view = mapTrainingGameScoreToResultViewModel({
        mode,
        challenge: ch,
        attempt: { attemptId: "a", userId: "u", gameModeId: mode.id, challengeId: ch.id, challengeSlug: ch.slug, status: "failed", startedAt: "2026-12-13T00:00:00.000Z" },
        score,
        personalBest: null,
      });
      for (const row of view.categoryBreakdown) {
        expect(row.value, `${ch.id} ${row.id}`).toBeNull();
        expect(row.note).toBeTruthy();
      }
    });
  }
});

describe("scoring registry documents", () => {
  it("match the code (run scripts/generate-scoring-registry.mjs after changes)", async () => {
    const { readFileSync } = await import("node:fs");
    const { renderScoringRegistryMarkdown, renderEvidenceIndexMarkdown } = await import("@/lib/scoring-v2/registry-doc");
    expect(readFileSync("docs/VANTA_V2_SCORING_REGISTRY.md", "utf8")).toBe(renderScoringRegistryMarkdown());
    expect(readFileSync("docs/VANTA_V2_EVIDENCE_INDEX.md", "utf8")).toBe(renderEvidenceIndexMarkdown());
  });
});
