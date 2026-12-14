/**
 * Builders for each report format. Every value comes from the inputs: a stored
 * assessment re-measured from its saved pose samples by a named engine version, stored
 * grades, stored Arena attempts and stored coach reviews. When something isn't in the
 * inputs, the block says it's unavailable; nothing is estimated to fill a gap.
 */

import type { MeasurementRecord, MetricValue } from "@/lib/measurement/types";
import { assessCorrection } from "@/lib/scoring-v2/modes";
import { SCORING_PROFILES_BY_ID } from "@/lib/scoring-v2/profiles";
import { EVIDENCE_RANK } from "@/lib/scoring-v2/score";
import type { BenchmarkResult, CriterionResult, ScoreInputs, V2ScoreResult } from "@/lib/scoring-v2/types";
import { buildHud, HUD_MODE_LABELS, type HudInput, type HudMode } from "@/lib/vision/hud";
import { deviations as buildDeviations, EVENT_LABELS, type Deviation } from "@/lib/vision/record-layers";
import { criterionStatus, type VisionStatus } from "@/lib/vision/status";
import type { GhostDeviation } from "@/lib/ghost/compare";
import { summarizeReactAttempt, type ReactRoundOutcome } from "@/lib/arena/react-game";
import { DRILL_REVIEWED_NOTE, DRILL_REVIEW_NOTE, drillsForCriterion } from "./drills";
import {
  REPORT_FORMAT_LABELS,
  REPORT_SCHEMA_VERSION,
  type ReportBlock,
  type ReportChartPoint,
  type ReportFact,
  type ReportFrameSlot,
  type ReportHeader,
  type ReportModel,
  type ReportSection,
  type ReportTableRow,
  type ReportTone,
} from "./types";

// ── Shared inputs ──────────────────────────────────────────────────────────

/** One stored assessment, re-measured on the device from its saved pose samples. */
export interface StoredAssessment {
  repId: string;
  capturedAt: string | null;
  /** Human name of the movement or challenge. */
  movementLabel: string;
  record: MeasurementRecord | null;
  score: V2ScoreResult | null;
}

export type ResultProvenance = "automated" | "coach_reviewed" | "insufficient_data";

export interface ReviewInput {
  provenance: ResultProvenance;
  requiresReview: boolean;
  /** Shown only when the caller opted in; coach notes are never added automatically. */
  coachNote?: string | null;
}

export interface GhostReportInput {
  provenanceText: string;
  largest: ReadonlyArray<GhostDeviation | null>;
  timing?: ReadonlyArray<{ label: string; athleteMs: number; referenceMs: number; diffMs: number; uncertaintyMs: number }>;
}

export interface AssessmentReportInput {
  format: "athlete_one_page" | "coach_breakdown" | "trials_benchmark";
  generatedAt: string;
  athleteName: string;
  mode: HudMode;
  objective?: string | null;
  current: StoredAssessment;
  /** The relevant earlier attempt (same scoring profile), when one was loaded. */
  previous?: StoredAssessment | null;
  /** Earlier comparable attempts for personal records (Athletic Trials). */
  earlier?: readonly StoredAssessment[];
  scoreInputs?: ScoreInputs;
  hudExtras?: Omit<HudInput, "mode" | "tMs" | "record" | "score" | "deviations">;
  ghost?: GhostReportInput | null;
  review: ReviewInput;
  /** Where the measurement came from, e.g. the stored-samples provenance line. */
  sourceNote: string;
}

// ── Formatting ─────────────────────────────────────────────────────────────

const UNIT_TEXT: Record<string, string> = { bl: "body lengths", bl_per_s: "body lengths/s", m: "m", m_per_s: "m/s", hz: "Hz", steps_per_s: "steps/s", ratio: "", count: "" };

export function fmtValue(v: number | null | undefined, unit: string | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "–";
  switch (unit) {
    case "deg":
      return `${Math.round(v)}°`;
    case "s":
      return `${v.toFixed(2)} s`;
    case "ms":
      return `${Math.round(v)} ms`;
    case "percent":
      return `${Math.round(v)}%`;
    case "count":
      return `${Math.round(v)}`;
    default: {
      const t = UNIT_TEXT[unit ?? ""] ?? unit ?? "";
      const n = Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2);
      return t ? `${n} ${t}` : n;
    }
  }
}

const toneOf = (s: VisionStatus): ReportTone => s;

function dateOnly(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "";
}

const msText = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

// ── Header and status ──────────────────────────────────────────────────────

const STATUS: Record<V2ScoreResult["status"], { label: string; tone: ReportTone }> = {
  scored: { label: "Scored", tone: "within" },
  review: { label: "Provisional: awaiting coach review", tone: "attention" },
  withheld: { label: "Score withheld", tone: "unavailable" },
  measurements_only: { label: "Measurements only", tone: "neutral" },
};

function scoreHeader(score: V2ScoreResult | null): ReportHeader["score"] {
  if (!score) return { value: null, outOf: 100, text: "No movement score: no pose samples could be measured for this attempt." };
  switch (score.status) {
    case "scored":
      return { value: score.overall, outOf: 100, text: "Movement-specific score" };
    case "review":
      return { value: score.overall, outOf: 100, text: "Provisional until a coach reviews it" };
    case "withheld":
      return { value: null, outOf: 100, text: score.withheldReason ? `Withheld: ${score.withheldReason}` : "Withheld: a required check couldn't be measured." };
    case "measurements_only":
      return { value: null, outOf: 100, text: "This movement has no evidence-supported grade. Measurements are reported instead." };
  }
}

function confidenceHeader(score: V2ScoreResult | null): ReportHeader["confidence"] {
  if (!score) return { label: "Not available", score: null, tone: "unavailable" };
  const c = score.confidence;
  return { label: `${c.level[0].toUpperCase()}${c.level.slice(1)} (${Math.round(c.score)}/100)`, score: c.score, tone: c.level === "high" ? "within" : c.level === "medium" ? "attention" : "outside" };
}

function reviewStatus(review: ReviewInput, score: V2ScoreResult | null): ReportModel["reviewStatus"] {
  const note = review.coachNote?.trim() ? review.coachNote.trim() : null;
  if (review.provenance === "coach_reviewed") return { label: "Reviewed by a coach", tone: "within", note };
  if (review.provenance === "insufficient_data") return { label: "Not enough data to review", tone: "unavailable", note };
  if (review.requiresReview || score?.status === "review") return { label: "Awaiting coach review", tone: "attention", note };
  return { label: "Automated; not reviewed by a coach", tone: "neutral", note };
}

/** The name printed on a report. An email address is never printed, even if a profile stored one as the name. */
export function reportName(name: string | null | undefined): string {
  const n = (name ?? "").trim();
  if (!n || n.includes("@")) return "Athlete";
  return n;
}

