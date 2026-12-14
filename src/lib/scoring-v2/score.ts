/**
 * Score a V2 measurement record against its V2 scoring profile.
 *
 * Rules (frozen with SCORING_V2_VERSION):
 * - A criterion is scored only when its measurement exists at the required confidence,
 *   view and frame rate. Otherwise it is "unavailable" and excluded, never failed.
 * - at_least / at_most: met unless the value misses the threshold by more than the
 *   tolerance (the larger of the criterion's tolerance and the metric's own ± limit).
 * - Rep-level criteria score the percentage of reps that meet the rule.
 * - Objective and overall scores are weighted means of the available criteria.
 * - If every criterion in an essential group is unavailable, the grade is withheld and
 *   the athlete is told what to record differently.
 * - Confidence is reported separately. Low confidence sends a graded result to review.
 */

import { METRICS } from "@/lib/measurement/catalog";
import { PROFILES_BY_ID } from "@/lib/measurement/profiles";
import type { MeasurementRecord, MetricValue } from "@/lib/measurement/types";
import { EVIDENCE_BY_ID } from "./evidence";
import { SCORING_PROFILES_BY_ID } from "./profiles";
import {
  SCORING_V2_VERSION,
  type BenchmarkResult,
  type CoachingOutput,
  type Criterion,
  type CriterionResult,
  type EvidenceQuality,
  type ObjectiveId,
  type ObjectiveResult,
  type ScoreConfidence,
  type ScoreInputs,
  type ScoringProfileV2,
  type V2ScoreResult,
} from "./types";

export const CONFIDENCE_LEVELS = { high: 75, medium: 50 } as const;

export const EVIDENCE_RANK: Record<EvidenceQuality, number> = { validated_tool: 4, research: 3, guideline: 3, athlete_target: 2, game_rule: 1 };

const round1 = (n: number) => Math.round(n * 10) / 10;

function findMetric(record: MeasurementRecord, metricId: string): MetricValue | undefined {
  return record.attemptMetrics.find((m) => m.metricId === metricId);
}

function repMetrics(record: MeasurementRecord, metricId: string): MetricValue[] {
  return record.reps.flatMap((r) => r.metrics.filter((m) => m.metricId === metricId));
}

type Unavailable = Pick<CriterionResult, "unavailableReason" | "unavailableDetail">;

function unavailable(c: Criterion, why: Unavailable, unit: string | null, confidence = 0): CriterionResult {
  return { criterionId: c.id, label: c.label, objective: c.objective, status: "unavailable", score: null, values: [], unit, withinErrorBand: false, confidence, weight: c.weight, evidenceQuality: c.evidenceQuality, ...why };
}

