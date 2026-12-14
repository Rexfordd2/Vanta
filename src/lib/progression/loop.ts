/**
 * Vanta V2 Phase 7: the correction loop after a valid assessment.
 *
 * Capture → Measure → Evaluate → Explain → Correct → Retry → Compare → Validate → Progress.
 * This module covers the last six steps: it picks the one correction to work on, finds the
 * moments it was seen, offers a drill and a cue, judges the retry against the earlier attempt
 * (see compare.ts) and recommends retry, review, rest, recapture or progression in the way
 * each mode's rules need. It stores nothing.
 */

import { drillsForCriterion, DRILL_REVIEW_NOTE } from "@/lib/reports/drills";
import type { ReportDrill } from "@/lib/reports/types";
import { judgeValues } from "@/lib/scoring-v2/score";
import type { ScoreInputs, V2ScoreResult } from "@/lib/scoring-v2/types";
import { keyTimestamp } from "@/lib/vision/record-layers";
import type { HudMode } from "@/lib/vision/hud";
import { checkComparable, judgeCorrection, PROGRESSION_VERSION, qualityRegressions, type Comparability, type ComparableAttempt, type CorrectionVerdict } from "./compare";

/** The rule set a recommendation follows. */
export type ProgressionMode = "core" | "just-lift" | "apocalyptic" | "athletic-trials" | "arena" | "vanta-trials" | "rhythm" | "coach";

export function progressionModeFor(input: { hudMode: HudMode; viewer?: "athlete" | "coach"; rhythm?: boolean }): ProgressionMode {
  if (input.viewer === "coach") return "coach";
  if (input.rhythm || input.hudMode === "beat-drop") return "rhythm";
  switch (input.hudMode) {
    case "just-lift":
    case "apocalyptic":
    case "athletic-trials":
    case "vanta-trials":
    case "core":
      return input.hudMode;
    default:
      return "arena";
  }
}

export interface CorrectionMoment {
  tMs: number;
  repIndex: number | null;
  value: number;
  threshold: number | null;
  unit: string;
}

export interface CorrectionPlan {
  version: typeof PROGRESSION_VERSION;
  criterionId: string;
  label: string;
  /** Plain coaching language. */
  explanation: string;
  cue: string;
  /** "coach" when a coach assigned it (Vanta Trials), else "scoring". */
  source: "coach" | "scoring";
  /** Where the miss was measured, worst first (at most 5). */
  moments: CorrectionMoment[];
  drills: ReportDrill[];
  drillNote: string;
  retryInstruction: string;
}

export type PlanResult = CorrectionPlan | { available: false; reason: string };

/**
 * Steps 1–6: the highest-priority observable correction. A coach-assigned criterion wins
 * (Vanta Trials); otherwise the scorer's primary correction. Nothing is planned from an
 * attempt whose grade was withheld for capture reasons, or that has no measured miss.
 */
export function planCorrection(current: ComparableAttempt, opts: { assignedCriterionId?: string | null; coachCue?: string | null; scoreInputs?: ScoreInputs } = {}): PlanResult {
  const s = current.score;
  if (!current.record || !s) return { available: false, reason: "This attempt couldn't be measured, so there's no correction to work on." };
  if (opts.assignedCriterionId) {
    const c = s.criteria.find((x) => x.criterionId === opts.assignedCriterionId);
    if (!c) return { available: false, reason: "The assigned check isn't part of this movement's scoring." };
    return build(current, s, c.criterionId, c.label, opts.coachCue ?? null, "coach", opts.scoreInputs);
  }
  if (s.status === "withheld" && s.coaching.recapture.length) return { available: false, reason: `Film it again first: ${s.coaching.recapture[0]}` };
  const pc = s.coaching.primaryCorrection;
  if (!pc) return { available: false, reason: s.status === "measurements_only" ? "This movement has no graded checks, so there's no correction to assign." : "Every graded check met its target, so there's no correction to work on." };
  return build(current, s, pc.criterionId, pc.label, null, "scoring", opts.scoreInputs, pc.explanation, pc.cue);
}