function header(input: { format: ReportModel["format"]; athleteName: string; assessedAt: string | null; movement: string; mode: HudMode; objective?: string | null; score: V2ScoreResult | null }): ReportHeader {
  const st = input.score ? STATUS[input.score.status] : { label: "Not assessed", tone: "unavailable" as ReportTone };
  return {
    formatLabel: REPORT_FORMAT_LABELS[input.format],
    athleteName: reportName(input.athleteName),
    assessedAt: input.assessedAt,
    movement: input.movement,
    modeLabel: HUD_MODE_LABELS[input.mode],
    objective: input.objective ?? null,
    status: st,
    score: scoreHeader(input.score),
    confidence: confidenceHeader(input.score),
  };
}

// ── Evidence blocks ────────────────────────────────────────────────────────

function repLevelCriteria(score: V2ScoreResult | null): CriterionResult[] {
  if (!score) return [];
  const profile = SCORING_PROFILES_BY_ID.get(score.scoringProfileId);
  return score.criteria.filter((c) => profile?.criteria.find((p) => p.id === c.criterionId)?.level === "rep");
}

function metricOf(record: MeasurementRecord, repIdx: number, metricId: string): MetricValue | undefined {
  return record.reps[repIdx]?.metrics.find((m) => m.metricId === metricId);
}

const STATUS_MARK: Record<VisionStatus, string> = { within: "", attention: " (near)", outside: " (off)", unavailable: " (low conf.)" };

/** Rep-by-rep (cyclic) or phase-by-phase (single action) table from the record. */
export function metricTable(record: MeasurementRecord | null, score: V2ScoreResult | null, inputs: ScoreInputs = {}, opts: { maxColumns?: number; maxRows?: number; showStart?: boolean } = {}): Extract<ReportBlock, { kind: "table" }> {
  const base = { kind: "table" as const, id: "metrics" };
  if (!record) return { ...base, title: "Measurements", columns: [], rows: [], empty: "No pose samples were saved with this attempt, so nothing could be measured." };
  const maxCols = opts.maxColumns ?? 4;
  const crit = repLevelCriteria(score);
  const profile = score ? SCORING_PROFILES_BY_ID.get(score.scoringProfileId) : undefined;
  const devs = buildDeviations(record, score, inputs);
  const devAt = (criterionId: string, rep: number) => devs.find((d) => d.criterionId === criterionId && d.repNumber === rep);

  if (record.reps.length > 0) {
    const metricIds: Array<{ id: string; label: string; criterionId: string | null }> = [];
    for (const c of crit) {
      const def = profile?.criteria.find((p) => p.id === c.criterionId);
      if (def && !metricIds.some((m) => m.id === def.metricId)) metricIds.push({ id: def.metricId, label: c.label, criterionId: c.criterionId });
    }
    // Fill remaining columns with measured rep metrics the scoring doesn't grade.
    for (const m of record.reps[0].metrics) {
      if (metricIds.length >= maxCols) break;
      if (!metricIds.some((x) => x.id === m.metricId) && record.reps.some((_, i) => metricOf(record, i, m.metricId)?.status === "measured")) {
        metricIds.push({ id: m.metricId, label: m.label, criterionId: null });
      }
    }
    const cols = metricIds.slice(0, maxCols);
    const allRows: ReportTableRow[] = record.reps.map((rep, i) => {
      let worst: ReportTone = "neutral";
      const cells = cols.map((col) => {
        const m = metricOf(record, i, col.id);
        if (!m || m.status !== "measured" || m.value == null) return "not measured";
        const d = col.criterionId ? devAt(col.criterionId, i + 1) : undefined;
        if (d && (d.status === "outside" || (d.status === "attention" && worst !== "outside"))) worst = d.status;
        return `${fmtValue(m.value, m.unit)}${d ? STATUS_MARK[d.status] : ""}`;
      });
      return { cells: [`${i + 1}`, ...(opts.showStart === false ? [] : [msText(rep.startMs)]), ...cells], tone: worst };
    });
    const maxRows = opts.maxRows ?? allRows.length;
    return {
      ...base,
      title: record.reps.length > 1 ? "Rep by rep" : "Phase by phase",
      columns: ["Rep", ...(opts.showStart === false ? [] : ["Starts"]), ...cols.map((c) => c.label)],
      rows: allRows.slice(0, maxRows),
      moreRows: Math.max(0, allRows.length - maxRows),
      note: "(off) = outside the target by more than the measurement tolerance; (near) = within it.",
    };
  }

  // No reps: list the detected events and the attempt metrics, in time order.
  const rows: ReportTableRow[] = [
    ...record.events.map((e) => ({ t: e.timestampMs, row: { cells: [EVENT_LABELS[e.kind] ?? e.kind, msText(e.timestampMs), `±${Math.round(e.uncertaintyMs)} ms${e.estimate ? " (estimate)" : ""}`], tone: (e.estimate ? "attention" : "neutral") as ReportTone } })),
  ]
    .sort((a, b) => a.t - b.t)
    .map((x) => x.row);
  const maxRows = opts.maxRows ?? rows.length;
  return {
    ...base,
    title: "Phase by phase",
    columns: ["Event", "Time", "Timing error"],
    rows: rows.slice(0, maxRows),
    moreRows: Math.max(0, rows.length - maxRows),
    empty: "No movement events were detected in this clip.",
  };
}

/** One chart: the primary correction's value per rep, else the first rep criterion, else check scores. */
export function performanceChart(record: MeasurementRecord | null, score: V2ScoreResult | null): Extract<ReportBlock, { kind: "chart" }> {
  const base = { kind: "chart" as const, id: "chart" };
  if (!record || !score) return { ...base, title: "Performance chart", unit: "", series: [], empty: "No chart: nothing was measured for this attempt." };
  const profile = SCORING_PROFILES_BY_ID.get(score.scoringProfileId);
  const ordered = [score.coaching.primaryCorrection?.criterionId, ...repLevelCriteria(score).map((c) => c.criterionId)].filter((x): x is string => !!x);
  if (record.reps.length >= 2) {
    for (const cid of ordered) {
      const def = profile?.criteria.find((p) => p.id === cid);
      if (!def || def.level !== "rep") continue;
      const values = record.reps.map((_, i) => metricOf(record, i, def.metricId));
      if (values.filter((m) => m?.status === "measured" && m.value != null).length < 2) continue;
      const unit = values.find((m) => m)?.unit ?? "";
      const rule = def.rule;
      const threshold = rule.kind === "at_least" || rule.kind === "at_most" ? { value: rule.threshold, label: `Target ${rule.kind === "at_least" ? "≥" : "≤"} ${fmtValue(rule.threshold, unit)}` } : null;
      return {
        ...base,
        title: `${def.label}, each rep`,
        unit,
        series: [{ label: def.label, points: values.map((m, i) => ({ label: `${i + 1}`, value: m?.status === "measured" ? m.value : null })) }],
        threshold,
        note: `${threshold ? `Dashed line: ${threshold.label.toLowerCase()}. ` : ""}Gaps are reps where the value couldn't be measured.`,
      };
    }
  }
  const scored = score.criteria.filter((c) => c.status !== "unavailable" && c.score != null);
  if (!scored.length) return { ...base, title: "Checks scored", unit: "score", series: [], empty: "No check could be scored on this clip, so there's no chart." };
  return {
    ...base,
    title: "Checks scored (0–100)",
    unit: "score",
    series: [{ label: "Score", points: scored.map((c): ReportChartPoint => ({ label: c.label, value: c.score, tone: toneOf(criterionStatus(c)) })) }],
  };
}

