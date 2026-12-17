/**
 * Family analyzers: turn a measurement context into events, reps and metrics.
 * Every value comes from the detectors and formulas named in the catalog.
 */

import type { MotionFrame } from "@/lib/motion-capture/types";
import { betterSide, hipCentre, point, shoulderCentre, type Side } from "./body";
import { METRICS, type MetricId } from "./catalog";
import { frameAt, halfInterval, meetsRate, repContext, scaleDistance, seriesOf, toBl, type MeasureContext } from "./context";
import { segmentReps } from "./cycles";
import {
  jumpSpans,
  detectContacts,
  detectDirectionChanges,
  detectOnset,
  detectSettled,
  detectStop,
  CONTACT,
  hipSeries,
  type Contact,
  type TimedPoint,
} from "./events";
import { abstained, cvPercent, measured, velocityLossPercent } from "./metric";
import type { MeasurementProfile } from "./profile-types";
import { BODY_LINE, HIP, jointAngle, KNEE, kneeFppa, kneeMedialAngle, shinAngle, thighAboveHorizontal, trunkInclination } from "./posture";
import { gapLimitAt, mean, median, splitRuns, stdev, type Run } from "./series";
import type { AbstainReason, MeasuredEvent, MetricValue, PhaseSpan, RepRecord } from "./types";

export interface MeasureInputs {
  view?: import("@/lib/motion-capture/types").CameraView;
  calibration?: import("./calibration").CalibrationInput;
  /** A stimulus time on the video's clock, from the app's own stimulus log. */
  stimulus?: { timestampMs: number; verified: true; source: string };
  /** Beat times on the video's clock. A nominal BPM is not enough. */
  beats?: { timestampsMs: number[]; clock: "video"; source: string };
  /** Measure rhythm on a cyclic profile that doesn't list it (Beat Drop). Without beats it abstains. */
  rhythm?: boolean;
  beatToleranceMs?: number;
  barSpeedRequested?: boolean;
}

export interface AnalyzerOutput {
  events: MeasuredEvent[];
  reps: RepRecord[];
  metrics: Map<string, MetricValue>;
  abstentions: Array<{ reason: AbstainReason; detail: string }>;
}

type Out = AnalyzerOutput;
const newOut = (): Out => ({ events: [], reps: [], metrics: new Map(), abstentions: [] });
const put = (out: Out | Map<string, MetricValue>, mv: MetricValue) => (out instanceof Map ? out : out.metrics).set(mv.metricId, mv);
const M = METRICS;

function visShare(f: MotionFrame | null, names: string[]): number {
  if (!f) return 0;
  const v = names.map((n) => f.landmarks[n]?.visibility ?? 0);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
}

function jointNames(f: MotionFrame, joint: readonly [string, string, string]): string[] {
  const s = betterSide(f, joint);
  return joint.map((j) => `${s}_${j}`);
}

function durationUnc(ctx: MeasureContext, a: number, b: number) {
  return { plusMinus: (halfInterval(ctx, a) + halfInterval(ctx, b)) / 1000, basis: "half the frame interval at each end" };
}

function timedUnc(a: TimedPoint, b: TimedPoint) {
  return { plusMinus: (a.plusMinus + b.plusMinus) / 1000, basis: "each event placed between two frames" };
}

function scaled(ctx: MeasureContext, spec: (typeof M)[MetricId], bl: number, kind: "distance" | "speed", conf: number, evidence: number[]) {
  const sv = scaleDistance(ctx, bl, kind);
  return measured(spec, sv.value, {
    confidence: conf,
    evidence,
    unit: sv.unit,
    ...(sv.calibrated
      ? {
          calibration: ctx.calibration.status,
          ...(ctx.calibration.relativeUncertainty ? { uncertainty: { plusMinus: Math.abs(sv.value) * ctx.calibration.relativeUncertainty, basis: "scale uncertainty" } } : {}),
        }
      : {}),
  });
}

function ev(ctx: MeasureContext, kind: MeasuredEvent["kind"], t: TimedPoint | number, estimate = false, detail?: MeasuredEvent["detail"]): MeasuredEvent {
  const tp = typeof t === "number" ? { t, plusMinus: halfInterval(ctx, t) } : t;
  return { kind, timestampMs: round1(tp.t), uncertaintyMs: round1(tp.plusMinus), estimate, ...(detail ? { detail } : {}) };
}
const round1 = (v: number) => Math.round(v * 10) / 10;

// ── Reaction (shared) ────────────────────────────────────────────────────────

function reaction(ctx: MeasureContext, inputs: MeasureInputs, onset: TimedPoint | null, out: Out) {
  if (!inputs.stimulus || inputs.stimulus.verified !== true) {
    put(out, abstained(M.reaction_time_ms, "input_not_provided", "No verified stimulus timestamp, so a movement response can't be called a reaction time."));
    return;
  }
  if (!onset) {
    put(out, abstained(M.reaction_time_ms, "event_not_observed", "No movement onset was found."));
    return;
  }
  const rt = onset.t - inputs.stimulus.timestampMs;
  if (rt < 0) {
    put(out, abstained(M.reaction_time_ms, "not_applicable", "Movement started before the stimulus (anticipation)."));
    return;
  }
  put(out, measured(M.reaction_time_ms, rt, { confidence: 1, evidence: [inputs.stimulus.timestampMs, onset.t], uncertainty: { plusMinus: onset.plusMinus, basis: "onset placed between two frames" } }));
}

// ── Rhythm (shared) ──────────────────────────────────────────────────────────

function rhythm(eventTimes: TimedPoint[], inputs: MeasureInputs, out: Out) {
  const ids = [M.beat_offset_mean_abs_ms, M.beat_offset_sd_ms, M.beats_on_time_pct];
  if (!inputs.beats || inputs.beats.clock !== "video" || inputs.beats.timestampsMs.length < 2) {
    for (const s of ids) put(out, abstained(s, "input_not_provided", "Beat timestamps on the video's clock are needed; a nominal BPM doesn't establish alignment."));
    return;
  }
  if (eventTimes.length < 1) {
    for (const s of ids) put(out, abstained(s, "event_not_observed", "No reps to compare with the beat."));
    return;
  }
  const beats = [...inputs.beats.timestampsMs].sort((a, b) => a - b);
  const offsets = eventTimes.map((e) => {
    let best = beats[0]!;
    for (const b of beats) if (Math.abs(b - e.t) < Math.abs(best - e.t)) best = b;
    return e.t - best;
  });
  const tol = inputs.beatToleranceMs ?? 100;
  const pm = Math.max(...eventTimes.map((e) => e.plusMinus));
  const evidence = eventTimes.map((e) => e.t);
  put(out, measured(M.beat_offset_mean_abs_ms, mean(offsets.map(Math.abs))!, { confidence: 1, evidence, uncertainty: { plusMinus: pm, basis: "rep bottom placed to the nearest frame" } }));
  const sd = stdev(offsets);
  put(out, sd == null ? abstained(M.beat_offset_sd_ms, "too_few_frames", "Needs at least two reps.") : measured(M.beat_offset_sd_ms, sd, { confidence: 1, evidence }));
  put(out, measured(M.beats_on_time_pct, (100 * offsets.filter((o) => Math.abs(o) <= tol).length) / offsets.length, { confidence: 1, evidence }));
}

