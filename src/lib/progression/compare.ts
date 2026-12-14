/**
 * Vanta V2 Phase 7: did a correction work?
 *
 * Two attempts are compared on one criterion only when the captures are comparable (same
 * measurement profile, scoring profile and version, engine version and camera view) and
 * the criterion was measured on both. A change counts only when it is larger than the
 * measurement uncertainty of the difference. Anything smaller is reported as "within
 * measurement uncertainty", never as progress, even when the target status flipped.
 *
 * Uncertainty of a difference: each attempt's value carries an uncertainty u (the larger of
 * the criterion's pose tolerance and the metric's own ± resolution). The difference of two
 * independent readings carries sqrt(u_before² + u_after²). For share-based criteria (a share
 * of reps) the resolution is one rep: a change must exceed one rep's worth of the share, and
 * two reps' worth when either attempt had a value sitting inside the error band.
 */

import type { MeasurementRecord } from "@/lib/measurement/types";
import { SCORING_PROFILES_BY_ID } from "@/lib/scoring-v2/profiles";
import type { BenchmarkResult, Criterion, CriterionResult, V2ScoreResult } from "@/lib/scoring-v2/types";

export const PROGRESSION_VERSION = "vanta.progression.v1.0" as const;

export const NOT_A_DIAGNOSIS =
  "These are observations from video. A recurring pattern isn't a medical diagnosis, an injury risk or a judgement about the athlete's body.";

/** One stored attempt, re-measured from its saved pose samples. */
export interface ComparableAttempt {
  repId: string;
  capturedAt: string | null;
  record: MeasurementRecord | null;
  score: V2ScoreResult | null;
}

export interface Comparability {
  comparable: boolean;
  /** Why the attempts can't be compared at all. */
  reasons: string[];
  /** Comparable, but something widens the uncertainty or limits the claim. */
  cautions: string[];
}

const MIN_FRAMES_USED_SHARE = 0.6;

export function checkComparable(before: ComparableAttempt, after: ComparableAttempt): Comparability {
  const reasons: string[] = [];
  const cautions: string[] = [];
  const a = after.record;
  const b = before.record;
  if (!a || !b) reasons.push(!b ? "The earlier attempt couldn't be measured." : "This attempt couldn't be measured.");
  if (!after.score || !before.score) reasons.push("One of the attempts has no V2 score.");
  if (a && b) {
    if (a.profileId !== b.profileId) reasons.push("The attempts were measured as different movements.");
    else if (a.profileVersion !== b.profileVersion) reasons.push("The attempts were measured with different profile versions.");
    if (a.engineVersion !== b.engineVersion || a.schemaVersion !== b.schemaVersion) reasons.push("The attempts were measured by different engine versions.");
    if (a.source.view !== b.source.view) reasons.push(`The camera view differs (${b.source.view} before, ${a.source.view} now).`);
    const share = (r: MeasurementRecord) => (r.source.framesAvailable ? r.source.framesUsed / r.source.framesAvailable : 0);
    if (share(a) < MIN_FRAMES_USED_SHARE || share(b) < MIN_FRAMES_USED_SHARE) cautions.push("The body was out of view for a large part of one attempt.");
    const ra = a.source.sampleRateHz;
    const rb = b.source.sampleRateHz;
    if (ra > 0 && rb > 0 && Math.max(ra, rb) / Math.min(ra, rb) > 1.5) cautions.push(`The frame rates differ (${Math.round(rb)} Hz before, ${Math.round(ra)} Hz now), so timing resolution differs.`);
    if (a.calibration.status !== b.calibration.status) cautions.push("Distance calibration differs between the attempts.");
  }
  const sa = after.score;
  const sb = before.score;
  if (sa && sb) {
    if (sa.scoringProfileId !== sb.scoringProfileId) reasons.push("The attempts were scored with different scoring profiles.");
    else if (sa.scoringProfileVersion !== sb.scoringProfileVersion || sa.scoringVersion !== sb.scoringVersion) reasons.push("The attempts were scored with different scoring versions.");
  }
  return { comparable: reasons.length === 0, reasons, cautions };
}

export type CorrectionOutcome =
  /** Now meets the target, and the change is larger than the uncertainty. */
  | "achieved"
  /** Met the target before and still does. */
  | "held"
  /** Moved toward the target beyond the uncertainty, but doesn't meet it yet. */
  | "improved"
  /** Any change is inside the measurement uncertainty: no claim either way. */
  | "within_uncertainty"
  /** Moved away from the target beyond the uncertainty. */
  | "regressed"
  /** The captures can't be compared. */
  | "not_comparable"
  /** The criterion wasn't measured on both attempts. */
  | "not_measured";