/** Up to `max` moments for annotated stills, at least 300 ms apart, most useful first. */
export function pickReportFrames(input: { record: MeasurementRecord | null; score: V2ScoreResult | null; scoreInputs?: ScoreInputs; ghost?: GhostReportInput | null; max?: number }): ReportFrameSlot[] {
  const max = Math.max(0, Math.min(3, input.max ?? 3));
  const devs: Deviation[] = buildDeviations(input.record, input.score, input.scoreInputs);
  const primary = input.score?.coaching.primaryCorrection?.criterionId ?? null;
  const candidates: ReportFrameSlot[] = [];
  const rank = (d: Deviation) => (d.criterionId === primary ? 0 : d.status === "outside" ? 1 : d.status === "attention" ? 2 : 4);
  const sorted = [...devs].filter((d) => d.status !== "unavailable").sort((a, b) => rank(a) - rank(b) || a.tMs - b.tMs);
  for (const d of sorted) {
    if (rank(d) >= 4) break;
    candidates.push({ tMs: d.tMs, caption: `${d.repNumber ? `Rep ${d.repNumber}: ` : ""}${d.text}`, tone: toneOf(d.status), source: d.criterionId === primary ? "correction" : "deviation" });
  }
  for (const g of input.ghost?.largest ?? []) {
    if (g) candidates.push({ tMs: g.tMs, caption: `${g.repNumber ? `Rep ${g.repNumber}: ` : ""}${g.label} vs reference`, tone: g.kind === "correction" ? "outside" : "attention", source: "ghost" });
  }
  // Key events, for actions with no graded checks (jumps, starts).
  for (const kind of ["takeoff", "landing", "movement_onset", "stabilized"] as const) {
    const e = input.record?.events.find((x) => x.kind === kind);
    if (e) candidates.push({ tMs: e.timestampMs, caption: `${EVENT_LABELS[kind]} at ${msText(e.timestampMs)}${e.estimate ? " (estimated)" : ""}`, tone: "neutral", source: "event" });
  }
  // A met check is evidence of a strength.
  for (const d of sorted.filter((x) => x.status === "within")) candidates.push({ tMs: d.tMs, caption: `${d.repNumber ? `Rep ${d.repNumber}: ` : ""}${d.text}`, tone: "within", source: "deviation" });
  const out: ReportFrameSlot[] = [];
  for (const c of candidates) {
    if (out.length >= max) break;
    if (out.some((o) => Math.abs(o.tMs - c.tMs) < 300)) continue;
    out.push(c);
  }
  return out.sort((a, b) => a.tMs - b.tMs);
}

const HIDDEN_HUD_LABELS = new Set(["Phase", "Event", "Next beat", "Since first movement", "Ghost", "Score"]);

/** Mode-specific readouts, from the same HUD the video shows, read at the end of the clip. */
/** The HUD writes compact units for an overlay; a printed report spells them out. */
function hudToReportText(v: string): string {
  return v
    .replace(/(\d) deg\b/g, "$1°")
    .replace(/(\d) bl\b/g, "$1 body lengths")
    .replace(/^(\d+) count$/, "$1");
}

function modeFacts(input: AssessmentReportInput): ReportFact[] {
  const { record, score } = input.current;
  const hud = buildHud({ ...(input.hudExtras ?? {}), mode: input.mode, tMs: record?.source.video.durationMs ?? Number.MAX_SAFE_INTEGER, record, score, deviations: [] });
  return hud.lines.filter((l) => !HIDDEN_HUD_LABELS.has(l.label)).map((l) => ({ label: l.label, value: hudToReportText(l.value), tone: l.status ? toneOf(l.status) : "neutral" }));
}

/** The scorer's strengths (checks clearly met, beyond the error band), labelled with their check. */
function strengths(score: V2ScoreResult | null, max = 2): ReportFact[] {
  if (!score) return [];
  const met = score.criteria
    .filter((c) => c.status === "met" && !c.withinErrorBand)
    .sort((a, b) => EVIDENCE_RANK[b.evidenceQuality] - EVIDENCE_RANK[a.evidenceQuality] || b.weight - a.weight);
  return score.coaching.strengths.slice(0, max).map((s, i) => ({ label: met[i]?.label ?? "Strength", value: s, tone: "within" as ReportTone }));
}

function correctionBlock(score: V2ScoreResult | null): Extract<ReportBlock, { kind: "list" }> {
  const pc = score?.coaching.primaryCorrection;
  return {
    kind: "list",
    id: "correction",
    title: "Primary correction",
    items: pc ? [{ label: pc.label, value: pc.explanation, detail: `Cue: ${pc.cue}`, tone: "outside" }] : [],
    empty: !score ? "No correction: nothing was measured." : score.status === "withheld" || score.status === "measurements_only" ? "No correction: the footage can't support one for this movement." : "No correction: every check that could be measured met its target.",
  };
}

function drillBlock(score: V2ScoreResult | null, review: ReviewInput): Extract<ReportBlock, { kind: "drills" }> {
  const pc = score?.coaching.primaryCorrection ?? null;
  const drills = score && (score.status === "scored" || score.status === "review") ? drillsForCriterion(pc?.criterionId) : [];
  return {
    kind: "drills",
    id: "drills",
    title: "Drills for coach review",
    drills,
    reviewNote: review.provenance === "coach_reviewed" ? DRILL_REVIEWED_NOTE : DRILL_REVIEW_NOTE,
    empty: pc ? "Vanta has no drill suggestion for this correction. Ask your coach." : "No drills suggested: there's no correction to work on.",
  };
}

function nextBlock(score: V2ScoreResult | null): Extract<ReportBlock, { kind: "list" }> {
  const items: ReportFact[] = [];
  if (score?.coaching.nextAction) items.push({ label: "Next", value: score.coaching.nextAction });
  for (const r of score?.coaching.recapture ?? []) items.push({ label: "Retake", value: r, tone: "attention" });
  return { kind: "list", id: "next", title: "Next assessment", items: items.slice(0, 3), empty: "Record another attempt from the recommended camera view." };
}

