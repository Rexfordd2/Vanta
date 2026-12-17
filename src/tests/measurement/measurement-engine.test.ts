import { describe, expect, it } from "vitest";
import { inclinationFromVertical, toPixels, angleAt } from "@/lib/measurement/geometry";
import { kneeMedialAngle, thighAboveHorizontal } from "@/lib/measurement/posture";
import type { MotionFrame } from "@/lib/motion-capture/types";
import { differentiateRun, splitRuns, smoothRun } from "@/lib/measurement/series";
import { resolveCalibration } from "@/lib/measurement/calibration";
import { velocityLossPercent, cvPercent } from "@/lib/measurement/metric";
import { findExtremes } from "@/lib/measurement/cycles";
import { measureSession, PROFILES_BY_ID, type MeasurementRecord, type MetricValue } from "@/lib/measurement";
import { BL, buildSession, keyed, times, type BodyPose } from "./synthetic-body";

const NOW = () => new Date("2026-12-13T00:00:00.000Z");
const profile = (id: string) => {
  const p = PROFILES_BY_ID.get(id);
  if (!p) throw new Error(`missing profile ${id}`);
  return p;
};
const metric = (r: MeasurementRecord | { metrics: MetricValue[] }, id: string): MetricValue => {
  const list = "attemptMetrics" in r ? r.attemptMetrics : r.metrics;
  const m = list.find((x) => x.metricId === id);
  if (!m) throw new Error(`metric ${id} not in record`);
  return m;
};
const val = (r: MeasurementRecord | { metrics: MetricValue[] }, id: string) => {
  const m = metric(r, id);
  if (m.status !== "measured") throw new Error(`${id} abstained: ${m.abstainReason} ${m.abstainDetail}`);
  return m.value as number;
};

describe("geometry in display pixels", () => {
  it("reads a true 45° lean as 45° on a portrait frame, where normalized maths reads about 61°", () => {
    const size = { width: 1080, height: 1920 };
    const hipPx = { x: 400, y: 1200 };
    const shoulderPx = { x: 700, y: 900 }; // 300 right, 300 up: 45°
    const hipN = { x: hipPx.x / size.width, y: hipPx.y / size.height };
    const shN = { x: shoulderPx.x / size.width, y: shoulderPx.y / size.height };
    expect(inclinationFromVertical(toPixels(hipN, size), toPixels(shN, size))).toBeCloseTo(45, 6);
    const naive = inclinationFromVertical(hipN, shN)!;
    expect(naive).toBeGreaterThan(60);
    expect(naive).toBeLessThan(62);
  });

  it("returns null for zero-length segments instead of an angle", () => {
    expect(angleAt({ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 2 })).toBeNull();
    expect(inclinationFromVertical({ x: 3, y: 3 }, { x: 3, y: 3 })).toBeNull();
  });
});

describe("front-view knee drift and thigh angle", () => {
  const size = { width: 1000, height: 1000 };
  const frame = (lm: Record<string, [number, number]>): MotionFrame =>
    ({ frameIndex: 0, requestedTimestampMs: 0, timestampMs: 0, timestampSource: "presented_media_time", pass: "dense", poseCount: 1, otherPeopleCount: 0, framing: "full",
      landmarks: Object.fromEntries(Object.entries(lm).map(([k, [x, y]]) => [k, { x: x / 1000, y: y / 1000, visibility: 0.99 }])) }) as unknown as MotionFrame;
  const legs = (leftKneeX: number, rightKneeX: number) =>
    frame({ left_hip: [450, 400], right_hip: [550, 400], left_knee: [leftKneeX, 600], right_knee: [rightKneeX, 600], left_ankle: [450, 800], right_ankle: [550, 800] });

  it("is positive when a knee caves toward the midline and negative when it bows out", () => {
    expect(kneeMedialAngle(legs(480, 550), size, "left")!).toBeGreaterThan(15);
    expect(kneeMedialAngle(legs(420, 550), size, "left")!).toBeLessThan(-15);
    expect(kneeMedialAngle(legs(450, 520), size, "right")!).toBeGreaterThan(15);
    expect(Math.abs(kneeMedialAngle(legs(450, 550), size, "left")!)).toBeLessThan(1e-9);
  });

  it("measures the thigh from horizontal, positive with the hip above the knee", () => {
    const f = frame({ left_hip: [400, 500], left_knee: [600, 500] });
    expect(thighAboveHorizontal(f, size, "left")).toBeCloseTo(0, 6);
    const g = frame({ left_hip: [400, 400], left_knee: [500, 500] });
    expect(thighAboveHorizontal(g, size, "left")).toBeCloseTo(45, 6);
  });
});

