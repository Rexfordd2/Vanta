/**
 * Mode-specific V2 results and Arena drafts.
 *
 * Each mode gets the shape its game needs, built only from the V2 score. Nothing here
 * invents speed, strength, power, reaction or endurance values: a value that wasn't
 * measured by a validated method is shown as not measured.
 */

import type { ArenaResultDraft } from "@/lib/arena/result-validity";
import { ARENA_RULES_VERSION, type ArenaMeasurementClass } from "@/lib/arena/types";
import { SCORING_PROFILES_BY_ID } from "./profiles";
import { SCORING_V2_VERSION, type BenchmarkResult, type ObjectiveId, type ScoreInputs, type V2ScoreResult } from "./types";

const objectiveScore = (r: V2ScoreResult, id: ObjectiveId) => r.objectives.find((o) => o.id === id)?.score ?? null;

export const GAME_MECHANICS_NOTE = "Mission results are game mechanics. They don't predict real survival, fitness or physiology.";
export const BENCHMARK_NOTE = "Protocol measurements from video. Values that need timing gates, jump mats or force plates are shown as not measured.";

export interface CoreView {
  mode: "core";
  status: V2ScoreResult["status"];
  score: number | null;
  confidence: V2ScoreResult["confidence"];
  biggestLeak: string | null;
  primaryCue: string | null;
  nextAction: string;
}

export interface JustLiftView {
  mode: "just-lift";
  status: V2ScoreResult["status"];
  technique: number | null;
  tempo: number | null;
  rhythm: number | null;
  consistency: number | null;
  /** Always null until a validated bar tracker exists. */
  velocity: null;
  velocityNote: string;
  confidence: V2ScoreResult["confidence"];
}

export interface ApocalypticView {
  mode: "apocalyptic-training";
  missionCompletion: { completed: boolean | null; objectivesMet: number | null; objectivesTotal: number | null };
  movementQuality: number | null;
  consistency: number | null;
  /** Share of difficulty objectives met, from the game; null if the game didn't report them. */
  difficultyObjectives: number | null;
  note: typeof GAME_MECHANICS_NOTE;
  confidence: V2ScoreResult["confidence"];
}

export interface AthleticTrialsView {
  mode: "athletic-trials";
  benchmarks: BenchmarkResult[];
  technique: number | null;
  note: typeof BENCHMARK_NOTE;
  confidence: V2ScoreResult["confidence"];
}

export type ModeView = CoreView | JustLiftView | ApocalypticView | AthleticTrialsView;

export function buildModeView(result: V2ScoreResult, mode: ModeView["mode"], inputs: ScoreInputs = {}): ModeView {
  switch (mode) {
    case "core":
      return {
        mode,
        status: result.status,
        score: result.overall,
        confidence: result.confidence,
        biggestLeak: result.coaching.primaryCorrection?.explanation ?? null,
        primaryCue: result.coaching.primaryCorrection?.cue ?? null,
        nextAction: result.coaching.nextAction,
      };
    case "just-lift":
      return {
        mode,
        status: result.status,
        technique: objectiveScore(result, "technique"),
        tempo: objectiveScore(result, "tempo"),
        rhythm: objectiveScore(result, "rhythm"),
        consistency: objectiveScore(result, "consistency"),
        velocity: null,
        velocityNote: "Bar speed needs a validated bar tracker; it isn't estimated from the body.",
        confidence: result.confidence,
      };
    case "apocalyptic-training": {
      const m = inputs.mission;
      const difficulty = m?.objectivesTotal ? Math.round((100 * (m.objectivesMet ?? 0)) / m.objectivesTotal) : null;
      return {
        mode,
        missionCompletion: { completed: m?.completed ?? null, objectivesMet: m?.objectivesMet ?? null, objectivesTotal: m?.objectivesTotal ?? null },
        movementQuality: result.status === "scored" || result.status === "review" ? result.overall : null,
        consistency: objectiveScore(result, "consistency"),
        difficultyObjectives: difficulty,
        note: GAME_MECHANICS_NOTE,
        confidence: result.confidence,
      };
    }
    case "athletic-trials":
      return {
        mode,
        benchmarks: result.benchmarks,
        technique: result.status === "scored" || result.status === "review" ? result.overall : null,
        note: BENCHMARK_NOTE,
        confidence: result.confidence,
      };
  }
}

// ── Vanta Trials: did the assigned correction improve? ─────────────────────