/** Earlier attempt vs this one, for checks scored by the same profile and version. */
export function previousComparison(current: StoredAssessment, previous: StoredAssessment | null | undefined): Extract<ReportBlock, { kind: "table" }> {
  const base = { kind: "table" as const, id: "previous", title: "Compared with your previous attempt", columns: ["Check", "Before", "Now", "Change"] };
  if (!previous) return { ...base, rows: [], empty: "No earlier attempt of this movement from the same camera view was loaded." };
  const a = current.score;
  const b = previous.score;
  if (!a || !b) return { ...base, rows: [], empty: "The earlier attempt couldn't be measured, so it isn't compared." };
  if (a.scoringProfileId !== b.scoringProfileId || a.scoringProfileVersion !== b.scoringProfileVersion || a.scoringVersion !== b.scoringVersion) {
    return { ...base, rows: [], empty: "The earlier attempt was scored with a different profile or version, so it isn't compared." };
  }
  let skipped = 0;
  const rows: ReportTableRow[] = a.criteria.flatMap((c) => {
    const r = assessCorrection(b, a, c.criterionId);
    if (r.before.status === "unavailable" && r.after.status === "unavailable") {
      skipped++;
      return [];
    }
    const snap = (s: typeof r.before) => (s.status === "unavailable" ? "not measured" : `${s.status === "met" ? "met" : "not met"}${s.mean != null ? `, ${fmtValue(s.mean, c.unit)}` : ""}`);
    const change = r.outcome === "improved" ? "Improved" : r.outcome === "regressed" ? "Worse" : r.outcome === "no_change_within_error" ? "No change beyond error" : "Not compared";
    const tone: ReportTone = r.outcome === "improved" ? "within" : r.outcome === "regressed" ? "outside" : r.outcome === "no_change_within_error" ? "attention" : "unavailable";
    return [{ cells: [c.label, snap(r.before), snap(r.after), change], tone }];
  });
  const note = [
    previous.capturedAt ? `Earlier attempt from ${dateOnly(previous.capturedAt)}.` : "The earlier attempt's date wasn't recorded.",
    "Changes inside the measurement tolerance count as no change.",
    skipped ? `${skipped} check${skipped === 1 ? " wasn't" : "s weren't"} measured on either attempt.` : "",
  ].filter(Boolean).join(" ");
  return { ...base, rows, note, empty: a.criteria.length ? "No check was measured on both attempts." : "This movement has no graded checks to compare." };
}

function benchmarkRows(bms: readonly BenchmarkResult[]): ReportTableRow[] {
  return bms.map((b) => ({
    cells: [b.label, b.value == null ? "not measured" : `${fmtValue(b.value, b.unit)}${b.estimate ? " (estimate)" : ""}`, b.value == null ? (b.unavailableDetail ?? b.note ?? "") : (b.note ?? "")],
    tone: b.value == null ? "unavailable" : b.estimate ? "attention" : "neutral",
  }));
}

/** Which direction is better for a benchmark. Metrics without a clear direction get no personal record. */
export const BENCHMARK_BETTER: Readonly<Record<string, "higher" | "lower">> = {
  flight_time_s: "higher",
  jump_height: "higher",
  hip_displacement_500ms: "higher",
  first_step_displacement: "higher",
  approach_speed_peak: "higher",
  hip_horizontal_velocity: "higher",
  rep_count: "higher",
  cycle_count: "higher",
  first_step_duration_s: "lower",
  reaction_time_ms: "lower",
  turn_time_first_s: "lower",
  turn_time_mean_s: "lower",
  deceleration_time_s: "lower",
  rep_duration_cv_pct: "lower",
};

export function personalRecords(current: StoredAssessment, earlier: readonly StoredAssessment[]): Extract<ReportBlock, { kind: "table" }> {
  const base = { kind: "table" as const, id: "records", title: "Comparable personal records", columns: ["Benchmark", "This attempt", "Best earlier", "Record?"] };
  const cur = current.score;
  if (!cur) return { ...base, rows: [], empty: "This attempt couldn't be measured." };
  const comparable = earlier.filter((e) => e.score && e.score.scoringProfileId === cur.scoringProfileId && e.score.scoringProfileVersion === cur.scoringProfileVersion && e.record?.source.view === current.record?.source.view);
  if (!comparable.length) return { ...base, rows: [], empty: "No earlier attempt with the same protocol, version and camera view was loaded." };
  const rows: ReportTableRow[] = [];
  for (const b of cur.benchmarks) {
    const dir = BENCHMARK_BETTER[b.metricId];
    if (!dir) continue;
    const prior = comparable
      .map((e) => e.score!.benchmarks.find((x) => x.metricId === b.metricId))
      .filter((x): x is BenchmarkResult => !!x && x.value != null && !x.estimate)
      .map((x) => x.value!);
    const best = prior.length ? (dir === "higher" ? Math.max(...prior) : Math.min(...prior)) : null;
    if (b.value == null || b.estimate) {
      rows.push({ cells: [b.label, b.value == null ? "not measured" : `${fmtValue(b.value, b.unit)} (estimate)`, best == null ? "–" : fmtValue(best, b.unit), "Not counted"], tone: "unavailable" });
      continue;
    }
    const isPr = best == null ? null : dir === "higher" ? b.value > best : b.value < best;
    rows.push({ cells: [b.label, fmtValue(b.value, b.unit), best == null ? "–" : fmtValue(best, b.unit), isPr == null ? "First measured" : isPr ? "New best" : "Best stands"], tone: isPr ? "within" : "neutral" });
  }
  return { ...base, rows, note: `Compared with ${comparable.length} earlier attempt${comparable.length === 1 ? "" : "s"} measured the same way. Estimates never count as records.`, empty: "This protocol has no benchmark with a defined better direction." };
}

function protocolFacts(record: MeasurementRecord | null, score: V2ScoreResult | null): ReportFact[] {
  if (!record) return [{ label: "Protocol", value: "Not measured", tone: "unavailable" }];
  return [
    { label: "Protocol", value: `${record.profileId} v${record.profileVersion}` },
    { label: "Camera view", value: record.source.view === "unknown" ? "Not recorded" : record.source.view, tone: record.source.view === "unknown" ? "attention" : "neutral" },
    { label: "Pose samples", value: `${record.source.framesUsed} used at ~${Math.round(record.source.sampleRateHz)} per second` },
    { label: "Distance scale", value: record.calibration.status === "calibrated" ? "Calibrated" : record.calibration.status === "approximate" ? "Approximate" : "Not calibrated; distances in body lengths", tone: record.calibration.status === "calibrated" ? "neutral" : "attention" },
    ...(score ? [{ label: "Scoring", value: `${score.scoringVersion} · ${score.scoringProfileId}@${score.scoringProfileVersion}` }] : []),
  ];
}