describe("time series", () => {
  it("splits at gaps and never differentiates across them", () => {
    const s = [0, 33, 67, 100, 600, 633, 667].map((t) => ({ t, v: t / 10 }));
    const runs = splitRuns(s, 100);
    expect(runs.map((r) => r.length)).toEqual([4, 3]);
    for (const r of runs) for (const d of differentiateRun(r)) expect(d.v).toBeCloseTo(100, 6);
  });

  it("uses real, irregular timestamps for speed", () => {
    const ts = [0, 10, 45, 50, 90, 140, 141, 200];
    const d = differentiateRun(ts.map((t) => ({ t, v: 2 * t })));
    for (const x of d) expect(x.v).toBeCloseTo(2000, 6);
  });

  it("smooths inside a window measured in milliseconds", () => {
    const r = smoothRun([0, 10, 20, 30, 40].map((t, i) => ({ t, v: i % 2 ? 1 : 0 })), 10);
    expect(r[2]!.v).toBeCloseTo(2 / 3, 6);
    expect(r[0]!.v).toBeCloseTo(1 / 2, 6);
  });

  it("finds alternating tops and bottoms and ignores wobble under the threshold", () => {
    const run = [0, 0.02, 0, 0.3, 0.29, 0.31, 0.0, 0.01, 0.3, 0].map((v, i) => ({ t: i * 100, v }));
    const ex = findExtremes(run, 0.08);
    expect(ex.map((e) => e.type)).toEqual(["top", "bottom", "top", "bottom", "top"]);
  });
});

describe("velocity loss and consistency", () => {
  it("computes 100 × (first − last) / first", () => {
    const r = velocityLossPercent(1.0, 0.8);
    expect(r.ok && r.value).toBeCloseTo(20, 9);
  });
  it("rejects a near-zero, negative or missing first value", () => {
    expect(velocityLossPercent(0, 0.5)).toMatchObject({ ok: false, reason: "invalid_denominator" });
    expect(velocityLossPercent(0.01, 0.005)).toMatchObject({ ok: false, reason: "invalid_denominator" });
    expect(velocityLossPercent(-1, 0.5)).toMatchObject({ ok: false, reason: "invalid_denominator" });
    expect(velocityLossPercent(null, 0.5)).toMatchObject({ ok: false });
    expect(velocityLossPercent(Number.NaN, 0.5)).toMatchObject({ ok: false });
  });
  it("needs two values and a non-zero mean for a CV", () => {
    expect(cvPercent([1])).toBeNull();
    expect(cvPercent([0, 0])).toBeNull();
    expect(cvPercent([1, 1, 1])).toBe(0);
  });
});

describe("calibration", () => {
  const ctx = { size: { width: 1080, height: 1920 }, view: "sagittal" as const, bodyLengthPx: 800 };
  it("is uncalibrated by default", () => {
    expect(resolveCalibration(undefined, ctx)).toMatchObject({ status: "uncalibrated", metresPerPixel: null });
  });
  it("calibrates from a reference object in the movement plane", () => {
    const c = resolveCalibration({ method: "reference_object", lengthMetres: 1, a: { x: 0.1, y: 0.5 }, b: { x: 0.6, y: 0.5 }, inMovementPlane: true }, ctx);
    expect(c.status).toBe("calibrated");
    expect(c.metresPerPixel).toBeCloseTo(1 / 540, 9);
  });
  it("fails a reference that's too small or out of plane", () => {
    expect(resolveCalibration({ method: "reference_object", lengthMetres: 1, a: { x: 0.5, y: 0.5 }, b: { x: 0.51, y: 0.5 }, inMovementPlane: true }, ctx).status).toBe("failed");
    expect(resolveCalibration({ method: "reference_object", lengthMetres: 1, a: { x: 0.1, y: 0.5 }, b: { x: 0.6, y: 0.5 }, inMovementPlane: false }, ctx).status).toBe("failed");
  });
  it("fails distance markers that don't fit one scale", () => {
    const ok = resolveCalibration({ method: "distance_markers", inMovementPlane: true, markers: [{ x: 0.1, y: 0.8, metres: 0 }, { x: 0.3, y: 0.8, metres: 1 }, { x: 0.5, y: 0.8, metres: 2 }] }, ctx);
    expect(ok.status).toBe("calibrated");
    const bad = resolveCalibration({ method: "distance_markers", inMovementPlane: true, markers: [{ x: 0.1, y: 0.8, metres: 0 }, { x: 0.3, y: 0.8, metres: 1.5 }, { x: 0.5, y: 0.8, metres: 2 }] }, ctx);
    expect(bad.status).toBe("failed");
  });
  it("treats athlete height as approximate, side view only", () => {
    const side = resolveCalibration({ method: "athlete_height", statureMetres: 1.8 }, ctx);
    expect(side).toMatchObject({ status: "approximate", relativeUncertainty: 0.2 });
    expect(resolveCalibration({ method: "athlete_height", statureMetres: 1.8 }, { ...ctx, view: "frontal" }).status).toBe("failed");
    expect(resolveCalibration({ method: "athlete_height", statureMetres: 1.8 }, { ...ctx, bodyLengthPx: null }).status).toBe("failed");
  });
  it("fails camera calibration, which this build doesn't support", () => {
    expect(resolveCalibration({ method: "camera_calibration" }, ctx).status).toBe("failed");
  });
});