// ── Cyclic ───────────────────────────────────────────────────────────────────

/** Samples either side of each one in the frontal-view median. */
export const FRONTAL_MEDIAN_HALF = 1;

function medianRun(run: Run, half: number): Run {
  return run.map((s, i) => ({ t: s.t, v: median(run.slice(Math.max(0, i - half), i + half + 1).map((x) => x.v))! }));
}

export function analyzeCyclic(whole: MeasureContext, p: MeasurementProfile, inputs: MeasureInputs): Out {
  const out = newOut();
  const cfg = p.cyclic!;
  // Reps follow one point and one joint, so frames where only other body points are outside
  // the picture still count. The body line needs the ankle, so it keeps to whole-body frames.
  const ctx = repContext(whole, [cfg.point, ...(cfg.joint ?? [])]);
  const pointFn = cfg.point === "hip" ? hipCentre : shoulderCentre;
  const { samples, runs } = seriesOf(ctx, (f) => {
    const q = pointFn(f, ctx.size);
    return q ? toBl(ctx, q.y) : null;
  });
  const conf = ctx.frames.length ? samples.length / ctx.frames.length : 0;
  const sagittal = ctx.view === "sagittal";
  const joint = cfg.joint;
  const jointAt =
    sagittal && joint
      ? (t: number) => {
          const f = frameAt(ctx, t);
          return f ? jointAngle(f, ctx.size, joint) : null;
        }
      : undefined;
  // Facing the camera the model loses the body for a frame here and there, worst at the
  // bottom of a push-up with the head in front of the chest, and the height jumps by a
  // third of the rep. A three-frame median removes a single bad frame without moving the
  // turns; without it one bad frame splits a rep in two.
  const useRuns = ctx.view === "frontal" ? runs.map((r) => medianRun(r, FRONTAL_MEDIAN_HALF)) : runs;
  // From the front a plank is foreshortened, so its body length isn't a usable ruler:
  // distances and speeds of the shoulders aren't reported. Ratios between reps are.
  const foreshortened = ctx.view === "frontal" && cfg.point === "shoulder";
  const segs = segmentReps(useRuns, { hysteresisBl: cfg.hysteresisBl, smoothHalfWindowMs: 60, jointAt });
  let prevAscentEnd: number | null = null;
  const vel: number[] = [];
  segs.forEach((r, i) => {
    const metrics = new Map<string, MetricValue>();
    const evd = [r.descentStartMs, r.bottom.t, r.ascentEndMs];
    put(metrics, scaled(ctx, M.rep_displacement, r.travelDown, "distance", conf, [r.topStart.t, r.bottom.t]));
    put(metrics, measured(M.eccentric_s, (r.bottomStartMs - r.descentStartMs) / 1000, { confidence: conf, evidence: [r.descentStartMs, r.bottomStartMs], uncertainty: durationUnc(ctx, r.descentStartMs, r.bottomStartMs) }));
    put(metrics, measured(M.bottom_pause_s, (r.bottomEndMs - r.bottomStartMs) / 1000, { confidence: conf, evidence: [r.bottomStartMs, r.bottomEndMs], uncertainty: durationUnc(ctx, r.bottomStartMs, r.bottomEndMs) }));
    const conc = (r.ascentEndMs - r.bottomEndMs) / 1000;
    put(metrics, measured(M.concentric_s, conc, { confidence: conf, evidence: [r.bottomEndMs, r.ascentEndMs], uncertainty: durationUnc(ctx, r.bottomEndMs, r.ascentEndMs) }));
    put(metrics, measured(M.rep_duration_s, (r.ascentEndMs - r.descentStartMs) / 1000, { confidence: conf, evidence: evd, uncertainty: durationUnc(ctx, r.descentStartMs, r.ascentEndMs) }));
    if (prevAscentEnd != null) {
      put(metrics, measured(M.top_pause_s, Math.max(0, r.descentStartMs - prevAscentEnd) / 1000, { confidence: conf, evidence: [prevAscentEnd, r.descentStartMs], uncertainty: durationUnc(ctx, prevAscentEnd, r.descentStartMs) }));
    } else put(metrics, abstained(M.top_pause_s, "not_applicable", "First rep has no previous top."));
    if (conc > 0) {
      const v = r.risingTravel / conc;
      if (r.endSeen) vel.push(v);
      put(metrics, scaled(ctx, M.mean_concentric_velocity, v, "speed", conf, [r.bottomEndMs, r.ascentEndMs]));
    } else put(metrics, abstained(M.mean_concentric_velocity, "too_few_frames", "Rising phase spans a single frame."));
    if (r.peakRisingSpeed != null && Number.isFinite(r.peakRisingSpeed)) {
      put(metrics, scaled(ctx, M.peak_concentric_velocity, r.peakRisingSpeed, "speed", conf, [r.bottomEndMs, r.ascentEndMs]));
    } else put(metrics, abstained(M.peak_concentric_velocity, "too_few_frames", "Rising phase too short to differentiate."));
    if (cfg.joint) {
      if (!sagittal) {
        put(metrics, abstained(M.rep_min_joint_angle, "view_not_supported", "Joint angles are only read in a side view."));
        put(metrics, abstained(M.rep_rom_deg, "view_not_supported", "Joint angles are only read in a side view."));
        put(metrics, abstained(M.top_joint_angle_deg, "view_not_supported", "Joint angles are only read in a side view."));
        if (cfg.joint[1] === "knee") put(metrics, abstained(M.thigh_angle_at_bottom_deg, "view_not_supported", "Thigh angle is only read in a side view."));
        if (cfg.point === "shoulder") put(metrics, abstained(M.body_line_min_deg, "view_not_supported", "Body line is only read in a side view."));
      } else {
        const top = frameAt(ctx, r.topStart.t);
        const topAngle = top ? jointAngle(top, ctx.size, cfg.joint) : null;
        const band = ctx.frames.filter((f) => f.timestampMs >= r.bottomStartMs && f.timestampMs <= r.bottomEndMs);
        let minA: { a: number; f: MotionFrame } | null = null;
        for (const f of band.length ? band : [frameAt(ctx, r.bottom.t)!].filter(Boolean)) {
          const a = jointAngle(f, ctx.size, cfg.joint);
          if (a != null && (!minA || a < minA.a)) minA = { a, f };
        }
        if (topAngle != null && top) put(metrics, measured(M.top_joint_angle_deg, topAngle, { confidence: visShare(top, jointNames(top, cfg.joint)), evidence: [top.timestampMs] }));
        else put(metrics, abstained(M.top_joint_angle_deg, "landmarks_not_visible", "Joint not visible at the top."));
        if (cfg.joint[1] === "knee") {
          const at = minA?.f;
          const thighs = at ? (["left", "right"] as Side[]).map((s) => thighAboveHorizontal(at, ctx.size, s)).filter((v): v is number => v != null) : [];
          // The thigh closest to horizontal: the front leg in a lunge, either leg in a squat.
          put(metrics, at && thighs.length ? measured(M.thigh_angle_at_bottom_deg, Math.min(...thighs), { confidence: visShare(at, ["left_hip", "right_hip", "left_knee", "right_knee"]), evidence: [at.timestampMs] }) : abstained(M.thigh_angle_at_bottom_deg, "landmarks_not_visible", "Hip and knee not visible at the bottom."));
        }
        if (cfg.point === "shoulder") {
          const repFrames = whole.frames.filter((f) => f.timestampMs >= r.descentStartMs && f.timestampMs <= r.ascentEndMs);
          let minLine: { a: number; f: MotionFrame } | null = null;
          for (const f of repFrames) {
            const a = jointAngle(f, ctx.size, BODY_LINE);
            if (a != null && (!minLine || a < minLine.a)) minLine = { a, f };
          }
          put(metrics, minLine ? measured(M.body_line_min_deg, minLine.a, { confidence: visShare(minLine.f, jointNames(minLine.f, BODY_LINE)), evidence: [minLine.f.timestampMs] }) : abstained(M.body_line_min_deg, "landmarks_not_visible", "Shoulder, hip and ankle not visible together."));
        }
        if (minA) {
          put(metrics, measured(M.rep_min_joint_angle, minA.a, { confidence: visShare(minA.f, jointNames(minA.f, cfg.joint)), evidence: [minA.f.timestampMs] }));
          if (topAngle != null && top) put(metrics, measured(M.rep_rom_deg, topAngle - minA.a, { confidence: Math.min(visShare(top, jointNames(top, cfg.joint)), visShare(minA.f, jointNames(minA.f, cfg.joint))), evidence: [top.timestampMs, minA.f.timestampMs] }));
          else put(metrics, abstained(M.rep_rom_deg, "landmarks_not_visible", "Joint not visible at the top."));
        } else {
          put(metrics, abstained(M.rep_min_joint_angle, "landmarks_not_visible", "Joint not visible at the bottom."));
          put(metrics, abstained(M.rep_rom_deg, "landmarks_not_visible", "Joint not visible at the bottom."));
        }
      }
    }
    // Frames missing before the first top or after the last one: the lowering or rising
    // wasn't seen from the top, so what depends on that top isn't reported for this rep.
    const unseen = (ids: MetricId[], detail: string) => {
      for (const id of ids) if (metrics.has(id)) put(metrics, abstained(M[id], "event_not_observed", detail));
    };
    if (foreshortened) {
      for (const id of ["rep_displacement", "mean_concentric_velocity", "peak_concentric_velocity"] as MetricId[]) {
        if (metrics.has(id)) put(metrics, abstained(M[id], "view_not_supported", "Distances and speeds are only read in a side view: from the front the body is foreshortened."));
      }
    }
    if (!r.startSeen) unseen(["rep_displacement", "eccentric_s", "rep_duration_s", "top_pause_s", "top_joint_angle_deg", "rep_rom_deg"], "Frames before this rep are missing, so its start at the top wasn't seen.");
    if (!r.endSeen) unseen(["concentric_s", "rep_duration_s", "mean_concentric_velocity", "peak_concentric_velocity"], "Frames after this rep are missing, so its finish at the top wasn't seen.");
    const phases: PhaseSpan[] = [
      { phaseId: "eccentric", startMs: r.descentStartMs, endMs: r.bottomStartMs },
      { phaseId: "bottom_pause", startMs: r.bottomStartMs, endMs: r.bottomEndMs },
      { phaseId: "concentric", startMs: r.bottomEndMs, endMs: r.ascentEndMs },
    ];
    out.reps.push({ index: i, startMs: r.descentStartMs, endMs: r.ascentEndMs, phases, metrics: [...metrics.values()] });
    out.events.push(ev(ctx, "rep_bottom", r.bottom.t), ev(ctx, "rep_top", r.topEnd.t));
    prevAscentEnd = r.ascentEndMs;
  });

  const evidence = segs.flatMap((r) => [r.descentStartMs, r.ascentEndMs]);
  const countSpec = p.exerciseUnspecified ? M.cycle_count : M.rep_count;
  put(out, measured(countSpec, segs.length, { confidence: conf, evidence }));
  const per = (id: string) => out.reps.map((r) => r.metrics.find((m) => m.metricId === id)).filter((m): m is MetricValue => m?.status === "measured").map((m) => m.value as number);
  const avg = (spec: (typeof M)[MetricId], id: string) => {
    const v = per(id);
    put(out, v.length ? measured(spec, mean(v)!, { confidence: conf, evidence }) : abstained(spec, "event_not_observed", "No complete reps."));
  };
  avg(M.mean_eccentric_s, "eccentric_s");
  avg(M.mean_bottom_pause_s, "bottom_pause_s");
  avg(M.mean_concentric_s, "concentric_s");
  const cv = (spec: (typeof M)[MetricId], id: string) => {
    const c = cvPercent(per(id));
    put(out, c == null ? abstained(spec, "too_few_frames", "Needs at least two complete reps.") : measured(spec, c, { confidence: conf, evidence }));
  };
  cv(M.rep_duration_cv_pct, "rep_duration_s");
  cv(M.rep_displacement_cv_pct, "rep_displacement");
  if (foreshortened) put(out, abstained(M.attempt_mean_concentric_velocity, "view_not_supported", "Speeds are only read in a side view: from the front the body is foreshortened."));
  else if (vel.length) put(out, scaled(ctx, M.attempt_mean_concentric_velocity, mean(vel)!, "speed", conf, evidence));
  else put(out, abstained(M.attempt_mean_concentric_velocity, "event_not_observed", "No complete reps."));
  if (vel.length >= 2) {
    const vl = velocityLossPercent(vel[0], vel[vel.length - 1]);
    put(out, vl.ok ? measured(M.velocity_loss_pct, vl.value, { confidence: conf, evidence: [segs[0]!.bottomEndMs, segs[segs.length - 1]!.ascentEndMs] }) : abstained(M.velocity_loss_pct, vl.reason, vl.detail));
  } else put(out, abstained(M.velocity_loss_pct, "too_few_frames", "Needs at least two complete reps."));
  rhythm(segs.map((r) => ({ t: r.bottom.t, plusMinus: halfInterval(ctx, r.bottom.t) })), inputs, out);
  return out;
}