export interface CorrectionVerdict {
  version: typeof PROGRESSION_VERSION;
  criterionId: string;
  label: string;
  outcome: CorrectionOutcome;
  before: { status: CriterionResult["status"] | "missing"; value: number | null; score: number | null };
  after: { status: CriterionResult["status"] | "missing"; value: number | null; score: number | null };
  unit: string | null;
  /** Change toward the target (positive = better), in the criterion's unit or share points. */
  change: number | null;
  /** ± uncertainty of that change. */
  uncertainty: number | null;
  /** "value" for threshold rules, "share" for share-of-reps rules. */
  basis: "value" | "share" | null;
  detail: string;
  cautions: string[];
}

const round1 = (x: number) => Math.round(x * 10) / 10;
/** Two decimals: enough for seconds and metres, harmless for degrees. */
const rnd = (x: number) => Math.round(x * 100) / 100;
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** The largest ± resolution the record gives for a metric. */
function metricPlusMinus(record: MeasurementRecord | null, metricId: string): number {
  if (!record) return 0;
  let u = 0;
  for (const m of [...record.attemptMetrics, ...record.reps.flatMap((r) => r.metrics)]) {
    if (m.metricId === metricId && m.status === "measured" && m.uncertainty) u = Math.max(u, m.uncertainty.plusMinus);
  }
  return u;
}

function repCount(record: MeasurementRecord | null, c: Criterion, r: CriterionResult): number {
  if (c.level === "rep") return Math.max(1, r.values.length);
  return Math.max(1, record?.reps.length ?? 1);
}

const snap = (r: CriterionResult | undefined) => ({ status: r ? r.status : ("missing" as const), value: r && r.values.length ? rnd(mean(r.values)!) : null, score: r?.score ?? null });

/**
 * Judge one criterion between two attempts. `comparability` can be passed when it was
 * already computed for the pair.
 */
export function judgeCorrection(before: ComparableAttempt, after: ComparableAttempt, criterionId: string, comparability = checkComparable(before, after)): CorrectionVerdict {
  const b = before.score?.criteria.find((c) => c.criterionId === criterionId);
  const a = after.score?.criteria.find((c) => c.criterionId === criterionId);
  const label = a?.label ?? b?.label ?? criterionId;
  const unit = a?.unit ?? b?.unit ?? null;
  const base = { version: PROGRESSION_VERSION, criterionId, label, before: snap(b), after: snap(a), unit, cautions: comparability.cautions };
  const none = { change: null, uncertainty: null, basis: null } as const;
  if (!comparability.comparable) return { ...base, ...none, outcome: "not_comparable", detail: comparability.reasons.join(" ") };
  if (!a || !b || a.status === "unavailable" || b.status === "unavailable") {
    return { ...base, ...none, outcome: "not_measured", detail: "This check wasn't measured on both attempts, so the correction can't be judged." };
  }
  const crit = SCORING_PROFILES_BY_ID.get(after.score!.scoringProfileId)?.criteria.find((c) => c.id === criterionId);
  if (!crit) return { ...base, ...none, outcome: "not_measured", detail: "This check isn't in the scoring profile." };

  const rule = crit.rule;
  if ((rule.kind === "at_least" || rule.kind === "at_most") && base.before.value != null && base.after.value != null) {
    const ub = Math.max(rule.tolerance, metricPlusMinus(before.record, crit.metricId));
    const ua = Math.max(rule.tolerance, metricPlusMinus(after.record, crit.metricId));
    const band = rnd(Math.sqrt(ub * ub + ua * ua));
    const raw = base.after.value - base.before.value;
    const change = rnd(rule.kind === "at_least" ? raw : -raw);
    const beyond = Math.abs(change) > band;
    const out = { ...base, change, uncertainty: band, basis: "value" as const };
    if (!beyond) {
      if (b.status === "met" && a.status === "met") return { ...out, outcome: "held", detail: `Still meets the target; the change of ${Math.abs(change)} is within ±${band}.` };
      return {
        ...out,
        outcome: "within_uncertainty",
        detail:
          b.status !== a.status
            ? `The result changed from ${b.status === "met" ? "met" : "not met"} to ${a.status === "met" ? "met" : "not met"}, but the change of ${Math.abs(change)} is within the ±${band} measurement uncertainty, so it isn't counted.`
            : `Changed by ${Math.abs(change)}, within the ±${band} measurement uncertainty.`,
      };
    }
    if (change > 0) {
      if (a.status === "met") return { ...out, outcome: b.status === "met" ? "held" : "achieved", detail: `Moved ${change} toward the target, beyond the ±${band} uncertainty${b.status === "met" ? "; it already met the target" : ", and now meets it"}.` };
      return { ...out, outcome: "improved", detail: `Moved ${change} toward the target, beyond the ±${band} uncertainty, but doesn't meet it yet.` };
    }
    return { ...out, outcome: "regressed", detail: `Moved ${Math.abs(change)} away from the target, beyond the ±${band} uncertainty.` };
  }

  // Share of reps (near_target, share_percent, consistency_band).
  const n = Math.min(repCount(before.record, crit, b), repCount(after.record, crit, a));
  const perRep = 100 / n;
  const band = round1((b.withinErrorBand || a.withinErrorBand ? 2 : 1) * perRep);
  const change = round1((a.score ?? 0) - (b.score ?? 0));
  const out = { ...base, change, uncertainty: band, basis: "share" as const };
  if (Math.abs(change) <= band) {
    if (b.status === "met" && a.status === "met") return { ...out, outcome: "held", detail: "Still meets the target." };
    return { ...out, outcome: "within_uncertainty", detail: `${Math.abs(change)} points of the reps changed, which is within one rep's worth of measurement uncertainty (±${band}).` };
  }
  if (change > 0) return { ...out, outcome: a.status === "met" ? (b.status === "met" ? "held" : "achieved") : "improved", detail: `${change} points more of the reps met the target, beyond the ±${band} uncertainty.` };
  return { ...out, outcome: "regressed", detail: `${Math.abs(change)} points fewer of the reps met the target, beyond the ±${band} uncertainty.` };
}