// ── Synthetic squats ─────────────────────────────────────────────────────────

/** Squat reps: top pause, lower, bottom pause, rise. Depth 0→1 maps to shin 30°, thigh 80°, trunk 30°. */
function squatDepth(ascents: number[], o = { start: 500, lower: 1000, pause: 500, topPause: 700 }) {
  const keys: Array<[number, number]> = [[0, 0]];
  let t = o.start;
  keys.push([t, 0]);
  for (const up of ascents) {
    keys.push([t + o.lower, 1], [t + o.lower + o.pause, 1], [t + o.lower + o.pause + up, 0]);
    t += o.lower + o.pause + up + o.topPause;
    keys.push([t, 0]);
  }
  return { depth: keyed(keys), end: t };
}
const squatPose = (d: number): BodyPose => ({ ankle: { x: 400, y: 1700 }, shin: 30 * d, thigh: 80 * d, trunk: 30 * d });

describe("repetitions on a known squat", () => {
  const { depth, end } = squatDepth([800, 1000, 1200]);
  const session = buildSession(times(0, end, 30), (t) => squatPose(depth(t)));
  const rec = measureSession(session, profile("just-lift.squat-tempo-control"), {}, NOW);

  it("counts the reps and times their phases from real timestamps", () => {
    expect(val(rec, "rep_count")).toBe(3);
    expect(rec.reps).toHaveLength(3);
    const r0 = rec.reps[0]!;
    // Bands sit at 10% of travel; hip height changes slowly near the top, so the band-to-band
    // lowering time is shorter than the 1.0 s keyframed descent.
    expect(val(r0, "eccentric_s")).toBeGreaterThan(0.6);
    expect(val(r0, "eccentric_s")).toBeLessThan(1.0);
    expect(val(r0, "bottom_pause_s")).toBeGreaterThanOrEqual(0.45);
    expect(val(r0, "bottom_pause_s")).toBeLessThan(0.8);
    expect(val(r0, "concentric_s")).toBeLessThan(val(rec.reps[2]!, "concentric_s"));
    expect(metric(r0, "eccentric_s").uncertainty?.plusMinus).toBeCloseTo(1 / 30, 2);
  });

  it("reads the joint angle at the bottom and the range of motion", () => {
    const r1 = rec.reps[1]!;
    expect(val(r1, "rep_min_joint_angle")).toBeGreaterThan(68);
    expect(val(r1, "rep_min_joint_angle")).toBeLessThan(74);
    expect(val(r1, "rep_rom_deg")).toBeGreaterThan(104);
  });

  it("reads the thigh against the floor at the bottom and the joint at the top", () => {
    // Thigh at 80° from vertical: hip 250·cos80° = 43 px above the knee over 246 px, about 10° from horizontal.
    const r1 = rec.reps[1]!;
    expect(val(r1, "thigh_angle_at_bottom_deg")).toBeGreaterThan(8);
    expect(val(r1, "thigh_angle_at_bottom_deg")).toBeLessThan(12);
    expect(val(r1, "top_joint_angle_deg")).toBeGreaterThan(175);
  });

  it("reports distance in body lengths when uncalibrated and speed loss across reps", () => {
    expect(rec.calibration.status).toBe("uncalibrated");
    expect(metric(rec.reps[0]!, "rep_displacement").unit).toBe("bl");
    expect(rec.bodyLengthPx).toBeCloseTo(BL, 0);
    const loss = val(rec, "velocity_loss_pct");
    expect(loss).toBeGreaterThan(25);
    expect(loss).toBeLessThan(42);
  });

  it("abstains on bar speed when requested: no validated bar tracker", () => {
    const withBar = measureSession(session, profile("just-lift.squat-tempo-control"), { barSpeedRequested: true }, NOW);
    expect(metric(withBar, "bar_mean_concentric_velocity")).toMatchObject({ status: "abstained", abstainReason: "no_validated_detector" });
    expect(rec.attemptMetrics.find((m) => m.metricId === "bar_mean_concentric_velocity")).toBeUndefined();
  });

  it("switches to metres only with a calibration", () => {
    const cal = measureSession(session, profile("just-lift.squat-tempo-control"), {
      calibration: { method: "reference_object", lengthMetres: 1, a: { x: 0.1, y: 0.95 }, b: { x: 0.6, y: 0.95 }, inMovementPlane: true },
    }, NOW);
    const d = metric(cal.reps[0]!, "rep_displacement");
    expect(d.unit).toBe("m");
    expect(d.value!).toBeCloseTo(val(rec.reps[0]!, "rep_displacement") * BL / 540, 3);
  });

  it("is deterministic", () => {
    expect(measureSession(session, profile("just-lift.squat-tempo-control"), {}, NOW)).toEqual(rec);
  });

  it("doesn't join reps across a tracking gap", () => {
    const gapped = buildSession(times(0, end, 30).filter((t) => t < 3900 || t > 4300), (t) => squatPose(depth(t)));
    const g = measureSession(gapped, profile("just-lift.squat-tempo-control"), {}, NOW);
    expect(val(g, "rep_count")).toBe(2);
  });

  it("copes with irregular frame times", () => {
    const j = buildSession(times(0, end, 30, 6), (t) => squatPose(depth(t)));
    const r = measureSession(j, profile("just-lift.squat-tempo-control"), {}, NOW);
    expect(val(r, "rep_count")).toBe(3);
    expect(val(r.reps[1]!, "rep_min_joint_angle")).toBeLessThan(75);
  });

  it("leaves half-in-shot frames out", () => {
    const p = buildSession(times(0, end, 30), (t) => squatPose(depth(t)), { partial: (t) => t < 300 });
    const r = measureSession(p, profile("just-lift.squat-tempo-control"), {}, NOW);
    expect(r.source.framesExcludedPartial).toBe(9);
    expect(r.source.framesUsed).toBe(r.source.framesAvailable - 9);
  });

  it("abstains on joint angles outside a side view", () => {
    const f = measureSession(buildSession(times(0, end, 30), (t) => squatPose(depth(t)), { view: "frontal" }), profile("just-lift.squat-tempo-control"), {}, NOW);
    expect(metric(f.reps[0]!, "rep_min_joint_angle")).toMatchObject({ status: "abstained", abstainReason: "view_not_supported" });
  });

  it("abstains when the knee can't be seen", () => {
    const hidden = buildSession(times(0, end, 30), (t) => squatPose(depth(t)), {
      mutate: (_t, lm) => {
        lm.left_knee!.visibility = 0.1;
        lm.right_knee!.visibility = 0.1;
      },
    });
    const r = measureSession(hidden, profile("just-lift.squat-tempo-control"), {}, NOW);
    expect(r.status).toBe("abstained");
    expect(r.abstentions[0]!.reason).toBe("landmarks_not_visible");
    expect(r.attemptMetrics.every((m) => m.status === "abstained")).toBe(true);
  });

  it("abstains below the profile's sample rate", () => {
    const slow = measureSession(buildSession(times(0, end, 8), (t) => squatPose(depth(t))), profile("just-lift.squat-tempo-control"), {}, NOW);
    expect(slow.abstentions[0]!.reason).toBe("sample_rate_too_low");
  });

  it("refuses a view the profile doesn't support", () => {
    const sprint = measureSession(buildSession(times(0, end, 30), (t) => squatPose(depth(t)), { view: "frontal" }), profile("core.sprint-mechanics"), {}, NOW);
    expect(sprint.abstentions[0]!.reason).toBe("view_not_supported");
  });

  it("only scores rhythm against beat times on the video's clock", () => {
    const lungeLike = measureSession(session, profile("just-lift.push-up-rhythm-test"), {}, NOW);
    expect(metric(lungeLike, "beat_offset_mean_abs_ms")).toMatchObject({ status: "abstained", abstainReason: "input_not_provided" });
    const bottoms = rec.events.filter((e) => e.kind === "rep_bottom").map((e) => e.timestampMs + 40);
    const withBeats = measureSession(buildSession(times(0, end, 30), (t) => squatPose(depth(t))), { ...profile("just-lift.push-up-rhythm-test"), cyclic: { point: "hip", hysteresisBl: 0.08 } }, { beats: { timestampsMs: bottoms, clock: "video", source: "test" } }, NOW);
    expect(val(withBeats, "beat_offset_mean_abs_ms")).toBeCloseTo(40, 0);
    expect(val(withBeats, "beats_on_time_pct")).toBe(100);
  });

  it("reports cycles, not reps, when the exercise isn't specified", () => {
    const c = measureSession(session, profile("apoc.shelter-builder"), {}, NOW);
    expect(val(c, "cycle_count")).toBe(3);
    expect(c.attemptMetrics.find((m) => m.metricId === "rep_count")).toBeUndefined();
    expect(c.reps[0]!.metrics.find((m) => m.metricId === "rep_min_joint_angle")).toBeUndefined();
  });
});