// ── Acceleration and first step ──────────────────────────────────────────────

function allContacts(ctx: MeasureContext): { contacts: Contact[]; share: number } {
  const l = detectContacts(ctx, "left");
  const r = detectContacts(ctx, "right");
  return { contacts: [...l.contacts, ...r.contacts].sort((a, b) => a.firstMs - b.firstMs), share: (l.visibleShare + r.visibleShare) / 2 };
}

function sameRun(ctx: MeasureContext, a: number, b: number): boolean {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const ts = ctx.times.filter((t) => t >= lo && t <= hi);
  for (let i = 1; i < ts.length; i++) if (ts[i]! - ts[i - 1]! > gapLimitAt(ctx.gapLimitMs, ts[i - 1]!, ts[i]!)) return false;
  return true;
}

export function analyzeAcceleration(ctx: MeasureContext, p: MeasurementProfile, inputs: MeasureInputs): Out {
  const out = newOut();
  const onset = detectOnset(ctx);
  if (!onset.ok) {
    for (const id of p.metrics) put(out, abstained(M[id], onset.reason, onset.detail));
    if (p.metrics.includes("reaction_time_ms")) reaction(ctx, inputs, null, out);
    return out;
  }
  const dir = onset.direction;
  out.events.push(ev(ctx, "movement_onset", onset.onset, false, { direction: dir > 0 ? "image_right" : "image_left" }));
  const f0 = frameAt(ctx, onset.onset.t - onset.onset.plusMinus);
  if (ctx.view !== "sagittal") {
    put(out, abstained(M.trunk_inclination_at_onset_deg, "view_not_supported", "Lean angles are only read in a side view."));
    put(out, abstained(M.shin_angle_at_onset_deg, "view_not_supported", "Lean angles are only read in a side view."));
  } else {
    const ti = f0 ? trunkInclination(f0, ctx.size, dir) : null;
    put(out, ti == null ? abstained(M.trunk_inclination_at_onset_deg, "landmarks_not_visible", "Hips or shoulders not visible at onset.") : measured(M.trunk_inclination_at_onset_deg, ti, { confidence: visShare(f0, ["left_hip", "right_hip", "left_shoulder", "right_shoulder"]), evidence: [f0!.timestampMs] }));
    const sh = f0 ? shinAngle(f0, ctx.size, dir) : null;
    put(out, sh == null ? abstained(M.shin_angle_at_onset_deg, "landmarks_not_visible", "Knee or ankle not visible at onset.") : measured(M.shin_angle_at_onset_deg, sh, { confidence: visShare(f0, jointNames(f0!, KNEE)), evidence: [f0!.timestampMs] }));
  }
  // First step from estimated contacts.
  if (!meetsRate(ctx.rateHz, CONTACT.minRateHz)) {
    put(out, abstained(M.first_step_displacement, "sample_rate_too_low", `Foot contacts need ${CONTACT.minRateHz} Hz; this clip has ${ctx.rateHz.toFixed(1)} Hz.`));
    put(out, abstained(M.first_step_duration_s, "sample_rate_too_low", `Foot contacts need ${CONTACT.minRateHz} Hz.`));
  } else {
    const { contacts, share } = allContacts(ctx);
    const stance = (["left", "right"] as Side[])
      .map((side) => contacts.find((c) => c.side === side && c.firstMs <= onset.baselineEndMs && c.lastMs >= onset.baselineEndMs))
      .filter((c): c is Contact => !!c && !!c.end);
    const lift = stance.sort((a, b) => a.end!.t - b.end!.t)[0];
    const next = lift ? contacts.find((c) => c.side === lift.side && c.firstMs > lift.lastMs && c.start) : undefined;
    if (lift && next && next.start && sameRun(ctx, lift.end!.t, next.start.t)) {
      out.events.push(ev(ctx, "foot_contact_end", lift.end!, true, { side: lift.side }), ev(ctx, "foot_contact_start", next.start, true, { side: next.side }));
      put(out, scaled(ctx, M.first_step_displacement, (next.x - lift.x) * dir, "distance", share, [lift.end!.t, next.start.t]));
      put(out, measured(M.first_step_duration_s, (next.start.t - lift.end!.t) / 1000, { confidence: share, evidence: [lift.end!.t, next.start.t], uncertainty: timedUnc(lift.end!, next.start) }));
    } else {
      put(out, abstained(M.first_step_displacement, "event_not_observed", "The first foot's lift-off and next contact weren't both seen."));
      put(out, abstained(M.first_step_duration_s, "event_not_observed", "The first foot's lift-off and next contact weren't both seen."));
    }
  }
  const hx = hipSeries(ctx).x.samples;
  const target = onset.onset.t + 500;
  const near = hx.reduce<(typeof hx)[number] | null>((b, s) => (!b || Math.abs(s.t - target) < Math.abs(b.t - target) ? s : b), null);
  if (near && Math.abs(near.t - target) <= Math.max(ctx.maxGapMs, 1) && sameRun(ctx, onset.onset.t, near.t)) {
    put(out, scaled(ctx, M.hip_displacement_500ms, (near.v - onset.baseline.x) * dir, "distance", hx.length / Math.max(1, ctx.frames.length), [onset.onset.t, near.t]));
  } else put(out, abstained(M.hip_displacement_500ms, "event_not_observed", "No frame 0.5 s after onset without a gap."));
  if (ctx.view === "oblique" || ctx.view === "frontal") {
    // Filmed at an angle to the run, a distance in the picture is shortened by an unknown amount.
    for (const id of ["first_step_displacement", "hip_displacement_500ms"] as const) {
      if (out.metrics.get(id)?.status === "measured") put(out, abstained(M[id], "view_not_supported", "Distances are only read when the camera is side-on to the run."));
    }
  }
  if (p.metrics.includes("reaction_time_ms")) reaction(ctx, inputs, onset.onset, out);
  return out;
}