/** Is v acceptable under an at_least / at_most rule, and was it close enough to the line to be uncertain? */
function judge(v: number, kind: "at_least" | "at_most", threshold: number, tol: number): { met: boolean; band: boolean } {
  const miss = kind === "at_least" ? threshold - v : v - threshold;
  return { met: miss <= tol, band: Math.abs(v - threshold) < tol };
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function scoreCriterion(c: Criterion, record: MeasurementRecord, inputs: ScoreInputs): CriterionResult {
  const spec = (METRICS as Record<string, { unit: string; views?: string[] }>)[c.metricId];
  const unit = spec?.unit ?? null;
  if (c.minSampleRateHz && record.source.sampleRateHz < c.minSampleRateHz) {
    return unavailable(c, { unavailableReason: "sample_rate_too_low", unavailableDetail: `Recorded at ${record.source.sampleRateHz} Hz; this check needs ${c.minSampleRateHz} Hz.` }, unit);
  }

  // Gather values.
  let values: MetricValue[];
  if (c.level === "attempt") {
    const m = findMetric(record, c.metricId);
    if (!m) return unavailable(c, { unavailableReason: "not_applicable", unavailableDetail: "This clip's measurement profile doesn't record it." }, unit);
    values = [m];
  } else {
    values = repMetrics(record, c.metricId);
    if (!values.length) {
      const reason = record.abstentions[0]?.reason ?? "event_not_observed";
      return unavailable(c, { unavailableReason: reason, unavailableDetail: record.abstentions[0]?.detail ?? "No complete reps were found." }, unit);
    }
  }
  const measured = values.filter((m) => m.status === "measured" && m.value != null);
  if (!measured.length) {
    const first = values[0]!;
    return unavailable(c, { unavailableReason: first.abstainReason ?? "event_not_observed", unavailableDetail: first.abstainDetail }, unit);
  }
  const usable = measured.filter((m) => m.confidence >= c.minConfidence);
  const meanConf = usable.length ? usable.reduce((a, m) => a + m.confidence, 0) / usable.length : 0;
  if (!usable.length) {
    const best = Math.max(...measured.map((m) => m.confidence));
    return unavailable(c, { unavailableReason: "low_confidence", unavailableDetail: `Landmarks were seen on ${Math.round(best * 100)}% of the frames needed; this check needs ${Math.round(c.minConfidence * 100)}%.` }, unit, best);
  }
  const vals = usable.map((m) => m.value!);
  const base = { criterionId: c.id, label: c.label, objective: c.objective, values: vals.map(round1), unit, confidence: round1(meanConf * 100) / 100, weight: c.weight, evidenceQuality: c.evidenceQuality };

  const rule = c.rule;
  if (rule.kind === "share_percent") {
    const score = Math.max(0, Math.min(100, vals[0]!));
    return { ...base, status: score >= 100 ? "met" : "not_met", score: round1(score), withinErrorBand: false };
  }

  if (rule.kind === "consistency_band") {
    if (vals.length < rule.minReps) return unavailable(c, { unavailableReason: "too_few_reps", unavailableDetail: `${vals.length} reps measured; consistency needs at least ${rule.minReps}.` }, unit, meanConf);
    const med = median(vals);
    const inBand = vals.filter((v) => Math.abs(v - med) <= (med * rule.bandPct) / 100).length;
    const score = (100 * inBand) / vals.length;
    return { ...base, status: inBand === vals.length ? "met" : "not_met", score: round1(score), withinErrorBand: false };
  }

  if (rule.kind === "near_target") {
    const target = inputs.targets?.[rule.target];
    if (target == null || !(target >= 0)) return unavailable(c, { unavailableReason: "input_not_provided", unavailableDetail: "No tempo target was set for this phase." }, unit, meanConf);
    let met = 0;
    let band = false;
    usable.forEach((m) => {
      const tol = Math.max((target * rule.tolerancePct) / 100, m.uncertainty?.plusMinus ?? 0);
      const off = Math.abs(m.value! - target);
      if (off <= tol) met++;
      if (Math.abs(off - tol) < (m.uncertainty?.plusMinus ?? 0)) band = true;
    });
    return { ...base, status: met === usable.length ? "met" : "not_met", score: round1((100 * met) / usable.length), withinErrorBand: band };
  }

  // at_least / at_most
  const threshold = rule.kind === "at_most" && rule.thresholdFromInput && inputs[rule.thresholdFromInput] != null ? inputs[rule.thresholdFromInput]! : rule.threshold;
  let met = 0;
  let band = false;
  usable.forEach((m) => {
    const tol = Math.max(rule.tolerance, m.uncertainty?.plusMinus ?? 0);
    const j = judge(m.value!, rule.kind, threshold, tol);
    if (j.met) met++;
    if (j.band) band = true;
  });
  const score = (100 * met) / usable.length;
  return { ...base, status: met === usable.length ? "met" : "not_met", score: round1(score), withinErrorBand: band };
}

/** One measured value judged against its criterion, with the moment it was measured. */
export interface ValueJudgement {
  criterionId: string;
  label: string;
  /** Index into record.reps for rep-level criteria; null for attempt-level ones. */
  repIndex: number | null;
  metric: MetricValue;
  /** low_confidence: measured, but below the criterion's confidence bar, so not judged. */
  status: "met" | "not_met" | "low_confidence";
  withinErrorBand: boolean;
  threshold: number | null;
  rule: Criterion["rule"]["kind"];
}

/**
 * The same per-value judgements `scoreMeasurement` makes, kept with each value's
 * evidence timestamps so a video overlay can mark the exact moment of each call.
 * Covers at_least, at_most and near_target rules; band and share rules are judged
 * over the whole attempt and have no single moment.
 */
export function judgeValues(record: MeasurementRecord, inputs: ScoreInputs = {}): ValueJudgement[] {
  const profile = SCORING_PROFILES_BY_ID.get(record.profileId);
  if (!profile) return [];
  const out: ValueJudgement[] = [];
  for (const c of profile.criteria) {
    const rule = c.rule;
    if (rule.kind !== "at_least" && rule.kind !== "at_most" && rule.kind !== "near_target") continue;
    if (c.minSampleRateHz && record.source.sampleRateHz < c.minSampleRateHz) continue;
    const entries: Array<{ m: MetricValue; repIndex: number | null }> =
      c.level === "attempt"
        ? (() => {
            const m = findMetric(record, c.metricId);
            return m ? [{ m, repIndex: null }] : [];
          })()
        : record.reps.flatMap((r, i) => r.metrics.filter((m) => m.metricId === c.metricId).map((m) => ({ m, repIndex: i })));
    for (const { m, repIndex } of entries) {
      if (m.status !== "measured" || m.value == null) continue;
      const base = { criterionId: c.id, label: c.label, repIndex, metric: m, rule: rule.kind };
      if (m.confidence < c.minConfidence) {
        out.push({ ...base, status: "low_confidence", withinErrorBand: false, threshold: null });
        continue;
      }
      if (rule.kind === "near_target") {
        const target = inputs.targets?.[rule.target];
        if (target == null || !(target >= 0)) continue;
        const tol = Math.max((target * rule.tolerancePct) / 100, m.uncertainty?.plusMinus ?? 0);
        const off = Math.abs(m.value - target);
        out.push({ ...base, status: off <= tol ? "met" : "not_met", withinErrorBand: Math.abs(off - tol) < (m.uncertainty?.plusMinus ?? 0), threshold: target });
        continue;
      }
      const threshold = rule.kind === "at_most" && rule.thresholdFromInput && inputs[rule.thresholdFromInput] != null ? inputs[rule.thresholdFromInput]! : rule.threshold;
      const tol = Math.max(rule.tolerance, m.uncertainty?.plusMinus ?? 0);
      const j = judge(m.value, rule.kind, threshold, tol);
      out.push({ ...base, status: j.met ? "met" : "not_met", withinErrorBand: j.band, threshold });
    }
  }
  return out;
}

function weightedMean(rs: CriterionResult[]): number | null {
  const scored = rs.filter((r) => r.status !== "unavailable" && r.score != null);
  const w = scored.reduce((a, r) => a + r.weight, 0);
  if (!w) return null;
  return round1(scored.reduce((a, r) => a + r.score! * r.weight, 0) / w);
}

const OBJECTIVE_ORDER: ObjectiveId[] = ["technique", "tempo", "rhythm", "consistency", "velocity"];

function objectives(profile: ScoringProfileV2, results: CriterionResult[]): ObjectiveResult[] {
  const ids = OBJECTIVE_ORDER.filter((o) => o === "velocity" ? profile.notGraded.some((n) => n.startsWith("Velocity")) : profile.criteria.some((c) => c.objective === o));
  return ids.map((id) => {
    const rs = results.filter((r) => r.objective === id);
    const score = weightedMean(rs);
    const scoredCriteria = rs.filter((r) => r.status !== "unavailable").length;
    if (id === "velocity") return { id, score: null, scoredCriteria: 0, unavailableReason: "Needs a validated bar tracker." };
    return score == null ? { id, score: null, scoredCriteria, unavailableReason: rs[0]?.unavailableDetail ?? "Not measured." } : { id, score, scoredCriteria };
  });
}

function benchmarks(profile: ScoringProfileV2, record: MeasurementRecord): BenchmarkResult[] {
  return profile.benchmarks.map((b) => {
    const spec = (METRICS as Record<string, { unit: string; estimate?: boolean }>)[b.metricId];
    const unit = spec?.unit ?? null;
    const lowRate = b.minSampleRateHz != null && record.source.sampleRateHz < b.minSampleRateHz;
    const estimate = Boolean(spec?.estimate) || lowRate;
    const note = [b.note, lowRate ? `Recorded at ${record.source.sampleRateHz} Hz; shown as an estimate.` : null].filter(Boolean).join(" ") || undefined;
    const attempt = findMetric(record, b.metricId);
    const reps = attempt ? [] : repMetrics(record, b.metricId).filter((m) => m.status === "measured" && m.value != null);
    if (attempt?.status === "measured" && attempt.value != null) return { metricId: b.metricId, label: b.label, value: attempt.value, unit, estimate, note };
    if (reps.length) return { metricId: b.metricId, label: b.label, value: round1((reps.reduce((a, m) => a + m.value!, 0) / reps.length) * 1000) / 1000, unit, estimate, note: [note, `Mean of ${reps.length}.`].filter(Boolean).join(" ") };
    return { metricId: b.metricId, label: b.label, value: null, unit, estimate, note, unavailableDetail: attempt?.abstainDetail ?? "Not measured in this clip." };
  });
}

/** What to record next time, from why criteria were unavailable. */
function recaptureAdvice(results: CriterionResult[], profileId: string): string[] {
  const mp = PROFILES_BY_ID.get(profileId);
  const out = new Set<string>();
  for (const r of results) {
    if (r.status !== "unavailable") continue;
    const crit = SCORING_PROFILES_BY_ID.get(profileId)?.criteria.find((c) => c.id === r.criterionId);
    const views = crit ? (METRICS as Record<string, { views?: string[] }>)[crit.metricId]?.views : undefined;
    switch (r.unavailableReason) {
      case "view_not_supported":
        if (views?.includes("frontal") && !views.includes("sagittal")) out.add(`Film from the front to check "${r.label.toLowerCase()}".`);
        else out.add(`Film from the side to check "${r.label.toLowerCase()}".`);
        break;
      case "landmarks_not_visible":
      case "low_confidence":
        out.add("Keep your whole body in frame from head to feet, in good light, with clothing that contrasts with the background.");
        break;
      case "no_still_start":
        out.add("Hold still for a moment before you start, with the camera already recording.");
        break;
      case "too_few_frames":
        out.add("Record the whole movement from start to finish, holding still for a moment before you start.");
        break;
      case "sample_rate_too_low":
        out.add("Record at a higher frame rate (60 fps or more if your phone allows it).");
        break;
      case "too_few_reps":
        out.add("Do at least 3 reps so consistency can be checked.");
        break;
      case "input_not_provided":
        if (r.objective === "tempo") out.add("Set a tempo target before the set to have your tempo scored.");
        else if (r.objective === "rhythm") out.add("Play the beat through Vanta so your reps can be matched to it.");
        break;
      case "event_not_observed":
        out.add(mp ? `Make sure the clip shows: ${mp.startCondition.toLowerCase()} ${mp.endCondition.toLowerCase()}` : "Make sure the clip shows the whole movement.");
        break;
      default:
        break;
    }
  }
  return [...out].slice(0, 3);
}

function coaching(profile: ScoringProfileV2, results: CriterionResult[], status: V2ScoreResult["status"], recapture: string[]): CoachingOutput {
  const byId = new Map(profile.criteria.map((c) => [c.id, c]));
  const strengths = results
    .filter((r) => r.status === "met" && !r.withinErrorBand)
    .sort((a, b) => EVIDENCE_RANK[b.evidenceQuality] - EVIDENCE_RANK[a.evidenceQuality] || b.weight - a.weight)
    .slice(0, 2)
    .map((r) => byId.get(r.criterionId)!.coaching.strength);
  const worst = results
    .filter((r) => r.status === "not_met")
    .sort((a, b) => EVIDENCE_RANK[b.evidenceQuality] - EVIDENCE_RANK[a.evidenceQuality] || b.weight - a.weight || (a.score ?? 0) - (b.score ?? 0))[0];
  const crit = worst ? byId.get(worst.criterionId)! : null;
  const primaryCorrection = crit ? { criterionId: crit.id, label: crit.label, explanation: crit.coaching.correction, cue: crit.coaching.cue } : null;
  let nextAction: string;
  if (status === "withheld") nextAction = recapture[0] ?? "Record the movement again so it can be graded.";
  else if (primaryCorrection) nextAction = `Next set: ${primaryCorrection.cue}`;
  else if (status === "measurements_only") nextAction = recapture[0] ?? "Keep training; this movement is tracked by its measurements rather than a technique grade.";
  else nextAction = "Repeat the set with the same technique, then try adding load or speed.";
  return { strengths, primaryCorrection, nextAction, recapture };
}

function confidence(results: CriterionResult[], profile: ScoringProfileV2, record: MeasurementRecord): ScoreConfidence {
  const reasons: string[] = [];
  const graded = results.filter((r) => profile.overallObjectives.includes(r.objective));
  const pool = graded.length ? graded : results;
  const scored = pool.filter((r) => r.status !== "unavailable");
  const totalW = pool.reduce((a, r) => a + r.weight, 0);
  const scoredW = scored.reduce((a, r) => a + r.weight, 0);
  const coverage = totalW ? scoredW / totalW : 0;
  const meanConf = scored.length ? scored.reduce((a, r) => a + r.confidence, 0) / scored.length : 0;
  let score = pool.length ? 100 * meanConf * (0.5 + 0.5 * coverage) : 0;
  if (coverage < 1 && pool.length) reasons.push(`${pool.length - scored.length} of ${pool.length} checks couldn't be measured.`);
  if (scored.some((r) => r.withinErrorBand)) reasons.push("Some values were within measurement error of the target.");
  if (meanConf && meanConf < 0.8) reasons.push("Some landmarks were hard to see.");
  if (record.source.view === "unknown") {
    score *= 0.9;
    reasons.push("The camera angle wasn't recorded.");
  }
  if (!pool.length) {
    // Measurements only: confidence comes from how well the reported measurements were seen.
    const seen = record.attemptMetrics.filter((m) => m.status === "measured");
    const listed = record.attemptMetrics.length;
    const c = seen.length ? seen.reduce((a, m) => a + m.confidence, 0) / seen.length : 0;
    score = listed ? 100 * c * (0.5 + (0.5 * seen.length) / listed) : 0;
    if (seen.length < listed) reasons.push(`${listed - seen.length} of ${listed} measurements couldn't be taken.`);
  }
  score = Math.round(score);
  return { score, level: score >= CONFIDENCE_LEVELS.high ? "high" : score >= CONFIDENCE_LEVELS.medium ? "medium" : "low", reasons };
}

export class UnknownScoringProfileError extends Error {}

export function scoreMeasurement(record: MeasurementRecord, inputs: ScoreInputs = {}): V2ScoreResult {
  const profile = SCORING_PROFILES_BY_ID.get(record.profileId);
  if (!profile) throw new UnknownScoringProfileError(`No V2 scoring profile for ${record.profileId}`);
  const results = profile.criteria.map((c) => scoreCriterion(c, record, inputs));
  const byId = new Map(results.map((r) => [r.criterionId, r]));
  const objs = objectives(profile, results);
  const recapture = recaptureAdvice(results, profile.id);

  const missingGroup = profile.essential.find((group) => group.every((id) => byId.get(id)?.status === "unavailable"));
  const graded = results.filter((r) => profile.overallObjectives.includes(r.objective));
  const overallRaw = profile.overallObjectives.length ? weightedMean(graded) : null;
  const conf = confidence(results, profile, record);

  let status: V2ScoreResult["status"];
  let withheldReason: string | undefined;
  if (!profile.overallObjectives.length) status = "measurements_only";
  else if (missingGroup) {
    status = "withheld";
    const labels = missingGroup.map((id) => byId.get(id)!.label.toLowerCase());
    withheldReason = `Couldn't measure ${labels.join(" or ")}, which the grade depends on.`;
  } else if (overallRaw == null) {
    status = "withheld";
    withheldReason = "None of the graded checks could be measured.";
  } else status = conf.level === "low" ? "review" : "scored";

  const mp = PROFILES_BY_ID.get(profile.id);
  const notInferred = [...new Set([...(mp?.notInferred ?? []), "Injury risk", "Medical or physiological condition"])];

  return {
    scoringVersion: SCORING_V2_VERSION,
    scoringProfileId: profile.id,
    scoringProfileVersion: profile.version,
    measurementSchemaVersion: record.schemaVersion,
    measurementEngineVersion: record.engineVersion,
    measurementProfileId: record.profileId,
    status,
    overall: status === "withheld" || status === "measurements_only" ? null : overallRaw,
    ...(withheldReason ? { withheldReason } : {}),
    objectives: objs,
    criteria: results,
    benchmarks: benchmarks(profile, record),
    confidence: conf,
    coaching: coaching(profile, results, status, recapture),
    notInferred,
  };
}

/** Sources cited by a profile, for display. */
export function profileSources(profileId: string) {
  const prof = SCORING_PROFILES_BY_ID.get(profileId);
  return (prof?.evidence ?? []).map((id) => EVIDENCE_BY_ID.get(id)).filter(Boolean);
}
