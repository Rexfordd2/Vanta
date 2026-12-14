/**
 * Vanta V2 Phase 7: the athlete's movement history, computed on demand from their stored
 * attempts (re-measured from saved pose samples). It is versioned but not stored: keeping
 * it server-side waits on the founder's decision, and a proposed migration is filed under
 * docs/migrations-proposed.
 *
 * Attempts are grouped by scoring profile and camera view, because only those are
 * comparable. A recurring deviation is a check missed on at least two attempts and on at
 * least half the attempts where it was measured. It is a video observation, never a
 * diagnosis.
 */

import { BENCHMARK_BETTER } from "@/lib/reports/build";
import { drillsForCriterion } from "@/lib/reports/drills";
import type { ReportDrill } from "@/lib/reports/types";
import { judgeCorrection, NOT_A_DIAGNOSIS, PROGRESSION_VERSION, type ComparableAttempt, type CorrectionVerdict } from "./compare";

export const MOVEMENT_HISTORY_VERSION = "vanta.movement-history.v1.0" as const;

export interface HistoryAttempt extends ComparableAttempt {
  movementLabel: string;
  retryOfRepId?: string | null;
}

export interface HistoryAnnotation {
  repId: string;
  author: "coach" | "athlete";
  text: string;
  at: string | null;
}

export interface HistoryAssignment {
  criterionId: string;
  cue: string | null;
  by: "coach" | "scoring";
  at: string | null;
}

export interface RecurringItem {
  criterionId: string;
  label: string;
  /** Attempts where it was measured. */
  measuredIn: number;
  /** Attempts where it was met (strength) or missed (deviation). */
  count: number;
  lastSeen: string | null;
}

export interface RetryOutcome {
  beforeRepId: string;
  afterRepId: string;
  criterionId: string;
  label: string;
  outcome: CorrectionVerdict["outcome"];
  detail: string;
}

export interface BenchmarkBest {
  metricId: string;
  label: string;
  value: number;
  unit: string | null;
  repId: string;
  capturedAt: string | null;
}

export interface MovementHistoryGroup {
  key: string;
  scoringProfileId: string;
  scoringProfileVersion: string;
  view: string;
  movementLabel: string;
  assessments: Array<{ repId: string; capturedAt: string | null; status: string; overall: number | null; confidence: string; withheldReason: string | null }>;
  strengths: RecurringItem[];
  recurringDeviations: RecurringItem[];
  assignedCues: Array<{ cue: string; criterionId: string; times: number; lastAssigned: string | null; by: "coach" | "scoring" }>;
  coachAnnotations: HistoryAnnotation[];
  drills: ReportDrill[];
  retryOutcomes: RetryOutcome[];
  benchmarks: BenchmarkBest[];
  evidenceQuality: { attempts: number; graded: number; withheld: number; review: number; meanConfidence: number | null; frameRatesHz: number[] };
  currentPriorities: Array<{ criterionId: string; label: string; why: string }>;
}

export interface MovementHistory {
  version: typeof MOVEMENT_HISTORY_VERSION;
  progressionVersion: typeof PROGRESSION_VERSION;
  generatedAt: string;
  /** Always true: nothing here is saved. */
  computed: true;
  groups: MovementHistoryGroup[];
  /** Attempts left out, with why. */
  excluded: Array<{ repId: string; reason: string }>;
  note: string;
}

const byTime = (a: { capturedAt: string | null }, b: { capturedAt: string | null }) => (a.capturedAt ?? "").localeCompare(b.capturedAt ?? "");