// ── First step ───────────────────────────────────────────────────────────────

describe("movement onset and first step", () => {
  const t0 = 600;
  const a = 4000; // px/s²
  const poseAt = (t: number): BodyPose => {
    const dt = Math.max(0, t - t0) / 1000;
    const shift = 0.5 * a * dt * dt;
    const liftStart = t0 + 50;
    const liftEnd = t0 + 300;
    const k = Math.min(1, Math.max(0, (t - liftStart) / (liftEnd - liftStart)));
    const stepPx = 320;
    return {
      ankle: { x: 300 + shift, y: 1700 },
      shin: 25,
      thigh: 10,
      trunk: 40,
      otherAnkle: { x: 300 + stepPx * k, y: 1700 },
      otherFootLift: t > liftStart && t < liftEnd ? 80 * Math.sin(Math.PI * k) : 0,
    };
  };
  // The planted foot is drawn with the hip; keep it planted instead.
  const session = buildSession(times(0, 1600, 60), poseAt, {
    width: 1920,
    height: 1920,
    mutate: (t, lm) => {
      for (const n of ["left_ankle", "left_heel", "left_foot_index"]) {
        const dt = Math.max(0, t - t0) / 1000;
        lm[n]!.x -= 0.5 * a * dt * dt;
      }
    },
  });
  const rec = measureSession(session, profile("trial.first-step-explosion"), {}, NOW);

  it("finds onset just after the true start, never before it", () => {
    const onset = rec.events.find((e) => e.kind === "movement_onset")!;
    expect(onset.timestampMs).toBeGreaterThanOrEqual(t0);
    expect(onset.timestampMs).toBeLessThan(t0 + 130);
    expect(onset.uncertaintyMs).toBeCloseTo(1000 / 120, 0);
  });

  it("reads trunk and shin angles at the start in pixels", () => {
    expect(val(rec, "trunk_inclination_at_onset_deg")).toBeCloseTo(40, 0);
    expect(val(rec, "shin_angle_at_onset_deg")).toBeGreaterThan(20);
  });

  it("times the first step from estimated contacts and flags it as an estimate", () => {
    const d = val(rec, "first_step_duration_s");
    expect(d).toBeGreaterThan(0.2);
    expect(d).toBeLessThan(0.3);
    expect(val(rec, "first_step_displacement")).toBeCloseTo(320 / rec.bodyLengthPx!, 1);
    expect(rec.events.filter((e) => e.kind.startsWith("foot_contact")).every((e) => e.estimate)).toBe(true);
  });

  it("calls nothing reaction time without a verified stimulus", () => {
    expect(metric(rec, "reaction_time_ms")).toMatchObject({ status: "abstained", abstainReason: "input_not_provided" });
    const withStim = measureSession(session, profile("trial.first-step-explosion"), { stimulus: { timestampMs: t0 - 200, verified: true, source: "test" } }, NOW);
    expect(val(withStim, "reaction_time_ms")).toBeGreaterThanOrEqual(200);
    expect(val(withStim, "reaction_time_ms")).toBeLessThan(340);
  });

  it("abstains when the athlete is already moving at the start", () => {
    const moving = buildSession(times(0, 1000, 60), (t) => ({ ankle: { x: 200 + t * 0.6, y: 1700 }, shin: 20, thigh: 10, trunk: 30 }), { width: 1920, height: 1920 });
    const r = measureSession(moving, profile("trial.first-step-explosion"), {}, NOW);
    expect(metric(r, "trunk_inclination_at_onset_deg")).toMatchObject({ status: "abstained", abstainReason: "no_still_start" });
  });

  describe("a start from blocks with a noisy track", () => {
    // Body length here is 800 px. On your marks until 900 ms, a slow rise to set until
    // 1500 ms, then set; two frames where the model jumps to someone else at 1900 ms; the
    // drive out starts at 2500 ms.
    const go = 2500;
    const wobble = (t: number, k: number) => 12 * Math.sin(t * 0.37 + k) * Math.cos(t * 0.11 + 2 * k);
    const block = (t: number): BodyPose => {
      const rise = Math.min(1, Math.max(0, (t - 900) / 600));
      const dt = Math.max(0, t - go) / 1000;
      return { ankle: { x: 900 - 0.5 * a * dt * dt + wobble(t, 1), y: 1700 - 200 * rise + wobble(t, 2) }, shin: 25, thigh: 10, trunk: 40 };
    };
    const glitch = (t: number, lm: Record<string, { x: number; y: number; visibility: number }>) => {
      if (t >= 1890 && t <= 1925) for (const n of ["left_hip", "right_hip"]) lm[n]!.x += 300;
    };
    const ts = times(0, 3600, 30);

    it("times the drive out, not the rise to set or a tracking glitch", () => {
      const r = measureSession(buildSession(ts, block, { width: 1920, height: 1920, mutate: glitch }), profile("core.first-step-acceleration"), {}, NOW);
      const onset = r.events.find((e) => e.kind === "movement_onset")!;
      expect(onset.timestampMs).toBeGreaterThanOrEqual(go - 40);
      expect(onset.timestampMs).toBeLessThan(go + 170);
      expect(onset.detail).toMatchObject({ direction: "image_left" });
    });

    it("leaves distances out when the camera looks at the run at an angle", () => {
      const r = measureSession(buildSession(ts, block, { width: 1920, height: 1920, view: "oblique" }), profile("core.first-step-acceleration"), {}, NOW);
      expect(r.events.some((e) => e.kind === "movement_onset")).toBe(true);
      expect(metric(r, "hip_displacement_500ms")).toMatchObject({ status: "abstained", abstainReason: "view_not_supported" });
    });

    it("won't time a start while the tracking switches between two runners", () => {
      const swap = (t: number, lm: Record<string, { x: number; y: number; visibility: number }>) => {
        if (Math.round(t / 33.333) % 3 === 0) for (const v of Object.values(lm)) v.x += 420;
      };
      const r = measureSession(buildSession(ts, block, { width: 1920, height: 1920, mutate: swap }), profile("core.first-step-acceleration"), {}, NOW);
      expect(r.events.some((e) => e.kind === "movement_onset")).toBe(false);
      expect(metric(r, "hip_displacement_500ms").abstainDetail).toMatch(/more than one person/i);
    });
  });

  it("won't time foot contacts below 25 Hz", () => {
    const slow = buildSession(times(0, 1600, 24), poseAt, { width: 1920, height: 1920 });
    const r = measureSession(slow, profile("core.first-step-acceleration"), {}, NOW);
    expect(metric(r, "first_step_duration_s")).toMatchObject({ status: "abstained", abstainReason: "sample_rate_too_low" });
  });
});