function provenanceLines(input: { record: MeasurementRecord | null; score: V2ScoreResult | null; sourceNote: string; ghost?: GhostReportInput | null }): string[] {
  const out: string[] = [input.sourceNote];
  const r = input.record;
  if (r) out.push(`Measurement ${r.engineVersion} (schema ${r.schemaVersion}), profile ${r.profileId}@${r.profileVersion}; pose model ${r.source.provider.model} ${r.source.provider.modelVersion}.`);
  if (input.score) out.push(`Scoring ${input.score.scoringVersion}, profile ${input.score.scoringProfileId}@${input.score.scoringProfileVersion}.`);
  if (input.ghost) out.push(`Reference: ${input.ghost.provenanceText}`);
  out.push(`Report ${REPORT_SCHEMA_VERSION}.`);
  return out;
}

function limitationLines(record: MeasurementRecord | null, score: V2ScoreResult | null, extra: readonly string[] = []): string[] {
  const out = new Set<string>();
  if (!record) out.add("No pose samples were saved with this attempt, so no movement measurement is shown.");
  if (record && record.source.view === "unknown") out.add("The camera view wasn't recorded, so view-specific checks may be unavailable.");
  if (record && record.calibration.status !== "calibrated") out.add("Distances aren't calibrated to metres; they're shown in body lengths or not at all.");
  for (const a of record?.abstentions ?? []) out.add(a.detail);
  const unavailable = score?.criteria.filter((c) => c.status === "unavailable") ?? [];
  if (unavailable.length) out.add(`Not measured on this clip: ${unavailable.map((c) => c.label).join(", ")}.`);
  for (const r of score?.confidence.reasons ?? []) out.add(r);
  if (score?.notInferred.length) out.add(`Not inferred from this video: ${score.notInferred.map((n) => n.charAt(0).toLowerCase() + n.slice(1)).join("; ")}.`);
  for (const e of extra) out.add(e);
  out.add("This report describes movement on video. It isn't a medical assessment and doesn't diagnose injury or predict injury risk.");
  return [...out];
}

// ── Formats ────────────────────────────────────────────────────────────────

/** One-page athlete report, coach breakdown, or Athletic Trials benchmark report for one stored attempt. */
export function buildAssessmentReport(input: AssessmentReportInput): ReportModel {
  const { record, score } = input.current;
  const onePage = input.format === "athlete_one_page";
  const frames = pickReportFrames({ record, score, scoreInputs: input.scoreInputs, ghost: input.ghost, max: 3 });
  const framesBlock: ReportBlock = {
    kind: "frames",
    id: "frames",
    title: "Key moments",
    frames,
    empty: record ? "No moment in this clip had a judged check or detected event to show." : "No frames: the clip has no pose samples to annotate.",
    note: "Stills from your clip with Vanta's overlay, captured on this device.",
  };
  const facts = modeFacts(input);
  const summary: ReportSection = { zone: "summary", blocks: facts.length ? [{ kind: "facts", id: "mode", title: `${HUD_MODE_LABELS[input.mode]} readout`, facts: onePage ? facts.slice(0, 6) : facts }] : [] };

  const evidence: ReportSection = { zone: "evidence", blocks: [] };
  const coaching: ReportSection = { zone: "coaching", blocks: [] };
  const detail: ReportSection = { zone: "detail", blocks: [] };

  if (input.format === "trials_benchmark") {
    evidence.blocks.push({ kind: "table", id: "benchmarks", title: "Validated benchmarks", columns: ["Benchmark", "Value", "Note"], rows: benchmarkRows(score?.benchmarks ?? []), empty: "This protocol has no benchmarks, or none could be measured.", note: "Values that need timing gates, jump mats or force plates are shown as not measured." });
    evidence.blocks.push({ kind: "facts", id: "protocol", title: "Protocol details", facts: protocolFacts(record, score), span: "half" });
    evidence.blocks.push({ ...framesBlock, span: "half" });
    evidence.blocks.push(personalRecords(input.current, input.earlier ?? []));
    evidence.blocks.push(previousComparison(input.current, input.previous));
    coaching.blocks.push({ ...correctionBlock(score), span: "half" }, { ...nextBlock(score), span: "half" });
  } else if (onePage) {
    // Readout beside the previous-attempt comparison, table beside chart, then frames.
    const prev = previousComparison(input.current, input.previous);
    if (summary.blocks[0]) summary.blocks[0] = { ...summary.blocks[0], span: "half" };
    summary.blocks.push({ ...prev, columns: ["Check", "Before", "Now", "Change"], span: summary.blocks.length ? "half" : "full" });
    evidence.blocks.push({ ...metricTable(record, score, input.scoreInputs, { maxColumns: 3, maxRows: 6, showStart: false }), span: "half" });
    evidence.blocks.push({ ...performanceChart(record, score), span: "half" });
    evidence.blocks.push(framesBlock);
  } else {
    evidence.blocks.push(metricTable(record, score, input.scoreInputs, { maxColumns: 6 }));
    evidence.blocks.push(performanceChart(record, score));
    evidence.blocks.push(framesBlock);
    evidence.blocks.push(previousComparison(input.current, input.previous));
  }
  if (input.format !== "trials_benchmark") {
    coaching.blocks.push({ kind: "list", id: "strengths", title: "Verified strengths", items: strengths(score, 2), empty: "No strength is claimed: no check was clearly met on this clip.", span: "half" });
    coaching.blocks.push({ ...correctionBlock(score), span: "half" });
    coaching.blocks.push({ ...drillBlock(score, input.review), span: "half" });
    coaching.blocks.push({ ...nextBlock(score), span: "half" });
  }

  if (input.format === "coach_breakdown") {
    detail.blocks.push({
      kind: "table",
      id: "criteria",
      title: "Every check",
      columns: ["Check", "Result", "Values", "Confidence", "Evidence"],
      rows: (score?.criteria ?? []).map((c) => ({
        cells: [
          c.label,
          c.status === "unavailable" ? `not measured${c.unavailableReason ? ` (${c.unavailableReason.replace(/_/g, " ")})` : ""}` : `${c.status === "met" ? "met" : "not met"}${c.score != null ? ` · ${Math.round(c.score)}/100` : ""}${c.withinErrorBand ? ", near" : ""}`,
          c.values.length ? c.values.map((v) => fmtValue(v, c.unit)).join(", ") : "–",
          `${Math.round(c.confidence * 100)}%`,
          c.evidenceQuality.replace(/_/g, " "),
        ],
        tone: toneOf(criterionStatus(c)),
      })),
      empty: "This movement has no graded checks.",
    });
    if (score?.benchmarks.length) detail.blocks.push({ kind: "table", id: "benchmarks", title: "Measurements", columns: ["Measurement", "Value", "Note"], rows: benchmarkRows(score.benchmarks) });
    const devs = buildDeviations(record, score, input.scoreInputs);
    detail.blocks.push({
      kind: "table",
      id: "moments",
      title: "Judged moments",
      columns: ["Time", "Rep", "Reading"],
      rows: devs.map((d) => ({ cells: [msText(d.tMs), d.repNumber ? `${d.repNumber}` : "–", d.text], tone: toneOf(d.status) })),
      empty: "No value was judged at a single moment.",
    });
    if (input.ghost) {
      const g = input.ghost.largest.filter((x): x is GhostDeviation => !!x);
      detail.blocks.push({
        kind: "table",
        id: "ghost",
        title: "Ghost comparison",
        columns: ["Time", "Where", "Difference"],
        rows: g.map((d) => ({ cells: [msText(d.tMs), `${d.repNumber ? `Rep ${d.repNumber}, ` : ""}${d.anchorLabel.toLowerCase()}`, d.explanation], tone: d.kind === "correction" ? "outside" : "attention" })),
        note: input.ghost.provenanceText,
        empty: "No joint angle differed from the reference by more than the tolerance.",
      });
      if (input.ghost.timing?.length) {
        detail.blocks.push({
          kind: "table",
          id: "ghost-timing",
          title: "Timing against the reference",
          columns: ["Span", "You", "Reference", "Difference"],
          rows: input.ghost.timing.map((r) => ({ cells: [r.label, msText(r.athleteMs), msText(r.referenceMs), Math.abs(r.diffMs) <= r.uncertaintyMs ? "within timing error" : `${r.diffMs > 0 ? "+" : ""}${(r.diffMs / 1000).toFixed(2)} s`] })),
        });
      }
    }
    detail.blocks.push({ kind: "facts", id: "protocol", title: "Capture and versions", facts: protocolFacts(record, score) });
  }

  const review = reviewStatus(input.review, score);
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    format: input.format,
    generatedAt: input.generatedAt,
    header: header({ format: input.format, athleteName: input.athleteName, assessedAt: input.current.capturedAt, movement: input.current.movementLabel, mode: input.mode, objective: input.objective, score }),
    sections: [summary, evidence, coaching, detail].filter((s) => s.blocks.length),
    limitations: limitationLines(record, score, input.mode === "react" ? ["React is timed by the phone's game clock; no camera skeleton is used."] : []),
    reviewStatus: review,
    provenance: provenanceLines({ record, score, sourceNote: input.sourceNote, ghost: input.ghost }),
    onePage,
  };
}

