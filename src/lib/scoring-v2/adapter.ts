/**
 * V2 score → legacy TrainingGameScore and result rows.
 *
 * The legacy contract stays as it is; V2 adds an optional `v2` field. When no grade can
 * be given (withheld, or a movement with measurements only), the legacy fields follow the
 * existing "no score" pattern (status failed, totalScore 0) and the V2 field says why.
 */

import type { TrainingGameScore } from "@/types/training-game-score";
import type { TrainingGameCategory } from "@/types/training-games";
import type { V2ScoreResult } from "./types";

const obj = (r: V2ScoreResult, id: string) => r.objectives.find((o) => o.id === id)?.score ?? undefined;

export function adaptV2ToTrainingGameScore(
  base: Pick<TrainingGameScore, "captureId" | "userId" | "startedAt"> & Partial<Pick<TrainingGameScore, "sessionId" | "movementId" | "gameModeId" | "challengeId" | "completedAt" | "durationMs">>,
  result: V2ScoreResult
): TrainingGameScore {
  const graded = result.overall != null && (result.status === "scored" || result.status === "review");
  const repCount = result.benchmarks.find((b) => b.metricId === "rep_count" || b.metricId === "cycle_count")?.value ?? undefined;
  const corrections = result.coaching.primaryCorrection ? [result.coaching.primaryCorrection.explanation] : [];
  const summary = graded
    ? [result.coaching.strengths[0], result.coaching.primaryCorrection?.cue].filter(Boolean).join(" ") || "Nice work."
    : result.status === "withheld"
      ? `No grade for this clip. ${result.withheldReason ?? ""} ${result.coaching.recapture[0] ?? ""}`.trim()
      : "This movement is tracked by its measurements rather than a technique grade.";
  return {
    ...base,
    status: graded ? "complete" : "failed",
    confidence: {
      score: result.confidence.score,
      level: result.confidence.level,
      known: true,
      requiresReview: result.status === "review" || result.status === "withheld",
      reasons: result.confidence.reasons,
    },
    metrics: {
      totalScore: graded ? Math.round(result.overall!) : 0,
      ...(graded ? { formScore: Math.round(obj(result, "technique") ?? result.overall!) } : {}),
      ...(obj(result, "rhythm") != null ? { rhythmScore: Math.round(obj(result, "rhythm")!) } : {}),
      ...(obj(result, "consistency") != null ? { consistencyScore: Math.round(obj(result, "consistency")!) } : {}),
      ...(obj(result, "tempo") != null ? { tempoScore: Math.round(obj(result, "tempo")!) } : {}),
      ...(typeof repCount === "number" ? { repCount } : {}),
    },
    feedback: { summary, corrections, suggestedExercises: [] },
    v2: result,
  };
}

export interface V2CategoryRow {
  id: TrainingGameCategory;
  label: string;
  value: number | null;
  note?: string;
}

const NOT_FROM_VIDEO = "Not measured from video";

/** Category rows for the result screen when a V2 score exists. Never derives speed, strength, reaction or endurance. */
export function v2CategoryRows(result: V2ScoreResult, modeId: string): V2CategoryRow[] {
  const row = (id: TrainingGameCategory, label: string, value: number | null | undefined, note?: string): V2CategoryRow => ({ id, label, value: value ?? null, ...(value == null ? { note: note ?? "Not enough data" } : {}) });
  const total = result.status === "scored" || result.status === "review" ? result.overall : null;
  const totalNote = result.status === "withheld" ? result.withheldReason : result.status === "measurements_only" ? "Measurements only for this movement" : undefined;
  const rows: V2CategoryRow[] = [row("total", "Total", total, totalNote), row("form", "Technique", obj(result, "technique"), result.objectives.some((o) => o.id === "technique") ? undefined : "No validated technique criteria")];
  if (result.objectives.some((o) => o.id === "rhythm")) rows.push(row("rhythm", "Rhythm", obj(result, "rhythm")));
  if (result.objectives.some((o) => o.id === "consistency")) rows.push(row("consistency", "Consistency", obj(result, "consistency")));
  if (modeId === "just-lift") rows.push(row("power", "Velocity", null, "Needs a validated bar tracker"));
  if (modeId === "athletic-trials" || modeId === "apocalyptic-training") {
    rows.push(row("speed", "Speed", null, NOT_FROM_VIDEO), row("strength", "Strength", null, NOT_FROM_VIDEO), row("reaction", "Reaction", null, NOT_FROM_VIDEO));
  }
  return rows;
}
