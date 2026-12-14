/**
 * Turns a clip's measurement record and V2 score into the result a game's rules decide
 * on. Pure: no I/O, nothing stored. A value that wasn't measured is never shown as a
 * number, and a result never claims more certainty than its evidence supports.
 */
import { fmtValue } from "@/lib/reports/build";
import type { AbstainReason, EventKind, MeasurementRecord, MetricValue } from "@/lib/measurement/types";
import type { V2ScoreResult } from "@/lib/scoring-v2/types";
import {
  GAME_RESULTS_VERSION,
  type GameCaptureCheck,
  type GameMetricSpec,
  type GameResultDefinition,
  type GameResultValue,
  type GameResultView,
  type SettleLevel,
} from "./types";

export interface EvaluateGameResultInput {
  definition: GameResultDefinition;
  record: MeasurementRecord | null;
  score: V2ScoreResult | null;
  /** Where the beat times came from, when the game uses them. Null when no beat was found. */
  beatsSource?: string | null;
}

/** Technique-score bands for games ranked in tiers. A Vanta game rule, not a published standard. */
export const TECHNIQUE_TIERS = [
  { label: "Gold", min: 85 },
  { label: "Silver", min: 70 },
  { label: "Bronze", min: 55 },
] as const;
const TIER_BASIS = "Vanta game rule: Gold 85+, Silver 70+, Bronze 55+ on the technique score. Close scores share a band because pose tracking has a few degrees of error.";

const MIN_BODY_SHARE = 0.8;
const MAX_MOMENTS = 12;

const ABSTAIN_TEXT: Record<AbstainReason, string> = {
  landmarks_not_visible: "The body parts this needs weren't visible enough.",
  too_few_frames: "Too few usable frames.",
  sample_rate_too_low: "The frame rate is too low for this.",
  event_not_observed: "The clip doesn't show the moment this needs.",
  no_still_start: "There's no still moment before the start.",
  calibration_required: "This needs a measured reference in the frame.",
  calibration_failed: "The reference in the frame couldn't be measured.",
  no_validated_detector: "There's no validated way to measure this from video.",
  no_validated_method: "There's no validated way to measure this from video.",
  input_not_provided: "This needs a setting from before the set (for example a tempo target or the beat).",
  exercise_unspecified: "The exercise wasn't specified.",
  view_not_supported: "This can't be measured from this camera angle.",
  invalid_denominator: "There wasn't enough movement to compute this.",
  not_applicable: "Doesn't apply to this attempt.",
};

const EVENT_LABEL: Partial<Record<EventKind, string>> = {
  movement_onset: "Start",
  takeoff: "Takeoff",
  landing: "Landing",
  stabilized: "Settled",
  direction_change: "Turn",
  stop: "Stop",
  rep_bottom: "Rep bottom",
  rep_top: "Rep top",
  foot_contact_start: "Foot down",
  foot_contact_end: "Foot up",
};
const KEY_EVENTS: EventKind[] = ["movement_onset", "takeoff", "landing", "direction_change", "stop", "stabilized"];

function hz(n: number): string {
  return `${Math.round(n)} fps`;
}

function findMetric(record: MeasurementRecord, id: string, reps: "max" | "min" | "mean" = "mean"): MetricValue | null {
  const att = record.attemptMetrics.find((m) => m.metricId === id);
  if (att) return att;
  const per = record.reps.flatMap((r) => r.metrics.filter((m) => m.metricId === id));
  if (per.length === 0) return null;
  const measured = per.filter((m) => m.status === "measured" && m.value != null && Number.isFinite(m.value));
  if (measured.length === 0) return per[0]!;
  const pick =
    reps === "mean"
      ? null
      : measured.reduce((a, b) => ((reps === "max" ? b.value! > a.value! : b.value! < a.value!) ? b : a));
  if (pick) return pick;
  const mean = measured.reduce((s, m) => s + m.value!, 0) / measured.length;
  return {
    ...measured[0]!,
    value: mean,
    confidence: Math.min(...measured.map((m) => m.confidence)),
    evidenceTimestampsMs: [...new Set(measured.flatMap((m) => m.evidenceTimestampsMs))].sort((a, b) => a - b),
    method: `${measured[0]!.method} (mean of ${measured.length} reps)`,
  };
}

function unavailable(spec: GameMetricSpec, reason: string, status: GameResultValue["status"] = "unavailable"): GameResultValue {
  return { label: spec.label, value: null, unit: null, display: "–", status, reason, estimate: false, settle: spec.settle, evidenceMs: [] };
}

function scoreStatusReason(score: V2ScoreResult): string | null {
  if (score.status === "withheld") return score.withheldReason ?? "A criterion this score needs couldn't be measured, so no score is given.";
  if (score.status === "review") return "Confidence is low, so this score waits for a coach to review it before it counts.";
  return null;
}