// ── Before and after (Vanta Trials) ────────────────────────────────────────

export interface BeforeAfterInput {
  generatedAt: string;
  athleteName: string;
  mode: HudMode;
  before: StoredAssessment;
  after: StoredAssessment;
  /** The correction being retried; defaults to the before attempt's primary correction. */
  criterionId?: string | null;
  scoreInputs?: ScoreInputs;
  review: ReviewInput;
  sourceNote: string;
}

/** The scorer's correction detail gives bare numbers; put the check's unit on them. */
function detailWithUnits(detail: string, unit: string | null): string {
  if (!unit) return detail;
  return detail
    .replace(/^(Moved|Changed by) (\d+(?:\.\d+)?)/, (_m, verb: string, n: string) => `${verb} ${fmtValue(Number(n), unit)}`)
    .replace(/±(\d+(?:\.\d+)?)/, (_m, n: string) => `±${fmtValue(Number(n), unit)}`);
}

export function buildBeforeAfterReport(input: BeforeAfterInput): ReportModel {
  const { before, after } = input;
  const criterionId = input.criterionId ?? before.score?.coaching.primaryCorrection?.criterionId ?? null;
  const focus: ReportBlock =
    !criterionId || !before.score || !after.score
      ? { kind: "text", id: "focus", title: "Correction", body: !criterionId ? "No correction was assigned on the earlier attempt, so there's nothing to judge before and after." : "One of the attempts couldn't be measured, so the correction can't be judged.", tone: "unavailable" }
      : (() => {
          const a = assessCorrection(before.score!, after.score!, criterionId);
          const label = after.score!.criteria.find((c) => c.criterionId === criterionId)?.label ?? criterionId;
          const tone: ReportTone = a.outcome === "improved" ? "within" : a.outcome === "regressed" ? "outside" : a.outcome === "no_change_within_error" ? "attention" : "unavailable";
          const unit = after.score!.criteria.find((c) => c.criterionId === criterionId)?.unit ?? null;
          const snap = (s: typeof a.before) => (s.status === "unavailable" ? "not measured" : `${s.status === "met" ? "met" : "not met"}${s.mean != null ? ` (${fmtValue(s.mean, unit)})` : ""}`);
          return {
            kind: "facts" as const,
            id: "focus",
            title: `Correction: ${label}`,
            facts: [
              { label: "Before", value: snap(a.before), tone: a.before.status === "met" ? "within" : a.before.status === "not_met" ? "outside" : "unavailable" },
              { label: "After", value: snap(a.after), tone: a.after.status === "met" ? "within" : a.after.status === "not_met" ? "outside" : "unavailable" },
              { label: "Result", value: detailWithUnits(a.detail, unit), tone },
            ],
          };
        })();
  const frames = pickReportFrames({ record: after.record, score: after.score, scoreInputs: input.scoreInputs, max: 3 });
  const sections: ReportSection[] = [
    { zone: "summary", blocks: [focus] },
    {
      zone: "evidence",
      blocks: [
        previousComparison(after, before),
        { kind: "frames", id: "frames", title: "Key moments in the retry", frames, empty: "No judged moment to show in the retry.", note: "Stills from the retry with Vanta's overlay, captured on this device." },
        { ...performanceChart(after.record, after.score), span: "half" },
        { ...nextBlock(after.score), span: "half" },
      ],
    },
  ];
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    format: "before_after",
    generatedAt: input.generatedAt,
    header: header({ format: "before_after", athleteName: input.athleteName, assessedAt: after.capturedAt, movement: after.movementLabel, mode: input.mode, objective: "Correction retry", score: after.score }),
    sections,
    limitations: limitationLines(after.record, after.score, [
      before.capturedAt ? `Before: attempt from ${dateOnly(before.capturedAt)}. After: attempt from ${dateOnly(after.capturedAt)}.` : "The earlier attempt's date wasn't recorded.",
      "A change smaller than the measurement tolerance is reported as no change.",
    ]),
    reviewStatus: reviewStatus(input.review, after.score),
    provenance: provenanceLines({ record: after.record, score: after.score, sourceNote: input.sourceNote }),
    onePage: false,
  };
}