function build(current: ComparableAttempt, s: V2ScoreResult, criterionId: string, label: string, coachCue: string | null, source: "coach" | "scoring", inputs: ScoreInputs | undefined, explanation?: string, cue?: string): CorrectionPlan {
  const misses = judgeValues(current.record!, inputs ?? {})
    .filter((j) => j.criterionId === criterionId && j.status === "not_met" && j.metric.value != null)
    .map((j) => ({ j, t: keyTimestamp(j.metric) }))
    .filter((x): x is { j: (typeof x)["j"]; t: number } => x.t != null)
    .sort((x, y) => (y.j.threshold != null && x.j.threshold != null ? Math.abs(y.j.metric.value! - y.j.threshold) - Math.abs(x.j.metric.value! - x.j.threshold) : 0))
    .slice(0, 5)
    .map(({ j, t }) => ({ tMs: t, repIndex: j.repIndex, value: j.metric.value!, threshold: j.threshold, unit: j.metric.unit }));
  const crit = s.criteria.find((c) => c.criterionId === criterionId);
  const drills = drillsForCriterion(criterionId);
  return {
    version: PROGRESSION_VERSION,
    criterionId,
    label,
    explanation: explanation ?? (crit?.status === "met" ? `Your coach asked you to keep working on "${label}". It met the target on this attempt.` : `Your coach asked you to work on "${label}".`),
    cue: coachCue ?? cue ?? s.coaching.primaryCorrection?.cue ?? label,
    source,
    moments: misses,
    drills,
    drillNote: drills.length ? DRILL_REVIEW_NOTE : "No drill is suggested for this check yet; your coach can add one.",
    retryInstruction: "Film one more attempt from the same spot and camera view, with your whole body in frame, focusing only on this cue.",
  };
}

export type NextAction = "retry" | "review" | "progress" | "rest" | "recapture";

export interface Recommendation {
  version: typeof PROGRESSION_VERSION;
  action: NextAction;
  headline: string;
  reason: string;
  /** Rhythm: the tempo to practise next, when there is a tempo. */
  tempoBpm?: number | null;
  /** Mission or objective progress that isn't counted because quality dropped. */
  notCounted?: string;
  /** Set when a coach's decision replaced the recommendation. */
  coachDecision?: { action: NextAction; note: string | null };
}

export interface LoopInput {
  mode: ProgressionMode;
  current: ComparableAttempt;
  /** The attempt this one retried, or the last comparable one. */
  previous?: ComparableAttempt | null;
  plan: PlanResult;
  /**
   * The check the retry is judged on. Defaults to a coach-assigned target, else the
   * previous attempt's main correction (what the athlete was asked to fix), else this
   * attempt's.
   */
  targetCriterionId?: string | null;
  /** The same correction's verdicts on earlier retries, oldest first (for streaks). */
  earlierVerdicts?: readonly CorrectionVerdict["outcome"][];
  /** Rhythm: the tempo this attempt used. */
  tempoBpm?: number | null;
  /** Apocalyptic: the mission result from the game. */
  mission?: { completed: boolean; previousCompleted?: boolean | null } | null;
  /** Overall quality of the attempts in this session, oldest first, including this one. */
  sessionQuality?: ReadonlyArray<number | null>;
  /** Coach OS: a coach's own decision; it replaces the recommendation and is labelled. */
  coachOverride?: { action: NextAction; note?: string | null } | null;
}

export interface LoopResult {
  version: typeof PROGRESSION_VERSION;
  mode: ProgressionMode;
  plan: PlanResult;
  comparability: Comparability | null;
  verdict: CorrectionVerdict | null;
  /** Other technique checks that got worse beyond their uncertainty. */
  regressions: CorrectionVerdict[];
  recommendation: Recommendation;
  /** What the result must not be read as. */
  limits: string[];
}

const ARENA_NOTE = "Practice comparisons never change a ranked result. Ranked entries keep the game's own rules, measurement class and scoring version.";

const MIN_BPM = 40;
const MAX_BPM = 200;