// ── Sprint and gait ──────────────────────────────────────────────────────────

function pearson(a: number[], b: number[]): number | null {
  if (a.length < 10 || a.length !== b.length) return null;
  const ma = mean(a)!;
  const mb = mean(b)!;
  let n = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) {
    n += (a[i]! - ma) * (b[i]! - mb);
    da += (a[i]! - ma) ** 2;
    db += (b[i]! - mb) ** 2;
  }
  return da > 0 && db > 0 ? n / Math.sqrt(da * db) : null;
}

function stepMetrics(ctx: MeasureContext, out: Out, wantFlight: boolean) {
  const ids = [M.step_count, M.cadence_steps_per_s, M.step_time_mean_s, M.step_time_cv_pct, M.contact_time_mean_s, M.flight_time_mean_s, M.stride_time_mean_s, M.carry_duration_s, M.hip_horizontal_velocity];
  if (!meetsRate(ctx.rateHz, CONTACT.minRateHz)) {
    for (const s of ids) put(out, abstained(s, "sample_rate_too_low", `Foot contacts need ${CONTACT.minRateHz} Hz; this clip has ${ctx.rateHz.toFixed(1)} Hz.`));
    return;
  }
  const { contacts, share } = allContacts(ctx);
  const started = contacts.filter((c) => c.start).sort((a, b) => a.start!.t - b.start!.t);
  for (const c of contacts) {
    if (c.start) out.events.push(ev(ctx, "foot_contact_start", c.start, true, { side: c.side }));
    if (c.end) out.events.push(ev(ctx, "foot_contact_end", c.end, true, { side: c.side }));
  }
  const evidence = started.map((c) => c.start!.t);
  put(out, measured(M.step_count, started.length, { confidence: share, evidence }));
  const pm = started.length ? Math.max(...started.map((c) => c.start!.plusMinus)) / 1000 : 0;
  if (started.length >= 3) {
    const span = (started[started.length - 1]!.start!.t - started[0]!.start!.t) / 1000;
    put(out, measured(M.cadence_steps_per_s, (started.length - 1) / span, { confidence: share, evidence }));
    const steps = started.slice(1).map((c, i) => (c.start!.t - started[i]!.start!.t) / 1000);
    put(out, measured(M.step_time_mean_s, mean(steps)!, { confidence: share, evidence, uncertainty: { plusMinus: 2 * pm, basis: "contact starts placed between frames" } }));
    const cv = cvPercent(steps);
    put(out, cv == null ? abstained(M.step_time_cv_pct, "too_few_frames", "Needs at least two steps.") : measured(M.step_time_cv_pct, cv, { confidence: share, evidence }));
    put(out, measured(M.carry_duration_s, span, { confidence: share, evidence, uncertainty: { plusMinus: 2 * pm, basis: "contact starts placed between frames" } }));
    const hx = hipSeries(ctx).x.samples;
    const at = (t: number) => hx.reduce<(typeof hx)[number] | null>((b, s) => (!b || Math.abs(s.t - t) < Math.abs(b.t - t) ? s : b), null);
    const a = at(started[0]!.start!.t);
    const b = at(started[started.length - 1]!.start!.t);
    if (a && b && b.t > a.t && sameRun(ctx, a.t, b.t)) put(out, scaled(ctx, M.hip_horizontal_velocity, Math.abs(b.v - a.v) / ((b.t - a.t) / 1000), "speed", share, [a.t, b.t]));
    else put(out, abstained(M.hip_horizontal_velocity, "event_not_observed", "A gap in tracking falls between the first and last contact."));
  } else {
    for (const s of [M.cadence_steps_per_s, M.step_time_mean_s, M.step_time_cv_pct, M.carry_duration_s, M.hip_horizontal_velocity]) put(out, abstained(s, "event_not_observed", "Fewer than three foot contacts were seen."));
  }
  const full = contacts.filter((c) => c.start && c.end);
  put(out, full.length ? measured(M.contact_time_mean_s, mean(full.map((c) => (c.end!.t - c.start!.t) / 1000))!, { confidence: share, evidence: full.flatMap((c) => [c.start!.t, c.end!.t]), uncertainty: { plusMinus: 2 * pm, basis: "contact edges placed between frames" } }) : abstained(M.contact_time_mean_s, "event_not_observed", "No contact with both edges seen."));
  if (wantFlight) {
    const sorted = [...contacts].sort((a, b) => a.firstMs - b.firstMs);
    const gaps: number[] = [];
    for (let i = 0; i + 1 < sorted.length; i++) {
      const a = sorted[i]!;
      const b = sorted[i + 1]!;
      if (a.end && b.start && a.side !== b.side && sameRun(ctx, a.end.t, b.start.t)) gaps.push(Math.max(0, (b.start.t - a.end.t) / 1000));
    }
    put(out, gaps.length ? measured(M.flight_time_mean_s, mean(gaps)!, { confidence: share, evidence, uncertainty: { plusMinus: 2 * pm, basis: "contact edges placed between frames" } }) : abstained(M.flight_time_mean_s, "event_not_observed", "No consecutive contacts with both edges seen."));
  }
  const strides: number[] = [];
  for (const side of ["left", "right"] as Side[]) {
    const s = started.filter((c) => c.side === side);
    for (let i = 1; i < s.length; i++) if (sameRun(ctx, s[i - 1]!.start!.t, s[i]!.start!.t)) strides.push((s[i]!.start!.t - s[i - 1]!.start!.t) / 1000);
  }
  put(out, strides.length ? measured(M.stride_time_mean_s, mean(strides)!, { confidence: share, evidence }) : abstained(M.stride_time_mean_s, "event_not_observed", "No two contacts of the same foot were seen."));
}