// ── Weekly progress ────────────────────────────────────────────────────────

/** A stored, graded rep as listed in history or the coach workspace. */
export interface WeeklyRep {
  athleteId: string;
  athleteName: string;
  capturedAt: string;
  movementLabel: string;
  /** Scores are only compared within the same method (analysis source) and movement. */
  methodKey: string;
  /** The stored grade, after any coach override; null when the rep wasn't graded. */
  score: number | null;
  review: "coach_reviewed" | "awaiting_review" | "automated";
  confidence: "high" | "medium" | "low" | null;
}

export interface WeeklyInput {
  generatedAt: string;
  /** The last day of the week, inclusive (YYYY-MM-DD, the viewer's calendar). */
  weekEnding: string;
  /** Athlete name, or the team name for a team report. */
  title: string;
  team: boolean;
  reps: readonly WeeklyRep[];
  /** Whether the grades passed in already carry coach overrides (Coach OS) or are the saved automated grades (athlete history). */
  gradeBasis?: "after_override" | "saved_automated";
}

const DAY_MS = 86_400_000;

function mean(xs: readonly number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

export function buildWeeklyProgressReport(input: WeeklyInput): ReportModel {
  const end = Date.parse(`${input.weekEnding}T23:59:59.999Z`);
  const start = end - 7 * DAY_MS + 1;
  const prevStart = start - 7 * DAY_MS;
  const inWeek = input.reps.filter((r) => {
    const t = Date.parse(r.capturedAt);
    return t >= start && t <= end;
  });
  const inPrev = input.reps.filter((r) => {
    const t = Date.parse(r.capturedAt);
    return t >= prevStart && t < start;
  });
  const key = (r: WeeklyRep) => `${input.team ? r.athleteId + "|" : ""}${r.movementLabel}|${r.methodKey}`;
  const groups = new Map<string, { label: string; week: WeeklyRep[]; prev: WeeklyRep[] }>();
  for (const r of inWeek) {
    const k = key(r);
    if (!groups.has(k)) groups.set(k, { label: input.team ? `${reportName(r.athleteName)}: ${r.movementLabel}` : r.movementLabel, week: [], prev: [] });
    groups.get(k)!.week.push(r);
  }
  for (const r of inPrev) groups.get(key(r))?.prev.push(r);

  const rows: ReportTableRow[] = [...groups.values()]
    .sort((a, b) => b.week.length - a.week.length || a.label.localeCompare(b.label))
    .map((g) => {
      const graded = g.week.filter((r) => r.score != null).map((r) => r.score!);
      const prevGraded = g.prev.filter((r) => r.score != null).map((r) => r.score!);
      const m = mean(graded);
      const pm = mean(prevGraded);
      const delta = m != null && pm != null ? m - pm : null;
      return {
        cells: [
          g.label,
          `${g.week.length}`,
          `${graded.length}`,
          m == null ? "–" : `${Math.round(m)}`,
          graded.length ? `${Math.round(Math.max(...graded))}` : "–",
          delta == null ? (prevGraded.length ? "–" : "no earlier week") : `${delta >= 0 ? "+" : ""}${Math.round(delta)}`,
        ],
        tone: delta == null ? "neutral" : delta > 0 ? "within" : delta < 0 ? "attention" : "neutral",
      };
    });

  const allGraded = inWeek.filter((r) => r.score != null);
  const reviewed = inWeek.filter((r) => r.review === "coach_reviewed").length;
  const awaiting = inWeek.filter((r) => r.review === "awaiting_review").length;
  const lowConf = inWeek.filter((r) => r.confidence === "low").length;
  const days = new Set(inWeek.map((r) => r.capturedAt.slice(0, 10))).size;

  // One chart: daily mean of the most-practised movement, so methods aren't mixed.
  const top = [...groups.values()].sort((a, b) => b.week.filter((r) => r.score != null).length - a.week.filter((r) => r.score != null).length)[0];
  const chartPoints: ReportChartPoint[] = [];
  if (top) {
    for (let d = 0; d < 7; d++) {
      const dayStart = start + d * DAY_MS;
      const dayIso = new Date(dayStart).toISOString().slice(0, 10);
      const vals = top.week.filter((r) => r.score != null && r.capturedAt.slice(0, 10) === dayIso).map((r) => r.score!);
      chartPoints.push({ label: dayIso.slice(5), value: vals.length ? Math.round(mean(vals)!) : null });
    }
  }

  const startIso = new Date(start).toISOString().slice(0, 10);
  const sections: ReportSection[] = [
    {
      zone: "summary",
      blocks: [
        {
          kind: "facts",
          id: "week",
          title: "This week",
          facts: [
            { label: "Reps recorded", value: `${inWeek.length}` },
            { label: "Graded", value: `${allGraded.length}`, tone: allGraded.length ? "neutral" : "unavailable" },
            { label: "Training days", value: `${days}` },
            { label: "Coach reviewed", value: `${reviewed}` },
            { label: "Awaiting review", value: `${awaiting}`, tone: awaiting ? "attention" : "neutral" },
            { label: "Low confidence", value: `${lowConf}`, tone: lowConf ? "attention" : "neutral" },
          ],
        },
      ],
    },
    {
      zone: "evidence",
      blocks: [
        { kind: "table", id: "movements", title: input.team ? "By athlete and movement" : "By movement", columns: [input.team ? "Athlete: movement" : "Movement", "Reps", "Graded", "Average", "Best", "vs last week"], rows, empty: "No reps were recorded this week." },
        top
          ? { kind: "chart", id: "chart", title: `${top.label}: daily average score`, unit: "score", series: [{ label: "Average", points: chartPoints }], note: "Days with no graded rep are left blank." }
          : { kind: "chart", id: "chart", title: "Daily average score", unit: "score", series: [], empty: "No graded reps this week, so there's no chart." },
      ],
    },
  ];
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    format: "weekly_progress",
    generatedAt: input.generatedAt,
    header: {
      formatLabel: REPORT_FORMAT_LABELS.weekly_progress,
      athleteName: reportName(input.title),
      assessedAt: new Date(end).toISOString(),
      periodText: `${startIso} to ${input.weekEnding}`,
      movement: input.team ? "Team" : `${groups.size} movement${groups.size === 1 ? "" : "s"}`,
      modeLabel: "Training history",
      objective: null,
      status: inWeek.length ? { label: `${inWeek.length} reps this week`, tone: "neutral" } : { label: "No reps this week", tone: "unavailable" },
      score: { value: null, outOf: 100, text: "Weekly reports compare stored grades by movement; they don't combine movements into one score." },
      confidence: { label: lowConf ? `${lowConf} low-confidence rep${lowConf === 1 ? "" : "s"}` : "No low-confidence reps", score: null, tone: lowConf ? "attention" : "neutral" },
    },
    sections,
    limitations: [
      input.gradeBasis === "saved_automated"
        ? "Averages use the automated grade saved with each rep; a coach's later change to a grade isn't reflected here. Ungraded, processing and failed reps are counted but not averaged."
        : "Averages use the grade stored with each rep (after any coach override). Ungraded, processing and failed reps are counted but not averaged.",
      "Scores are only compared within the same movement and analysis method; nothing is mixed across methods.",
      "Vanta V2 measurements aren't stored yet, so they aren't part of weekly reports.",
      ...(awaiting ? ["Reps awaiting coach review are provisional."] : []),
      "This report describes training on video. It isn't a medical assessment.",
    ],
    reviewStatus: awaiting ? { label: `${awaiting} rep${awaiting === 1 ? "" : "s"} awaiting coach review`, tone: "attention", note: null } : { label: reviewed ? "Graded reps reviewed or automated" : "Automated grades", tone: "neutral", note: null },
    provenance: [`Stored grades from ${startIso} to ${input.weekEnding} (UTC days).`, `Report ${REPORT_SCHEMA_VERSION}.`],
    onePage: false,
  };
}