function valueFor(spec: GameMetricSpec, record: MeasurementRecord | null, score: V2ScoreResult | null): GameResultValue {
  const ref = spec.ref;
  if (ref.kind === "metric") {
    if (!record) return unavailable(spec, "This clip has no movement record.");
    const mv = findMetric(record, ref.id, ref.reps);
    if (!mv) return unavailable(spec, "This game's measurement isn't in this clip's record.");
    if (mv.status !== "measured" || mv.value == null || !Number.isFinite(mv.value)) {
      return unavailable(spec, mv.abstainReason ? ABSTAIN_TEXT[mv.abstainReason] : "Couldn't be measured from this clip.");
    }
    const bench = score?.benchmarks.find((b) => b.metricId === ref.id);
    const lowHz = spec.estimateBelowHz != null && record.source.sampleRateHz < spec.estimateBelowHz;
    const estimate = Boolean(bench?.estimate) || lowHz || mv.calibration === "approximate";
    return {
      label: spec.label,
      value: mv.value,
      unit: mv.unit,
      display: fmtValue(mv.value, mv.unit),
      status: "measured",
      estimate,
      ...(mv.uncertainty ? { plusMinus: fmtValue(mv.uncertainty.plusMinus, mv.unit) } : {}),
      ...(lowHz ? { reason: `Timed at ${hz(record.source.sampleRateHz)}; exact timing needs ${hz(spec.estimateBelowHz!)} or more.` } : {}),
      settle: spec.settle,
      evidenceMs: mv.evidenceTimestampsMs,
    };
  }
  if (!score) return unavailable(spec, "This clip has no V2 score.");
  if (ref.kind === "overall") {
    const why = scoreStatusReason(score);
    if (score.status === "withheld") return unavailable(spec, why!, "withheld");
    if (score.overall == null) {
      return unavailable(spec, score.status === "measurements_only" ? "This movement has no evidence-based technique grade; measurements only." : "No score for this clip.");
    }
    return {
      label: spec.label,
      value: score.overall,
      unit: "score",
      display: `${Math.round(score.overall)}/100`,
      status: score.status === "review" ? "review" : "measured",
      ...(why ? { reason: why } : {}),
      estimate: false,
      settle: spec.settle,
      evidenceMs: [],
    };
  }
  const o = score.objectives.find((x) => x.id === ref.id);
  if (!o || o.score == null) return unavailable(spec, o?.unavailableReason ?? "Not scored for this clip.");
  const reviewing = score.status === "review";
  return {
    label: spec.label,
    value: o.score,
    unit: "score",
    display: `${Math.round(o.score)}/100`,
    status: reviewing ? "review" : "measured",
    ...(reviewing ? { reason: scoreStatusReason(score)! } : {}),
    estimate: false,
    settle: spec.settle,
    evidenceMs: [],
  };
}

function captureChecks(def: GameResultDefinition, record: MeasurementRecord | null, beatsSource: string | null | undefined): GameCaptureCheck[] {
  if (!record) return [{ label: "Movement record", ok: false, detail: "This clip has no movement record." }];
  const checks: GameCaptureCheck[] = [];
  const rate = record.source.sampleRateHz;
  checks.push({
    label: "Frame rate",
    ok: rate >= def.capture.minHz,
    detail: rate >= def.capture.minHz ? `${hz(rate)} (this game needs ${hz(def.capture.minHz)})` : `${hz(rate)}; this game needs at least ${hz(def.capture.minHz)}.`,
  });
  const { framesAvailable, framesUsed } = record.source;
  const share = framesAvailable > 0 ? framesUsed / framesAvailable : 0;
  checks.push({
    label: "Whole body in view",
    ok: share >= MIN_BODY_SHARE,
    detail: `${Math.round(share * 100)}% of frames had the whole body tracked.`,
  });
  if (def.capture.views?.length) {
    const v = record.source.view;
    const want = def.capture.views.join(" or ");
    checks.push(
      v === "unknown"
        ? { label: "Camera angle", ok: null, detail: `Couldn't tell the camera angle; this game wants a ${want} view.` }
        : { label: "Camera angle", ok: def.capture.views.includes(v), detail: def.capture.views.includes(v) ? `${v} view` : `${v} view; this game wants a ${want} view.` },
    );
  }
  if (def.capture.needsBeats) {
    checks.push(
      beatsSource
        ? { label: "Beat", ok: true, detail: beatsSource }
        : { label: "Beat", ok: false, detail: "No steady beat was found on the recording's sound, so reps can't be matched to it." },
    );
  }
  return checks;
}

const SETTLE_LABEL: Record<SettleLevel, string> = {
  strongest: "This is the strongest kind of evidence. It still has to be checked against labeled clips before it can settle a contest.",
  not_yet: "Not accurate enough yet to settle a close contest.",
  same_phone_only: "Fair against your own past attempts on this phone only.",
};