export function analyzeSprint(ctx: MeasureContext): Out {
  const out = newOut();
  stepMetrics(ctx, out, true);
  if (ctx.view !== "sagittal") put(out, abstained(M.arm_leg_coordination_r, "view_not_supported", "Arm and leg swing are read in a side view."));
  else {
    const a: number[] = [];
    const b: number[] = [];
    const ts: number[] = [];
    for (const f of ctx.frames) {
      for (const [arm, leg] of [["left", "right"], ["right", "left"]] as const) {
        const w = point(f, `${arm}_wrist`, ctx.size);
        const s = point(f, `${arm}_shoulder`, ctx.size);
        const an = point(f, `${leg}_ankle`, ctx.size, 0.3);
        const h = point(f, `${leg}_hip`, ctx.size);
        if (w && s && an && h) {
          a.push(w.x - s.x);
          b.push(an.x - h.x);
          ts.push(f.timestampMs);
        }
      }
    }
    const r = pearson(a, b);
    put(out, r == null ? abstained(M.arm_leg_coordination_r, "landmarks_not_visible", "Wrist and opposite ankle weren't both visible in at least 10 frames.") : measured(M.arm_leg_coordination_r, r, { confidence: a.length / Math.max(1, 2 * ctx.frames.length), evidence: [ts[0]!, ts[ts.length - 1]!] }));
  }
  return out;
}