// ── Arena attempt summary ──────────────────────────────────────────────────

export interface ArenaSummaryInput {
  generatedAt: string;
  athleteName: string;
  gameName: string;
  challengeName: string;
  optionLabel: string | null;
  createdAt: string | null;
  score: number | null;
  displayScore: string;
  prStatus: "new_pr" | "tied_pr" | "first" | "below_pr" | string;
  previousBest: number | null;
  measurementLabel: string;
  measurementClass: string;
  scoringVersion: string | null;
  rulesVersion: string | null;
  comparableKey: string;
  medianMs: number | null;
  techniqueScore: number | null;
  reactRounds: readonly ReactRoundOutcome[] | null;
  limitations: readonly string[];
  safetyCopy: string;
}

const PR_TEXT: Record<string, string> = { new_pr: "New personal best", tied_pr: "Tied personal best", first: "First score", below_pr: "Personal best still stands" };

export function buildArenaSummaryReport(input: ArenaSummaryInput): ReportModel {
  const isReact = input.reactRounds != null;
  const blocks: ReportBlock[] = [];
  if (input.reactRounds) {
    const s = summarizeReactAttempt(input.reactRounds);
    blocks.push({
      kind: "facts",
      id: "react",
      title: "React",
      facts: [
        { label: "Valid rounds", value: `${s.validCount} of ${input.reactRounds.length}` },
        { label: "Median reaction", value: s.medianMs == null ? "Not enough valid rounds" : `${s.medianMs} ms`, tone: s.medianMs == null ? "unavailable" : "neutral" },
        { label: "False starts", value: `${s.falseStarts}`, tone: s.falseStarts ? "attention" : "neutral" },
      ],
    });
    blocks.push({
      kind: "table",
      id: "rounds",
      title: "Round by round",
      columns: ["Round", "Light after", "Result"],
      rows: input.reactRounds.map((r, i) => ({ cells: [`${i + 1}`, msText(r.delayMs), r.status === "valid" ? `${Math.round(r.reactionMs)} ms` : "False start"], tone: r.status === "valid" ? "neutral" : "outside" })),
    });
    blocks.push({ kind: "chart", id: "chart", title: "Reaction time per round", unit: "ms", series: [{ label: "Reaction", points: input.reactRounds.map((r, i) => ({ label: `${i + 1}`, value: r.status === "valid" ? r.reactionMs : null, tone: r.status === "valid" ? "neutral" : "outside" })) }], note: "False starts are left blank." });
  } else if (input.medianMs != null) {
    blocks.push({ kind: "facts", id: "react", title: "React", facts: [{ label: "Median reaction", value: `${input.medianMs} ms` }, { label: "Rounds", value: "Round detail wasn't stored with this attempt", tone: "unavailable" }] });
  }
  blocks.push({
    kind: "facts",
    id: "attempt",
    title: "Attempt",
    facts: [
      { label: "Score", value: input.score == null ? "No score" : input.displayScore, tone: input.score == null ? "unavailable" : "neutral" },
      { label: "Personal best", value: PR_TEXT[input.prStatus] ?? "No score", tone: input.prStatus === "new_pr" ? "within" : "neutral" },
      { label: "Previous best score", value: input.previousBest == null ? "None" : `${Math.round(input.previousBest)}/100` },
      ...(input.techniqueScore != null ? [{ label: "Technique", value: `${Math.round(input.techniqueScore)}/100` }] : []),
      { label: "Measured by", value: input.measurementLabel, tone: input.measurementClass === "unavailable" ? "unavailable" : "neutral" },
    ],
  });
  blocks.push({
    kind: "facts",
    id: "versions",
    title: "Rules",
    facts: [
      { label: "Scoring", value: input.scoringVersion ?? "Not recorded", tone: input.scoringVersion ? "neutral" : "unavailable" },
      { label: "Rules", value: input.rulesVersion ?? "Not recorded", tone: input.rulesVersion ? "neutral" : "unavailable" },
      { label: "Compared with", value: "Your attempts with the same game, option and versions" },
    ],
  });
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    format: "arena_summary",
    generatedAt: input.generatedAt,
    header: {
      formatLabel: REPORT_FORMAT_LABELS.arena_summary,
      athleteName: reportName(input.athleteName),
      assessedAt: input.createdAt,
      movement: `${input.gameName}${input.optionLabel ? ` · ${input.optionLabel}` : ""}`,
      modeLabel: "Arena",
      objective: input.challengeName,
      status: input.score == null ? { label: "No score", tone: "unavailable" } : { label: PR_TEXT[input.prStatus] ?? "Scored", tone: input.prStatus === "new_pr" ? "within" : "neutral" },
      score: { value: input.score == null ? null : Math.round(input.score), outOf: 100, text: input.score == null ? "This attempt has no valid score." : `Arena score ${input.displayScore}` },
      confidence: { label: input.measurementLabel, score: null, tone: input.measurementClass === "unavailable" ? "unavailable" : "neutral" },
    },
    sections: [{ zone: "evidence", blocks }],
    limitations: [
      ...input.limitations,
      ...(input.safetyCopy ? [`Safety: ${input.safetyCopy}`] : []),
      ...(isReact ? ["React is timed by the phone's game clock. Screen and touch delays vary by device, so times are compared only with your own attempts on the same rules."] : []),
      "Arena scores are game results. They aren't a medical or fitness assessment.",
    ],
    reviewStatus: { label: "Game result; not reviewed by a coach", tone: "neutral", note: null },
    provenance: [`Stored Arena attempt; comparable key ${input.comparableKey}.`, `Report ${REPORT_SCHEMA_VERSION}.`],
    onePage: true,
  };
}