// ── Jump and landing ─────────────────────────────────────────────────────────

describe("sample-rate floor", () => {
  it("lets a 24 fps clip through a 24 Hz floor though its stored frame times read 23.99 Hz", () => {
    // Phone timestamps stored to the microsecond: 41.667 ms apart reads as 23.9998 Hz.
    const ts = Array.from({ length: 60 }, (_, i) => Math.round(i * 41.667 * 1000) / 1000);
    const still = buildSession(ts, () => ({ ankle: { x: 500, y: 1700 }, shin: 10, thigh: 20, trunk: 30 }));
    const rec = measureSession(still, profile("core.first-step-acceleration"), {}, NOW);
    expect(rec.abstentions.map((a) => a.reason)).not.toContain("sample_rate_too_low");
    const slower = buildSession(ts.map((t) => t * (24 / 23)), () => ({ ankle: { x: 500, y: 1700 }, shin: 10, thigh: 20, trunk: 30 }));
    expect(measureSession(slower, profile("core.first-step-acceleration"), {}, NOW).abstentions[0]?.reason).toBe("sample_rate_too_low");
  });
});

describe("jump takeoff, flight and landing", () => {
  const stand = 600, dip = 300, push = 200, flight = 400, absorb = 200, recover = 300;
  const tTake = stand + dip + push;
  const tLand = tTake + flight;
  const depth = keyed([[0, 0], [stand, 0], [stand + dip, 0.5], [tTake, 0], [tLand, 0], [tLand + absorb, 0.5], [tLand + absorb + recover, 0]]);
  const lift = (t: number) => (t > tTake && t < tLand ? 150 * 4 * ((t - tTake) / flight) * (1 - (t - tTake) / flight) : 0);
  const poseAt = (t: number): BodyPose => ({ ankle: { x: 500, y: 1700 }, shin: 30 * depth(t), thigh: 80 * depth(t), trunk: 30 * depth(t), footLift: lift(t) });
  const session = buildSession(times(0, tLand + 1500, 60), poseAt);

  it("measures flight time to within a frame and abstains on height", () => {
    const rec = measureSession(session, profile("trial.vertical-power"), {}, NOW);
    expect(val(rec, "jump_count")).toBe(1);
    const jump = rec.reps[0]!;
    const ft = val(jump, "flight_time_s");
    expect(Math.abs(ft - flight / 1000)).toBeLessThan(0.035);
    expect(metric(jump, "flight_time_s").uncertainty!.plusMinus).toBeCloseTo(1 / 60, 2);
    expect(metric(rec, "jump_height")).toMatchObject({ status: "abstained", abstainReason: "no_validated_method" });
    expect(metric(rec, "jump_power")).toMatchObject({ status: "abstained", abstainReason: "no_validated_method" });
    expect(val(jump, "knee_angle_at_takeoff_deg")).toBeGreaterThan(170);
    expect(val(jump, "propulsion_duration_s")).toBeGreaterThan(0.15);
    expect(val(jump, "countermovement_depth")).toBeGreaterThan(0.05);
  });

  it("measures landing knee bend and time to settle", () => {
    const rec = measureSession(session, profile("core.landing-mechanics"), { view: "sagittal" }, NOW);
    const knee = val(rec, "peak_knee_flexion_deg");
    expect(knee).toBeGreaterThan(120);
    expect(knee).toBeLessThan(130);
    expect(val(rec, "time_to_peak_knee_flexion_s")).toBeCloseTo(absorb / 1000, 1);
    const settle = val(rec, "stabilization_time_s");
    expect(settle).toBeGreaterThan(0.3);
    expect(settle).toBeLessThan(0.75);
    expect(metric(rec, "knee_fppa_max_deg").abstainReason).toBe("view_not_supported");
    // Straight legs at touchdown, so nearly all the bend comes after it.
    expect(val(rec, "knee_flexion_at_contact_deg")).toBeLessThan(5);
    expect(val(rec, "knee_flexion_displacement_deg")).toBeCloseTo(180 - knee - val(rec, "knee_flexion_at_contact_deg"), 5);
    expect(val(rec, "trunk_flexion_displacement_deg")).toBeGreaterThan(5);
    expect(metric(rec, "knee_medial_max_deg").abstainReason).toBe("view_not_supported");
  });

  it("does not count a short foot lift as a jump or a landing", () => {
    const hop = (t: number) => (t > 1000 && t < 1080 ? 120 : 0);
    const short = buildSession(times(0, 2500, 60), (t) => ({ ankle: { x: 500, y: 1700 }, shin: 0, thigh: 0, trunk: 0, footLift: hop(t) }));
    const landing = measureSession(short, profile("core.landing-mechanics"), { view: "sagittal" }, NOW);
    expect(landing.status).toBe("abstained");
    expect(landing.abstentions[0]!.reason).toBe("event_not_observed");
    const jumps = measureSession(short, profile("trial.vertical-power"), {}, NOW);
    expect(val(jumps, "jump_count")).toBe(0);
  });

  it("does not count a span with no takeoff seen as a landing", () => {
    const late = buildSession(times(0, 2500, 60), (t) => ({ ankle: { x: 500, y: 1700 }, shin: 0, thigh: 0, trunk: 0, footLift: t < 600 ? 120 : 0 }));
    const rec = measureSession(late, profile("core.landing-mechanics"), { view: "sagittal" }, NOW);
    expect(rec.status).toBe("abstained");
    expect(rec.abstentions[0]!.reason).toBe("event_not_observed");
  });

  it("does not count raised feet as a jump when the hip stays level", () => {
    // Feet up 60 px for 300 ms while the knees bend just enough to keep the hip still.
    const bend = (Math.acos(1 - 60 / 500) * 180) / Math.PI;
    const up = (t: number) => t > 1000 && t < 1300;
    const feetOnly = buildSession(times(0, 2500, 60), (t) => ({ ankle: { x: 500, y: 1700 }, shin: up(t) ? bend : 0, thigh: up(t) ? bend : 0, trunk: 0, footLift: up(t) ? 60 : 0 }));
    const landing = measureSession(feetOnly, profile("core.landing-mechanics"), { view: "sagittal" }, NOW);
    expect(landing.status).toBe("abstained");
    expect(val(measureSession(feetOnly, profile("trial.vertical-power"), {}, NOW), "jump_count")).toBe(0);
  });

  it("counts two jumps when the standing feet sit higher in the picture after a step towards a low camera", () => {
    // Between the jumps the athlete steps closer to a low, tilted camera, so the
    // standing feet sit 60 px (0.075 bl) higher in the picture for the second jump.
    const second = 3000;
    const step = (t: number) => (t < 2400 ? 0 : t > 2700 ? 60 : (60 * (t - 2400)) / 300);
    const pose2 = (t: number): BodyPose => {
      const p = poseAt(t < second ? t : t - second);
      return { ...p, ankle: { x: 500, y: 1700 - step(t) } };
    };
    const two = buildSession(times(0, second + tLand + 1500, 60), pose2);
    const rec = measureSession(two, profile("trial.vertical-power"), {}, NOW);
    expect(val(rec, "jump_count")).toBe(2);
    for (const jump of rec.reps) expect(Math.abs(val(jump, "flight_time_s") - flight / 1000)).toBeLessThan(0.035);
  });

  it("keeps a flight whole when frames are missing at the top of the jump", () => {
    const holed = buildSession(times(0, tLand + 1500, 60).filter((t) => t < tTake + 120 || t > tTake + 260), poseAt);
    const rec = measureSession(holed, profile("trial.vertical-power"), {}, NOW);
    expect(val(rec, "jump_count")).toBe(1);
    expect(Math.abs(val(rec.reps[0]!, "flight_time_s") - flight / 1000)).toBeLessThan(0.035);
  });

  it("abstains on landing when no airborne phase is seen", () => {
    const still = buildSession(times(0, 2000, 60), () => ({ ankle: { x: 500, y: 1700 }, shin: 0, thigh: 0, trunk: 0 }));
    const rec = measureSession(still, profile("core.landing-mechanics"), {}, NOW);
    expect(rec.status).toBe("abstained");
    expect(rec.abstentions[0]!.reason).toBe("event_not_observed");
  });
});