export function buildMovementHistory(input: {
  attempts: readonly HistoryAttempt[];
  annotations?: readonly HistoryAnnotation[];
  assignments?: ReadonlyArray<HistoryAssignment & { repId: string }>;
  generatedAt: string;
}): MovementHistory {
  const excluded: MovementHistory["excluded"] = [];
  const groups = new Map<string, HistoryAttempt[]>();
  for (const a of input.attempts) {
    if (!a.record || !a.score) {
      excluded.push({ repId: a.repId, reason: "Couldn't be re-measured from its saved pose samples." });
      continue;
    }
    const key = `${a.score.scoringProfileId}|${a.score.scoringProfileVersion}|${a.record.source.view}`;
    const g = groups.get(key) ?? [];
    g.push(a);
    groups.set(key, g);
  }
  const out: MovementHistoryGroup[] = [];
  for (const [key, list] of groups) {
    const xs = [...list].sort(byTime);
    const latest = xs[xs.length - 1]!;
    const ids = new Set(xs.map((x) => x.repId));

    // Strengths and recurring deviations.
    const tally = new Map<string, { label: string; measured: number; met: number; missed: number; lastMet: string | null; lastMissed: string | null }>();
    for (const x of xs) {
      for (const c of x.score!.criteria) {
        if (c.status === "unavailable") continue;
        const t = tally.get(c.criterionId) ?? { label: c.label, measured: 0, met: 0, missed: 0, lastMet: null, lastMissed: null };
        t.measured++;
        if (c.status === "met" && !c.withinErrorBand) {
          t.met++;
          t.lastMet = x.capturedAt;
        }
        if (c.status === "not_met") {
          t.missed++;
          t.lastMissed = x.capturedAt;
        }
        tally.set(c.criterionId, t);
      }
    }
    const strengths: RecurringItem[] = [];
    const recurring: RecurringItem[] = [];
    for (const [id, t] of tally) {
      if (t.measured >= 2 && t.met / t.measured >= 0.6) strengths.push({ criterionId: id, label: t.label, measuredIn: t.measured, count: t.met, lastSeen: t.lastMet });
      if (t.missed >= 2 && t.missed / t.measured >= 0.5) recurring.push({ criterionId: id, label: t.label, measuredIn: t.measured, count: t.missed, lastSeen: t.lastMissed });
    }
    recurring.sort((a, b) => b.count - a.count || (b.lastSeen ?? "").localeCompare(a.lastSeen ?? ""));
    strengths.sort((a, b) => b.count - a.count);

    // Cues: the scorer's primary correction on each attempt, plus any assignments given.
    const cues = new Map<string, MovementHistoryGroup["assignedCues"][number]>();
    const addCue = (criterionId: string, cue: string | null, at: string | null, by: "coach" | "scoring") => {
      if (!cue) return;
      const k = `${by}|${criterionId}|${cue}`;
      const e = cues.get(k) ?? { cue, criterionId, times: 0, lastAssigned: null, by };
      e.times++;
      if ((at ?? "") > (e.lastAssigned ?? "")) e.lastAssigned = at;
      cues.set(k, e);
    };
    for (const x of xs) {
      const pc = x.score!.coaching.primaryCorrection;
      if (pc) addCue(pc.criterionId, pc.cue, x.capturedAt, "scoring");
    }
    for (const a of input.assignments ?? []) if (ids.has(a.repId)) addCue(a.criterionId, a.cue, a.at, a.by);

    // Retry outcomes: each attempt against the one it retried, else the one before it.
    const retryOutcomes: RetryOutcome[] = [];
    for (let i = 1; i < xs.length; i++) {
      const after = xs[i]!;
      const before = (after.retryOfRepId && xs.find((y) => y.repId === after.retryOfRepId)) || xs[i - 1]!;
      const pc = before.score!.coaching.primaryCorrection;
      if (!pc) continue;
      const v = judgeCorrection(before, after, pc.criterionId);
      retryOutcomes.push({ beforeRepId: before.repId, afterRepId: after.repId, criterionId: pc.criterionId, label: pc.label, outcome: v.outcome, detail: v.detail });
    }

    // Best measured (not estimated) benchmark values.
    const best = new Map<string, BenchmarkBest>();
    for (const x of xs) {
      for (const b of x.score!.benchmarks) {
        const dir = BENCHMARK_BETTER[b.metricId];
        if (!dir || b.value == null || b.estimate) continue;
        const cur = best.get(b.metricId);
        if (!cur || (dir === "higher" ? b.value > cur.value : b.value < cur.value)) best.set(b.metricId, { metricId: b.metricId, label: b.label, value: b.value, unit: b.unit, repId: x.repId, capturedAt: x.capturedAt });
      }
    }



    const confs = xs.map((x) => x.score!.confidence.score).filter((c) => Number.isFinite(c));
    const priorities: MovementHistoryGroup["currentPriorities"] = [];
    const lpc = latest.score!.coaching.primaryCorrection;
    if (lpc) priorities.push({ criterionId: lpc.criterionId, label: lpc.label, why: "The main correction on the latest attempt." });
    for (const r of recurring) if (!priorities.some((p) => p.criterionId === r.criterionId)) priorities.push({ criterionId: r.criterionId, label: r.label, why: `Missed on ${r.count} of ${r.measuredIn} measured attempts.` });

    out.push({
      key,
      scoringProfileId: latest.score!.scoringProfileId,
      scoringProfileVersion: latest.score!.scoringProfileVersion,
      view: latest.record!.source.view,
      movementLabel: latest.movementLabel,
      assessments: xs.map((x) => ({ repId: x.repId, capturedAt: x.capturedAt, status: x.score!.status, overall: x.score!.overall, confidence: x.score!.confidence.level, withheldReason: x.score!.withheldReason ?? null })),
      strengths,
      recurringDeviations: recurring,
      assignedCues: [...cues.values()].sort((a, b) => (b.lastAssigned ?? "").localeCompare(a.lastAssigned ?? "")),
      coachAnnotations: (input.annotations ?? []).filter((n) => ids.has(n.repId) && n.author === "coach"),
      drills: priorities[0] ? drillsForCriterion(priorities[0].criterionId) : [],
      retryOutcomes,
      benchmarks: [...best.values()],
      evidenceQuality: {
        attempts: xs.length,
        graded: xs.filter((x) => x.score!.status === "scored").length,
        withheld: xs.filter((x) => x.score!.status === "withheld").length,
        review: xs.filter((x) => x.score!.status === "review").length,
        meanConfidence: confs.length ? Math.round((100 * confs.reduce((s, c) => s + c, 0)) / confs.length) / 100 : null,
        frameRatesHz: [...new Set(xs.map((x) => Math.round(x.record!.source.sampleRateHz)))].sort((a, b) => a - b),
      },
      currentPriorities: priorities.slice(0, 3),
    });
  }
  out.sort((a, b) => (b.assessments.at(-1)?.capturedAt ?? "").localeCompare(a.assessments.at(-1)?.capturedAt ?? ""));
  return { version: MOVEMENT_HISTORY_VERSION, progressionVersion: PROGRESSION_VERSION, generatedAt: input.generatedAt, computed: true, groups: out, excluded, note: NOT_A_DIAGNOSIS };
}