function settleFor(def: GameResultDefinition, headline: GameResultValue, checks: GameCaptureCheck[], record: MeasurementRecord | null): GameResultView["settle"] {
  const reasons: string[] = [];
  if (headline.settle === "device_clock") {
    return { level: "same_phone_only", label: SETTLE_LABEL.same_phone_only, reasons: ["Touch and screen delay differ between phones by tens of milliseconds."] };
  }
  if (headline.status !== "measured") reasons.push(headline.reason ?? "The result couldn't be measured.");
  for (const c of checks) if (c.ok === false) reasons.push(c.detail);
  if (headline.status === "measured") {
    if (headline.settle === "timing") {
      const need = def.headline.estimateBelowHz;
      if (need != null && record && record.source.sampleRateHz < need) reasons.push(`Timed at ${hz(record.source.sampleRateHz)}; a fair timing contest needs ${hz(need)} or more.`);
      if (headline.estimate && !(need != null && record && record.source.sampleRateHz < need)) reasons.push("This time is an estimate.");
    }
    if (headline.settle === "angle") reasons.push("Pose angles carry a few degrees of error, more than separates close attempts.");
    if (headline.settle === "score") reasons.push(def.rank === "tiers" ? "Technique scores carry pose error, so they're ranked in bands, not exactly." : "Technique scores carry pose error.");
  }
  const level: SettleLevel = reasons.length === 0 ? "strongest" : "not_yet";
  return { level, label: SETTLE_LABEL[level], reasons };
}

function tierFor(def: GameResultDefinition, headline: GameResultValue): GameResultView["tier"] {
  if (def.rank !== "tiers" || headline.unit !== "score" || headline.value == null || headline.status !== "measured") return null;
  const t = TECHNIQUE_TIERS.find((x) => headline.value! >= x.min);
  return { label: t ? t.label : "No tier", basis: TIER_BASIS };
}

function momentsFor(headline: GameResultValue, record: MeasurementRecord | null): GameResultView["moments"] {
  if (!record) return [];
  const labelAt = (t: number) => {
    const ev = record.events.find((e) => Math.abs(e.timestampMs - t) <= 1 && EVENT_LABEL[e.kind]);
    return ev ? EVENT_LABEL[ev.kind]! : "Key frame";
  };
  let out = [...new Set(headline.evidenceMs)].map((t) => ({ tMs: t, label: labelAt(t) }));
  if (out.length === 0) {
    const key = record.events.filter((e) => KEY_EVENTS.includes(e.kind));
    if (key.length) out = key.map((e) => ({ tMs: e.timestampMs, label: EVENT_LABEL[e.kind]! }));
    else out = record.reps.map((r) => ({ tMs: r.startMs, label: `Rep ${r.index + 1}` }));
  }
  const seen = new Set<number>();
  return out
    .sort((a, b) => a.tMs - b.tMs)
    .filter((m) => (seen.has(m.tMs) ? false : (seen.add(m.tMs), true)))
    .slice(0, MAX_MOMENTS);
}

export function evaluateGameResult(input: EvaluateGameResultInput): GameResultView {
  const { definition: def, record, score } = input;
  const headline = valueFor(def.headline, record, score);
  // Without the beat, rhythm values are never shown, even if a stale value exists.
  const noBeat = def.capture.needsBeats && !input.beatsSource;
  const guard = (v: GameResultValue): GameResultValue =>
    noBeat && v.settle === "rhythm" ? { ...v, value: null, display: "–", status: "unavailable", reason: "Needs the beat on the recording's sound.", estimate: false, evidenceMs: [] } : v;
  const head = guard(headline);
  const metrics = def.metrics.map((s) => guard(valueFor(s, record, score)));
  const checks = captureChecks(def, record, input.beatsSource);
  return {
    version: GAME_RESULTS_VERSION,
    key: def.key,
    game: def.game,
    rules: def.rules,
    rank: def.rank,
    tier: tierFor(def, head),
    headline: head,
    metrics,
    settle: settleFor(def, head, checks, record),
    capture: { met: checks.every((c) => c.ok !== false), checks, rules: def.capture.rules },
    moments: momentsFor(head, record),
    reference: {
      measurementProfile: record?.profileId ?? "–",
      measurementVersion: record?.profileVersion ?? "–",
      scoringProfile: score?.scoringProfileId ?? null,
      scoringVersion: score ? `${score.scoringVersion} / ${score.scoringProfileVersion}` : null,
      rulesVersion: GAME_RESULTS_VERSION,
      sampleRateHz: record?.source.sampleRateHz ?? 0,
      view: record?.source.view ?? "unknown",
      confidence: score ? { score: score.confidence.score, level: score.confidence.level } : null,
      beats: input.beatsSource ?? null,
    },
    notes: def.notes,
  };
}