// ── Turns, stops and running ─────────────────────────────────────────────────

describe("direction changes and stopping", () => {
  const W = 1920;
  it("finds a reversal and times the turn", () => {
    // +2 bl/s, then a linear change to −2 bl/s over 0.4 s.
    const v = keyed([[0, 0], [300, 0], [301, 2], [1200, 2], [1600, -2], [2600, -2]]);
    let x = 300;
    let last = 0;
    const xs = new Map<number, number>();
    for (const t of times(0, 2600, 60)) {
      x += v(t) * BL * ((t - last) / 1000) * 0.5;
      last = t;
      xs.set(t, x);
    }
    const s = buildSession(times(0, 2600, 60), (t) => ({ ankle: { x: xs.get(t)!, y: 1700 }, shin: 0, thigh: 0, trunk: 0 }), { width: W, height: W, view: "frontal" });
    const rec = measureSession(s, profile("apoc.outrun-the-horde"), {}, NOW);
    expect(val(rec, "direction_change_count")).toBe(1);
    const turn = val(rec, "turn_time_first_s");
    expect(turn).toBeGreaterThan(0.12);
    expect(turn).toBeLessThan(0.32);
    const ra = measureSession(s, profile("trial.reactive-agility"), {}, NOW);
    expect(metric(ra, "reaction_time_ms").abstainReason).toBe("input_not_provided");
  });

  it("measures stopping time and distance after an approach", () => {
    const vBl = keyed([[0, 0], [400, 0], [401, 1.6], [1200, 1.6], [1700, 0], [3000, 0]]);
    let x = 200;
    let last = 0;
    const xs = new Map<number, number>();
    for (const t of times(0, 3000, 60)) {
      x += vBl(t) * BL * 0.5 * ((t - last) / 1000);
      last = t;
      xs.set(t, x);
    }
    const s = buildSession(times(0, 3000, 60), (t) => ({ ankle: { x: xs.get(t)!, y: 1700 }, shin: 0, thigh: 0, trunk: 0 }), { width: W, height: W });
    const rec = measureSession(s, profile("trial.deceleration-control"), {}, NOW);
    const dt = val(rec, "deceleration_time_s");
    expect(dt).toBeGreaterThan(0.35);
    expect(dt).toBeLessThan(0.65);
    const dist = val(rec, "stopping_distance");
    expect(dist).toBeGreaterThan(0.1);
    expect(dist).toBeLessThan(0.3);
    // A clean synthetic stop has no sway, so it settles at once.
    expect(val(rec, "stabilization_time_s")).toBeLessThan(0.1);
  });
});