export function analyzeGait(ctx: MeasureContext): Out {
  const out = newOut();
  stepMetrics(ctx, out, false);
  const lean = ctx.frames.map((f) => ({ t: f.timestampMs, v: trunkInclination(f, ctx.size, 1) })).filter((x): x is { t: number; v: number } => x.v != null);
  const conf = lean.length / Math.max(1, ctx.frames.length);
  const evidence = lean.length ? [lean[0]!.t, lean[lean.length - 1]!.t] : [];
  if (ctx.view === "sagittal") {
    put(out, lean.length >= 3 ? measured(M.trunk_inclination_median_deg, median(lean.map((x) => Math.abs(x.v)))!, { confidence: conf, evidence }) : abstained(M.trunk_inclination_median_deg, "landmarks_not_visible", "Hips and shoulders not visible."));
    const sd = stdev(lean.map((x) => x.v));
    put(out, sd == null ? abstained(M.trunk_inclination_sd_deg, "landmarks_not_visible", "Hips and shoulders not visible.") : measured(M.trunk_inclination_sd_deg, sd, { confidence: conf, evidence }));
  } else {
    put(out, abstained(M.trunk_inclination_median_deg, "view_not_supported", "Forward lean is read in a side view."));
    put(out, abstained(M.trunk_inclination_sd_deg, "view_not_supported", "Forward lean is read in a side view."));
  }
  if (ctx.view === "frontal") put(out, lean.length >= 3 ? measured(M.trunk_lateral_lean_median_deg, median(lean.map((x) => Math.abs(x.v)))!, { confidence: conf, evidence }) : abstained(M.trunk_lateral_lean_median_deg, "landmarks_not_visible", "Hips and shoulders not visible."));
  else put(out, abstained(M.trunk_lateral_lean_median_deg, "view_not_supported", "Sideways lean is read in a front view."));
  return out;
}

// ── Jumps and landings ───────────────────────────────────────────────────────

export function analyzeJump(ctx: MeasureContext, p: MeasurementProfile, inputs: MeasureInputs): Out {
  const out = newOut();
  const spans = jumpSpans(ctx);
  const hy = hipSeries(ctx).y.samples;
  const sagittal = ctx.view === "sagittal";
  const speedAt = new Map<number, number>();
  for (const run of splitRuns(hy, ctx.gapLimitMs)) {
    for (let i = 0; i < run.length; i++) {
      const a = run[Math.max(0, i - 1)]!;
      const b = run[Math.min(run.length - 1, i + 1)]!;
      speedAt.set(run[i]!.t, b.t > a.t ? Math.abs((b.v - a.v) / ((b.t - a.t) / 1000)) : 0);
    }
  }
  const takeoffs: number[] = [];
  let windowStart = ctx.times[0] ?? 0;
  spans.forEach((s) => {
    const metrics = new Map<string, MetricValue>();
    if (!s.takeoff || s.lastGroundMs == null) {
      windowStart = s.firstGroundMs ?? s.lastAirMs;
      return;
    }
    out.events.push(ev(ctx, "takeoff", s.takeoff));
    takeoffs.push(s.takeoff.t);
    const conf = s.bothFeetShare * 0.5 + 0.5;
    const before = hy.filter((h) => h.t >= windowStart && h.t <= s.lastGroundMs! && sameRun(ctx, h.t, s.lastGroundMs!));
    const bottom = before.reduce<(typeof before)[number] | null>((b, h) => (!b || h.v > b.v ? h : b), null);
    const still = bottom ? before.filter((h) => h.t < bottom.t && (speedAt.get(h.t) ?? Infinity) < 0.3) : [];
    if (bottom && still.length >= 2) {
      const standing = median(still.map((h) => h.v))!;
      const dipStart = [...before].reverse().find((h) => h.t < bottom.t && h.v <= standing + 0.02);
      put(metrics, scaled(ctx, M.countermovement_depth, bottom.v - standing, "distance", conf, [still[0]!.t, bottom.t]));
      if (dipStart) put(metrics, measured(M.countermovement_duration_s, (bottom.t - dipStart.t) / 1000, { confidence: conf, evidence: [dipStart.t, bottom.t], uncertainty: durationUnc(ctx, dipStart.t, bottom.t) }));
      else put(metrics, abstained(M.countermovement_duration_s, "event_not_observed", "Start of the dip not seen."));
    } else {
      put(metrics, abstained(M.countermovement_depth, "no_still_start", "No still standing frames before the dip."));
      put(metrics, abstained(M.countermovement_duration_s, "no_still_start", "No still standing frames before the dip."));
    }
    if (bottom) put(metrics, measured(M.propulsion_duration_s, (s.takeoff.t - bottom.t) / 1000, { confidence: conf, evidence: [bottom.t, s.takeoff.t], uncertainty: { plusMinus: (halfInterval(ctx, bottom.t) + s.takeoff.plusMinus) / 1000, basis: "frame interval at each end" } }));
    else put(metrics, abstained(M.propulsion_duration_s, "event_not_observed", "Lowest hip point not seen."));
    const angleAtT = (spec: (typeof M)[MetricId], t: number | null, joint: readonly [string, string, string]) => {
      if (!sagittal) return put(metrics, abstained(spec, "view_not_supported", "Joint angles are only read in a side view."));
      const f = t == null ? null : frameAt(ctx, t);
      const a = f ? jointAngle(f, ctx.size, joint) : null;
      put(metrics, a == null ? abstained(spec, "landmarks_not_visible", "Joint not visible.") : measured(spec, a, { confidence: visShare(f, jointNames(f!, joint)), evidence: [f!.timestampMs] }));
    };
    angleAtT(M.countermovement_min_knee_angle_deg, bottom?.t ?? null, KNEE);
    angleAtT(M.knee_angle_at_takeoff_deg, s.lastGroundMs, KNEE);
    angleAtT(M.hip_angle_at_takeoff_deg, s.lastGroundMs, HIP);
    if (s.landing) {
      out.events.push(ev(ctx, "landing", s.landing));
      put(metrics, measured(M.flight_time_s, (s.landing.t - s.takeoff.t) / 1000, { confidence: conf, evidence: [s.lastGroundMs, s.firstAirMs, s.lastAirMs, s.firstGroundMs!], uncertainty: timedUnc(s.takeoff, s.landing) }));
    } else put(metrics, abstained(M.flight_time_s, "event_not_observed", "Landing not seen (gap or clip end)."));
    out.reps.push({ index: out.reps.length, startMs: still[0]?.t ?? bottom?.t ?? s.takeoff.t, endMs: s.landing?.t ?? s.lastAirMs, phases: [], metrics: [...metrics.values()] });
    windowStart = s.firstGroundMs ?? s.lastAirMs;
  });
  put(out, measured(M.jump_count, takeoffs.length, { confidence: 1, evidence: takeoffs }));
  const intervals = takeoffs.slice(1).map((t, i) => t - takeoffs[i]!);
  const cv = cvPercent(intervals);
  put(out, cv == null ? abstained(M.jump_interval_cv_pct, "too_few_frames", "Needs at least three jumps.") : measured(M.jump_interval_cv_pct, cv, { confidence: 1, evidence: takeoffs }));
  put(out, abstained(M.jump_height, "no_validated_method", "Jump height needs a validated method (force plate, jump mat or validated camera setup). Flight time is reported instead."));
  put(out, abstained(M.jump_power, "no_validated_method", "Jump power needs a validated method."));
  if (p.metrics.includes("beat_offset_mean_abs_ms")) rhythm(takeoffs.map((t) => ({ t, plusMinus: halfInterval(ctx, t) })), inputs, out);
  return out;
}