function rhythmTempo(current: V2ScoreResult | null, tempo: number | null | undefined, outcome: CorrectionVerdict["outcome"] | null): number | null {
  if (!tempo || !current) return null;
  const onBeat = current.objectives.find((o) => o.id === "rhythm")?.score ?? null;
  if (onBeat == null) return tempo;
  if (onBeat < 60) return Math.max(MIN_BPM, tempo - 10);
  if (onBeat >= 85 && (outcome === "held" || outcome === "achieved" || outcome === null)) return Math.min(MAX_BPM, tempo + 5);
  return tempo;
}

/** Three or more attempts this session, each lower than the one before beyond 5 points. */
function decliningQuality(q: ReadonlyArray<number | null> | undefined): boolean {
  const xs = (q ?? []).filter((x): x is number => x != null);
  if (xs.length < 3) return false;
  const last = xs.slice(-3);
  return last[1]! < last[0]! - 5 && last[2]! < last[1]! - 5;
}

function rec(action: NextAction, headline: string, reason: string, extra: Partial<Recommendation> = {}): Recommendation {
  return { version: PROGRESSION_VERSION, action, headline, reason, ...extra };
}

/** Steps 7–10: compare, validate, record the uncertainty and recommend the next step. */
export function runCorrectionLoop(input: LoopInput): LoopResult {
  const { mode, current, previous, plan } = input;
  const s = current.score;
  const planId = "criterionId" in plan ? plan.criterionId : null;
  const criterionId =
    input.targetCriterionId ?? ("criterionId" in plan && plan.source === "coach" ? plan.criterionId : null) ?? previous?.score?.coaching.primaryCorrection?.criterionId ?? planId;
  const comparability = previous ? checkComparable(previous, current) : null;
  const verdict = previous && criterionId && comparability ? judgeCorrection(previous, current, criterionId, comparability) : null;
  const regressions = previous && comparability ? qualityRegressions(previous, current, criterionId, comparability) : [];
  const limits = [
    "A change inside the measurement uncertainty is never counted as improvement.",
    "Attempts are compared only when they were filmed from the same view and measured and scored with the same versions.",
    "These are video observations, not a medical assessment.",
  ];
  if (mode === "arena") limits.push(ARENA_NOTE);

  const out = (recommendation: Recommendation): LoopResult => {
    let r = input.coachOverride ? { ...recommendation, coachDecision: { action: input.coachOverride.action, note: input.coachOverride.note ?? null } } : recommendation;
    if (mode === "rhythm" && r.tempoBpm === undefined && input.tempoBpm) r = { ...r, tempoBpm: rhythmTempo(s ?? null, input.tempoBpm, verdict?.outcome ?? null) };
    return { version: PROGRESSION_VERSION, mode, plan, comparability, verdict, regressions, recommendation: r, limits };
  };

  // Capture and review gates come first, in every mode.
  if (!s || !current.record) return out(rec("recapture", "Film it again", "This attempt couldn't be measured."));
  if (s.status === "withheld") return out(rec("recapture", "Film it again", s.coaching.recapture[0] ?? s.withheldReason ?? "An essential check couldn't be measured."));
  if (mode === "apocalyptic" && decliningQuality(input.sessionQuality)) {
    return out(rec("rest", "Take a break before the next run", "Your movement quality dropped on each of your last attempts. Rest before trying again; pushing on while form fades isn't rewarded."));
  }
  if (s.status === "review" || mode === "coach") {
    const why = s.status === "review" ? "Confidence in this measurement is low, so a coach checks it before it counts." : "The coach decides whether the athlete retries, reviews or moves on.";
    if (mode === "coach") return out(rec("review", "Coach decision", why));
    return out(rec("review", "Waiting for coach review", why));
  }
  const nothingToCorrect = (reason: string) => {
    if (mode === "rhythm") {
      const t = rhythmTempo(s, input.tempoBpm, null);
      return out(rec("progress", t && input.tempoBpm && t > input.tempoBpm ? `Try ${t} BPM next` : "Keep practising at this tempo", reason, { tempoBpm: t }));
    }
    return out(rec(s.status === "measurements_only" ? "retry" : "progress", s.status === "measurements_only" ? "Keep practising" : "Ready to progress", reason));
  };
  if (!previous || !criterionId) {
    if ("available" in plan) return nothingToCorrect(plan.reason);
    return out(rec("retry", "Retry with one cue", `${plan.cue} ${plan.retryInstruction}`));
  }
  if (!comparability!.comparable) return out(rec("recapture", "Film the retry the same way", `${comparability!.reasons.join(" ")} Film the retry from the same view so the two can be compared.`));
  const drills = "criterionId" in plan && plan.criterionId === criterionId ? plan.drills : drillsForCriterion(criterionId);

  const o = verdict!.outcome;
  const streak = [...(input.earlierVerdicts ?? []), o].reverse().findIndex((x) => x !== "within_uncertainty");
  const flat = streak === -1 ? (input.earlierVerdicts?.length ?? 0) + 1 : streak;
  const qualityNote = regressions.length ? `${regressions.map((r) => r.label).join(", ")} got worse beyond the measurement uncertainty.` : null;

  if (o === "not_measured") return out(rec("recapture", "Film the retry so this check is visible", verdict!.detail));

  if (o === "achieved" || o === "held") {
    if (qualityNote && (mode === "just-lift" || mode === "apocalyptic" || mode === "vanta-trials")) {
      return out(
        rec(mode === "vanta-trials" ? "review" : "retry", "Correction made, but another check slipped", `${verdict!.detail} ${qualityNote}`, {
          notCounted: mode === "apocalyptic" ? "Mission progress isn't counted as an improvement while movement quality is lower." : mode === "just-lift" ? "Objective progress isn't counted while a quality check is worse." : undefined,
        })
      );
    }
    switch (mode) {
      case "vanta-trials":
        return out(rec("progress", "Correction target met", `${verdict!.detail} Your coach can confirm it and set the next target.`));
      case "just-lift":
        return out(rec("progress", "Ready for a harder set", `${verdict!.detail} Raise the challenge on your chosen objective a little while keeping the technique checks met.`));
      case "apocalyptic":
        return out(rec("progress", "Ready for the next mission level", `${verdict!.detail}${input.mission && !input.mission.completed ? " Finish the mission at this level before moving up." : ""}`));
      case "athletic-trials":
        return out(rec("progress", "Retest on the same protocol", `${verdict!.detail} Benchmarks are compared only on the same protocol and camera setup.`));
      case "arena":
        return out(rec("progress", "Technique held", `${verdict!.detail} ${ARENA_NOTE}`));
      case "rhythm": {
        const t = rhythmTempo(s, input.tempoBpm, o);
        return out(rec("progress", t && input.tempoBpm && t > input.tempoBpm ? `Try ${t} BPM next` : "Keep this tempo", verdict!.detail, { tempoBpm: t }));
      }
      default:
        return out(rec("progress", "Correction made", verdict!.detail));
    }
  }
  if (o === "improved") {
    const t = mode === "rhythm" ? rhythmTempo(s, input.tempoBpm, o) : undefined;
    return out(rec("retry", "Getting closer: retry with the same cue", `${verdict!.detail}${qualityNote ? ` ${qualityNote}` : ""}`, t !== undefined ? { tempoBpm: t } : {}));
  }
  if (o === "regressed") {
    if (mode === "apocalyptic") return out(rec("rest", "Rest, then retry", `${verdict!.detail} Take a break before the next run.`));
    return out(rec(mode === "vanta-trials" ? "review" : "retry", mode === "vanta-trials" ? "Show your coach" : "Slow it down and retry", `${verdict!.detail} ${drills.length ? `Try "${drills[0]!.name}" first.` : "Try it slower, focusing only on the cue."}`));
  }
  // Within uncertainty.
  if (flat >= 3) return out(rec("review", "No measurable change yet", `Three retries in a row stayed within measurement uncertainty. A coach can check the cue, or try ${drills[0] ? `"${drills[0].name}"` : "a slower version"}.`));
  const t = mode === "rhythm" ? rhythmTempo(s, input.tempoBpm, o) : undefined;
  return out(rec("retry", "No measurable change yet", `${verdict!.detail} Retry with the same cue.`, t !== undefined ? { tempoBpm: t } : {}));
}