export interface CorrectionAssessment {
  criterionId: string;
  outcome: "improved" | "no_change_within_error" | "regressed" | "not_measured";
  before: { status: string; score: number | null; mean: number | null };
  after: { status: string; score: number | null; mean: number | null };
  detail: string;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/**
 * Compare two attempts on the criterion the athlete was told to work on. A change smaller
 * than the criterion's measurement tolerance is reported as no change, never as progress.
 */
export function assessCorrection(before: V2ScoreResult, after: V2ScoreResult, criterionId: string): CorrectionAssessment {
  const b = before.criteria.find((c) => c.criterionId === criterionId);
  const a = after.criteria.find((c) => c.criterionId === criterionId);
  const snap = (c: typeof a) => ({ status: c?.status ?? "unavailable", score: c?.score ?? null, mean: c && c.values.length ? Math.round(mean(c.values)! * 10) / 10 : null });
  const base = { criterionId, before: snap(b), after: snap(a) };
  if (!a || !b || a.status === "unavailable" || b.status === "unavailable") {
    return { ...base, outcome: "not_measured", detail: "This check couldn't be measured on both attempts, so progress can't be judged." };
  }
  if (before.scoringProfileVersion !== after.scoringProfileVersion || before.scoringVersion !== after.scoringVersion) {
    return { ...base, outcome: "not_measured", detail: "The attempts were scored with different versions, so they aren't compared." };
  }
  if (b.status === "not_met" && a.status === "met") return { ...base, outcome: "improved", detail: "The correction now meets the target." };
  if (b.status === "met" && a.status === "not_met") return { ...base, outcome: "regressed", detail: "This check met the target before and doesn't now." };

  const crit = SCORING_PROFILES_BY_ID.get(after.scoringProfileId)?.criteria.find((c) => c.id === criterionId);
  const rule = crit?.rule;
  if (rule && (rule.kind === "at_least" || rule.kind === "at_most") && base.before.mean != null && base.after.mean != null) {
    const delta = rule.kind === "at_least" ? base.after.mean - base.before.mean : base.before.mean - base.after.mean;
    if (Math.abs(delta) <= rule.tolerance) return { ...base, outcome: "no_change_within_error", detail: `Changed by ${Math.abs(delta).toFixed(1)}, within the ±${rule.tolerance} measurement tolerance.` };
    return { ...base, outcome: delta > 0 ? "improved" : "regressed", detail: `Moved ${Math.abs(delta).toFixed(1)} ${delta > 0 ? "toward" : "away from"} the target, beyond the measurement tolerance.` };
  }
  const ds = (a.score ?? 0) - (b.score ?? 0);
  if (ds === 0) return { ...base, outcome: "no_change_within_error", detail: "The same share of reps met the target." };
  return { ...base, outcome: ds > 0 ? "improved" : "regressed", detail: `${Math.abs(ds).toFixed(0)} points ${ds > 0 ? "more" : "fewer"} of the reps met the target.` };
}

// ── Arena ───────────────────────────────────────────────────────────────────

export interface ArenaHardwareResult {
  /** Jump height in metres (Flight) or official time in seconds (Launch), from a connected device. */
  value: number;
  adapter: string;
}

export interface ArenaV2Input {
  gameSlug: "perfect-rep" | "flight" | "launch" | "react" | "beat-drop" | "just-lift";
  option?: string | null;
  result?: V2ScoreResult | null;
  /** Flight and Launch rank only on this. */
  hardware?: ArenaHardwareResult | null;
  /** React keeps its own device-clock result untouched. */
  react?: ArenaResultDraft | null;
  /** Just Lift: which objective the player chose to compete on. */
  objective?: Exclude<ObjectiveId, "velocity">;
  completedAt?: string;
}

export interface ArenaV2Output {
  draft: ArenaResultDraft;
  /** Shown beside the ranked value, never ranked. */
  display: { technique: number | null; rankedOn: string; note?: string };
}

function cameraDraft(input: ArenaV2Input, score: number | null, parts: Record<string, string | null | undefined>): ArenaResultDraft {
  const r = input.result;
  const measurementClass: ArenaMeasurementClass = score == null ? "unavailable" : "camera_estimated";
  return {
    gameSlug: input.gameSlug,
    score,
    measurementClass,
    scoringVersion: SCORING_V2_VERSION,
    rulesVersion: ARENA_RULES_VERSION,
    completedAt: input.completedAt,
    comparableKeyParts: { option: input.option ?? null, profile: r?.scoringProfileId ?? null, profileVersion: r?.scoringProfileVersion ?? null, ...parts },
  };
}

/** A graded score enters Arena only when it isn't waiting on coach review. */
const rankable = (r: V2ScoreResult | null | undefined) => (r && r.status === "scored" ? r.overall : null);

export function buildArenaDraftV2(input: ArenaV2Input): ArenaV2Output {
  const r = input.result ?? null;
  const technique = r && (r.status === "scored" || r.status === "review") ? r.overall : null;
  const reviewNote = r?.status === "review" ? "Waiting for coach review before it can be ranked." : r?.status === "withheld" ? r.withheldReason : undefined;
  switch (input.gameSlug) {
    case "perfect-rep":
      return { draft: cameraDraft(input, rankable(r), {}), display: { technique, rankedOn: "Technique score for the movement's validated criteria", note: reviewNote } };
    case "beat-drop": {
      const rhythm = r ? objectiveScore(r, "rhythm") : null;
      return { draft: cameraDraft(input, rhythm, { objective: "rhythm" }), display: { technique: null, rankedOn: "Rhythm only (reps on the beat)", note: rhythm == null ? "Needs beat times on the video's clock." : undefined } };
    }
    case "just-lift": {
      const objective = input.objective ?? "technique";
      const value = objective === "technique" ? rankable(r) : r ? objectiveScore(r, objective) : null;
      return { draft: cameraDraft(input, value, { objective }), display: { technique, rankedOn: `Just Lift ${objective}`, note: objective === "technique" ? reviewNote : undefined } };
    }
    case "flight":
    case "launch": {
      const hw = input.hardware;
      const draft: ArenaResultDraft = {
        gameSlug: input.gameSlug,
        score: hw ? hw.value : null,
        measurementClass: hw ? "connected_hardware" : "unavailable",
        scoringVersion: SCORING_V2_VERSION,
        rulesVersion: ARENA_RULES_VERSION,
        completedAt: input.completedAt,
        comparableKeyParts: { option: input.option ?? null, adapter: hw?.adapter ?? null },
      };
      const what = input.gameSlug === "flight" ? "Jump height from a connected jump mat or force plate" : "Official time from connected timing gates";
      return { draft, display: { technique, rankedOn: what, note: hw ? undefined : "No connected device, so there's no ranked result. Technique is shown on its own." } };
    }
    case "react": {
      if (!input.react) throw new Error("React keeps its device-clock result; pass it through as `react`.");
      return { draft: input.react, display: { technique: null, rankedOn: "Device-clock reaction time with React's false-start rule" } };
    }
  }
}