function afterLanding(ctx: MeasureContext, out: Out, from: TimedPoint, windowMs = 1000, direction: 1 | -1 = 1) {
  const win = ctx.frames.filter((f) => f.timestampMs >= from.t && f.timestampMs <= from.t + windowMs && sameRun(ctx, from.t, f.timestampMs));
  if (ctx.view === "sagittal") {
    let minK: { a: number; f: MotionFrame } | null = null;
    let maxT: { a: number; f: MotionFrame } | null = null;
    for (const f of win) {
      const k = jointAngle(f, ctx.size, KNEE);
      if (k != null && (!minK || k < minK.a)) minK = { a: k, f };
      const t = trunkInclination(f, ctx.size, direction);
      if (t != null && (!maxT || Math.abs(t) > Math.abs(maxT.a))) maxT = { a: t, f };
    }
    put(out, minK ? measured(M.peak_knee_flexion_deg, minK.a, { confidence: visShare(minK.f, jointNames(minK.f, KNEE)), evidence: [from.t, minK.f.timestampMs] }) : abstained(M.peak_knee_flexion_deg, "landmarks_not_visible", "Knee not visible after landing."));
    put(out, minK ? measured(M.time_to_peak_knee_flexion_s, (minK.f.timestampMs - from.t) / 1000, { confidence: visShare(minK.f, jointNames(minK.f, KNEE)), evidence: [from.t, minK.f.timestampMs], uncertainty: { plusMinus: (from.plusMinus + halfInterval(ctx, minK.f.timestampMs)) / 1000, basis: "frame interval at each end" } }) : abstained(M.time_to_peak_knee_flexion_s, "landmarks_not_visible", "Knee not visible after landing."));
    const contact = win[0];
    const kc = contact ? jointAngle(contact, ctx.size, KNEE) : null;
    const tc = contact ? trunkInclination(contact, ctx.size, direction) : null;
    if (contact && kc != null) {
      const cv = visShare(contact, jointNames(contact, KNEE));
      put(out, measured(M.knee_flexion_at_contact_deg, 180 - kc, { confidence: cv, evidence: [contact.timestampMs], uncertainty: { plusMinus: from.plusMinus / 1000, basis: "touchdown falls between two frames; value read on the first ground frame" } }));
      put(out, minK ? measured(M.knee_flexion_displacement_deg, kc - minK.a, { confidence: Math.min(cv, visShare(minK.f, jointNames(minK.f, KNEE))), evidence: [contact.timestampMs, minK.f.timestampMs] }) : abstained(M.knee_flexion_displacement_deg, "landmarks_not_visible", "Knee not visible after landing."));
    } else {
      put(out, abstained(M.knee_flexion_at_contact_deg, "landmarks_not_visible", "Knee not visible at touchdown."));
      put(out, abstained(M.knee_flexion_displacement_deg, "landmarks_not_visible", "Knee not visible at touchdown."));
    }
    if (contact && tc != null) {
      const tv = visShare(contact, ["left_hip", "right_hip", "left_shoulder", "right_shoulder"]);
      put(out, measured(M.trunk_inclination_at_contact_deg, Math.abs(tc), { confidence: tv, evidence: [contact.timestampMs] }));
      put(out, maxT ? measured(M.trunk_flexion_displacement_deg, Math.abs(maxT.a) - Math.abs(tc), { confidence: tv, evidence: [contact.timestampMs, maxT.f.timestampMs] }) : abstained(M.trunk_flexion_displacement_deg, "landmarks_not_visible", "Trunk not visible after landing."));
    } else {
      put(out, abstained(M.trunk_inclination_at_contact_deg, "landmarks_not_visible", "Trunk not visible at touchdown."));
      put(out, abstained(M.trunk_flexion_displacement_deg, "landmarks_not_visible", "Trunk not visible at touchdown."));
    }
    put(out, maxT ? measured(M.trunk_inclination_max_deg, Math.abs(maxT.a), { confidence: visShare(maxT.f, ["left_hip", "right_hip", "left_shoulder", "right_shoulder"]), evidence: [maxT.f.timestampMs] }) : abstained(M.trunk_inclination_max_deg, "landmarks_not_visible", "Trunk not visible after landing."));
  } else {
    for (const s of [M.peak_knee_flexion_deg, M.time_to_peak_knee_flexion_s, M.trunk_inclination_max_deg, M.knee_flexion_at_contact_deg, M.knee_flexion_displacement_deg, M.trunk_inclination_at_contact_deg, M.trunk_flexion_displacement_deg]) put(out, abstained(s, "view_not_supported", "Read in a side view."));
  }
  if (ctx.view === "frontal") {
    let best: { a: number; f: MotionFrame } | null = null;
    for (const f of win) for (const side of ["left", "right"] as Side[]) {
      const a = kneeFppa(f, ctx.size, side);
      if (a != null && (!best || a > best.a)) best = { a, f };
    }
    let medial: { a: number; f: MotionFrame } | null = null;
    for (const f of win) for (const side of ["left", "right"] as Side[]) {
      const a = kneeMedialAngle(f, ctx.size, side);
      if (a != null && (!medial || a > medial.a)) medial = { a, f };
    }
    put(out, medial ? measured(M.knee_medial_max_deg, medial.a, { confidence: visShare(medial.f, ["left_hip", "left_knee", "left_ankle", "right_hip", "right_knee", "right_ankle"]), evidence: [medial.f.timestampMs] }) : abstained(M.knee_medial_max_deg, "landmarks_not_visible", "Hips, knees and ankles not visible after landing."));
    put(out, best ? measured(M.knee_fppa_max_deg, best.a, { confidence: visShare(best.f, ["left_hip", "left_knee", "left_ankle", "right_hip", "right_knee", "right_ankle"]), evidence: [best.f.timestampMs] }) : abstained(M.knee_fppa_max_deg, "landmarks_not_visible", "Hips, knees and ankles not visible after landing."));
  } else {
    put(out, abstained(M.knee_fppa_max_deg, "view_not_supported", "Knee in-out angle is read in a front view."));
    put(out, abstained(M.knee_medial_max_deg, "view_not_supported", "Knee drift is read in a front view."));
  }
  const settled = detectSettled(ctx, from.t);
  if (settled) {
    out.events.push(ev(ctx, "stabilized", settled));
    put(out, measured(M.stabilization_time_s, (settled.t - from.t) / 1000, { confidence: 1, evidence: [from.t, settled.t], uncertainty: timedUnc(from, settled) }));
  } else put(out, abstained(M.stabilization_time_s, "event_not_observed", "The athlete didn't settle before the clip ended."));
}