/** Every other criterion measured on both attempts that got worse beyond its uncertainty. */
export function qualityRegressions(before: ComparableAttempt, after: ComparableAttempt, exceptCriterionId: string | null, comparability = checkComparable(before, after)): CorrectionVerdict[] {
  if (!comparability.comparable || !after.score) return [];
  return after.score.criteria
    .filter((c) => c.criterionId !== exceptCriterionId && c.objective === "technique")
    .map((c) => judgeCorrection(before, after, c.criterionId, comparability))
    .filter((v) => v.outcome === "regressed");
}

// ── Benchmarks (Athletic Trials) ──────────────────────────────────────────

export interface BenchmarkComparison {
  metricId: string;
  label: string;
  before: number | null;
  after: number | null;
  unit: string | null;
  change: number | null;
  uncertainty: number | null;
  outcome: "better" | "worse" | "within_uncertainty" | "not_comparable";
  detail: string;
}

/**
 * Compare protocol benchmarks between two attempts. Estimated values (below the method's
 * frame rate, or from estimated contacts) and values without a known direction are never
 * compared.
 */
export function compareBenchmarks(before: ComparableAttempt, after: ComparableAttempt, better: Readonly<Record<string, "higher" | "lower">>, comparability = checkComparable(before, after)): BenchmarkComparison[] {
  const sa = after.score;
  const sb = before.score;
  if (!sa || !sb) return [];
  return sa.benchmarks.map((x: BenchmarkResult) => {
    const y = sb.benchmarks.find((z) => z.metricId === x.metricId);
    const base = { metricId: x.metricId, label: x.label, before: y?.value ?? null, after: x.value, unit: x.unit };
    const nc = (detail: string): BenchmarkComparison => ({ ...base, change: null, uncertainty: null, outcome: "not_comparable", detail });
    if (!comparability.comparable) return nc(comparability.reasons.join(" "));
    if (!y || x.value == null || y.value == null) return nc("Not measured on both attempts.");
    if (x.estimate || y.estimate) return nc("At least one value is an estimate, so it isn't compared.");
    const dir = better[x.metricId];
    if (!dir) return nc("This benchmark has no better direction.");
    const u = Math.sqrt(metricPlusMinus(before.record, x.metricId) ** 2 + metricPlusMinus(after.record, x.metricId) ** 2);
    const raw = x.value - y.value;
    const change = Math.round((dir === "higher" ? raw : -raw) * 1000) / 1000;
    const band = Math.round(u * 1000) / 1000;
    if (u === 0) return { ...base, change, uncertainty: null, outcome: "not_comparable", detail: "The method has no known uncertainty for this value, so a change can't be shown to be real." };
    if (Math.abs(change) <= band) return { ...base, change, uncertainty: band, outcome: "within_uncertainty", detail: `Within the ±${band} measurement uncertainty.` };
    return { ...base, change, uncertainty: band, outcome: change > 0 ? "better" : "worse", detail: `${change > 0 ? "Better" : "Worse"} by ${Math.abs(change)}, beyond the ±${band} uncertainty.` };
  });
}