describe("running steps from estimated foot contacts", () => {
  const W = 1920, H = 1080;
  const speed = 900; // px/s of body travel
  const stance = 120, swing = 240, period = stance + swing; // per foot
  const scale = 0.4; // body drawn smaller to fit
  const footX = (side: 0 | 1, t: number) => {
    const phase = t - side * (period / 2);
    const n = Math.floor(phase / period);
    const within = phase - n * period;
    const stanceX = (k: number) => 200 + speed * ((k * period + side * (period / 2)) / 1000);
    if (within < stance) return { x: stanceX(n), lift: 0 };
    const k = (within - stance) / swing;
    return { x: stanceX(n) + (stanceX(n + 1) - stanceX(n)) * k, lift: 60 * Math.sin(Math.PI * k) };
  };
  const ts = times(0, 1400, 60);
  const session = buildSession(ts, (t) => ({ ankle: { x: 200 + (speed * t) / 1000, y: 1000 }, shin: 0, thigh: 0, trunk: 10 }), {
    width: W,
    height: H,
    mutate: (t, lm) => {
      const hip = lm.left_hip!;
      for (const [i, side] of [[0, "left"], [1, "right"]] as const) {
        const f = footX(i, t);
        const ax = f.x;
        const ay = 1000 - f.lift;
        lm[`${side}_ankle`] = { x: ax, y: ay, visibility: 0.9 };
        lm[`${side}_heel`] = { x: ax - 12, y: ay + 8, visibility: 0.9 };
        lm[`${side}_foot_index`] = { x: ax + 24, y: ay + 8, visibility: 0.9 };
        lm[`${side}_knee`] = { x: (hip.x + ax) / 2 + 10, y: (hip.y + ay) / 2, visibility: 0.9 };
      }
      // Arms swing with the opposite leg.
      for (const [arm, leg] of [["left", "right"], ["right", "left"]] as const) {
        const sh = lm[`${arm}_shoulder`]!;
        lm[`${arm}_wrist`] = { x: sh.x + 0.5 * (lm[`${leg}_ankle`]!.x - hip.x), y: sh.y + 200 * scale, visibility: 0.9 };
      }
    },
  });
  const rec = measureSession(session, profile("core.sprint-mechanics"), {}, NOW);

  it("counts steps and measures cadence and contact time", () => {
    expect(val(rec, "step_count")).toBeGreaterThanOrEqual(6);
    expect(val(rec, "cadence_steps_per_s")).toBeGreaterThan(5.0);
    expect(val(rec, "cadence_steps_per_s")).toBeLessThan(6.1);
    expect(val(rec, "step_time_mean_s")).toBeCloseTo(0.18, 1);
    const ct = val(rec, "contact_time_mean_s");
    expect(ct).toBeGreaterThan(0.08);
    expect(ct).toBeLessThan(0.16);
    expect(val(rec, "arm_leg_coordination_r")).toBeGreaterThan(0.9);
    expect(val(rec, "hip_horizontal_velocity")).toBeCloseTo(speed / rec.bodyLengthPx!, 0);
  });
});