export function analyzeLanding(ctx: MeasureContext): Out {
  const out = newOut();
  const span = jumpSpans(ctx).find((s) => s.landing);
  if (!span || !span.landing) {
    out.abstentions.push({ reason: "event_not_observed", detail: "No landing seen: the feet must be visibly off the ground for at least 150 ms before touching down." });
    return out;
  }
  out.events.push(ev(ctx, "landing", span.landing));
  afterLanding(ctx, out, span.landing);
  return out;
}

// ── Direction changes and stopping ───────────────────────────────────────────

export function analyzeDirectionChange(ctx: MeasureContext, p: MeasurementProfile, inputs: MeasureInputs): Out {
  const out = newOut();
  const changes = detectDirectionChanges(ctx);
  for (const c of changes) out.events.push(ev(ctx, "direction_change", c.at, false, c.turnTime ? { turnTimeMs: Math.round(c.turnTime.endMs - c.turnTime.startMs) } : undefined));
  const evidence = changes.map((c) => c.at.t);
  put(out, measured(M.direction_change_count, changes.length, { confidence: 1, evidence }));
  const turns = changes.filter((c) => c.turnTime).map((c) => ({ c, s: (c.turnTime!.endMs - c.turnTime!.startMs) / 1000 }));
  if (turns.length) {
    const t0 = turns[0]!;
    put(out, measured(M.turn_time_first_s, t0.s, { confidence: 1, evidence: [t0.c.turnTime!.startMs, t0.c.at.t, t0.c.turnTime!.endMs], uncertainty: durationUnc(ctx, t0.c.turnTime!.startMs, t0.c.turnTime!.endMs) }));
    put(out, measured(M.turn_time_mean_s, mean(turns.map((t) => t.s))!, { confidence: 1, evidence }));
  } else {
    put(out, abstained(M.turn_time_first_s, "event_not_observed", "No complete turn was seen."));
    put(out, abstained(M.turn_time_mean_s, "event_not_observed", "No complete turn was seen."));
  }
  const cv = cvPercent(turns.map((t) => t.s));
  put(out, cv == null ? abstained(M.turn_time_cv_pct, "too_few_frames", "Needs at least two turns.") : measured(M.turn_time_cv_pct, cv, { confidence: 1, evidence }));
  if (changes.length) put(out, scaled(ctx, M.approach_speed_peak, changes[0]!.approachPeak, "speed", 1, [changes[0]!.at.t]));
  else put(out, abstained(M.approach_speed_peak, "event_not_observed", "No turn was seen."));
  if (p.metrics.includes("reaction_time_ms")) {
    const onset = detectOnset(ctx);
    reaction(ctx, inputs, onset.ok ? onset.onset : null, out);
  }
  return out;
}

export function analyzeDeceleration(ctx: MeasureContext): Out {
  const out = newOut();
  const st = detectStop(ctx);
  if (!st) {
    out.abstentions.push({ reason: "event_not_observed", detail: "No approach followed by a stop was seen." });
    return out;
  }
  out.events.push(ev(ctx, "stop", st.stop));
  put(out, scaled(ctx, M.approach_speed_peak, st.peak.speed, "speed", 1, [st.peak.t]));
  put(out, measured(M.deceleration_time_s, (st.stop.t - st.peak.t) / 1000, { confidence: 1, evidence: [st.peak.t, st.stop.t], uncertainty: { plusMinus: (halfInterval(ctx, st.peak.t) + st.stop.plusMinus) / 1000, basis: "frame interval at each end" } }));
  put(out, scaled(ctx, M.stopping_distance, Math.abs(st.stopX - st.peak.x), "distance", 1, [st.peak.t, st.stop.t]));
  const f = frameAt(ctx, st.stop.t);
  if (ctx.view === "sagittal" && f) {
    const ti = trunkInclination(f, ctx.size, st.direction);
    put(out, ti == null ? abstained(M.trunk_inclination_at_stop_deg, "landmarks_not_visible", "Trunk not visible at the stop.") : measured(M.trunk_inclination_at_stop_deg, ti, { confidence: visShare(f, ["left_hip", "right_hip", "left_shoulder", "right_shoulder"]), evidence: [f.timestampMs] }));
    const k = jointAngle(f, ctx.size, KNEE);
    put(out, k == null ? abstained(M.knee_angle_at_stop_deg, "landmarks_not_visible", "Knee not visible at the stop.") : measured(M.knee_angle_at_stop_deg, k, { confidence: visShare(f, jointNames(f, KNEE)), evidence: [f.timestampMs] }));
  } else {
    put(out, abstained(M.trunk_inclination_at_stop_deg, "view_not_supported", "Read in a side view."));
    put(out, abstained(M.knee_angle_at_stop_deg, "view_not_supported", "Read in a side view."));
  }
  const settled = detectSettled(ctx, st.stop.t);
  if (settled) {
    out.events.push(ev(ctx, "stabilized", settled));
    put(out, measured(M.stabilization_time_s, (settled.t - st.stop.t) / 1000, { confidence: 1, evidence: [st.stop.t, settled.t], uncertainty: timedUnc(st.stop, settled) }));
  } else put(out, abstained(M.stabilization_time_s, "event_not_observed", "The athlete didn't settle before the clip ended."));
  return out;
}

