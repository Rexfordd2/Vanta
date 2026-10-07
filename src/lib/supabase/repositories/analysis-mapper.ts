/**
 * Analysis Mapper
 *
 * Converts a `MovementScoringResult` (domain model) into an
 * `AnalysisWritePayload` (DB insert DTOs) suitable for `writeRepAnalysis`.
 *
 * This is the only place where domain concepts map to column names, so
 * changes to either schema require edits here — not scattered across the app.
 *
 * Band translation:
 *   Domain `ScoreBand` uses kebab-case ("needs-work").
 *   DB `RepBand` uses snake_case  ("needs_work").
 *   All other values are identical.
 */

import type { MovementScoringResult } from "@/types/analysis";
import type { ScoreBand } from "@/types/scoring";
import { getBand } from "@/types/scoring";
import type { VideoGradeReport } from "@/modules/video-grading/types";
import type { RepBand, Json } from "@/lib/supabase/database.types";
import type { InsertDto } from "@/lib/supabase/types";
import type { AnalysisWritePayload } from "./sessions";

// ─── Band Mapping ─────────────────────────────────────────────────────────────

/**
 * Maps the domain `ScoreBand` (kebab-case) to the DB `RepBand` (snake_case).
 * Returns null for any unrecognised value so the DB column stays nullable.
 */
export function toRepBand(band: ScoreBand | null | undefined): RepBand | null {
  if (!band) return null;
  if (band === "needs-work") return "needs_work";
  // "elite" | "solid" | "developing" | "critical" are identical in both enums
  return band as RepBand;
}

// ─── Status Derivation ────────────────────────────────────────────────────────

/**
 * Derives the `rep_analyses.status` value from the scoring result.
 *
 * Rules:
 *   - requires_review → "needs_review"   (coach must inspect before publishing)
 *   - publishedToAthlete → "published"   (visible to athlete)
 *   - otherwise → "completed"            (scored but not yet published)
 */
function toAnalysisStatus(
  result: MovementScoringResult
): InsertDto<"rep_analyses">["status"] {
  if (result.confidenceRating.requiresReview) return "needs_review";
  if (result.publishedToAthlete) return "published";
  return "completed";
}

// ─── Context Type ─────────────────────────────────────────────────────────────

export interface AnalysisMappingContext {
  /** rep_captures.id that owns this analysis. */
  repCaptureId: string;
  sessionId: string;
  athleteId: string;
  /**
   * Scoring-model UUID from the DB `scoring_models` table.
   * In-memory registry keys (for example "fsa-v2") are not valid here.
   * The column accepts null — pass null if the model row hasn't been seeded.
   */
  scoringModelId: string | null;
  /** Merged shallowly into `rep_analyses.raw_output` alongside notes + metricScores. */
  supplementaryRawPayload?: Record<string, unknown>;
  /**
   * When set, drives `primary_score` / `rep_band` and is stored under `score_breakdown.videoGrade`.
   * When omitted, legacy behaviour uses `result.totalScore` for `primary_score`.
   */
  videoGrade?: VideoGradeReport | null;
}

// ─── Mapper ───────────────────────────────────────────────────────────────────

/**
 * Converts a fully-scored `MovementScoringResult` + persistence context into
 * an `AnalysisWritePayload` ready for `writeRepAnalysis`.
 *
 * No DB calls are made here; this is a pure data transformation.
 */
export function mapScoringResultToWritePayload(
  result: MovementScoringResult,
  ctx: AnalysisMappingContext
): AnalysisWritePayload {
  const { supplementaryRawPayload, videoGrade } = ctx;

  const scoredPrimary =
    videoGrade != null
      ? videoGrade.sufficient && videoGrade.overall_score != null
        ? videoGrade.overall_score
        : null
      : result.totalScore;

  const scoredBand =
    scoredPrimary != null ? toRepBand(getBand(scoredPrimary)) : null;

  const analysis: InsertDto<"rep_analyses"> = {
    rep_capture_id: ctx.repCaptureId,
    session_id: ctx.sessionId,
    athlete_id: ctx.athleteId,
    movement_id: result.movementId,
    scoring_model_id: ctx.scoringModelId,
    status: toAnalysisStatus(result),
    processor: result.provider,
    processor_version: result.adapterId,
    primary_score: scoredPrimary,
    rep_band: scoredBand,
    next_action: result.nextAction,
    manual_review_required: result.confidenceRating.requiresReview,
    published_to_athlete: result.publishedToAthlete,
    confidence_summary: {
      score: result.confidenceScore,
      level: result.confidenceRating.level,
      requiresReview: result.confidenceRating.requiresReview,
      reasons: result.confidenceRating.reasons,
    },
    score_breakdown: {
      totalScore: result.totalScore,
      qualityScore: result.qualityScore,
      outputScore: result.outputScore,
      consistencyScore: result.consistencyScore,
      band: result.band,
      ...(result.leakClassification
        ? { leakClassification: result.leakClassification }
        : {}),
      ...(videoGrade ? { videoGrade } : {}),
    } as unknown as Json,
    raw_output: {
      notes: result.notes,
      metricScores: result.metricScores,
      ...(supplementaryRawPayload ?? {}),
    } as unknown as Json,
    analyzed_at: result.analyzedAt,
  };

  const metricScores: InsertDto<"metric_scores">[] = result.metricScores.map(
    (m) => ({
      rep_analysis_id: "",          // filled in by writeRepAnalysis
      metric_key: m.metricId,
      metric_label: m.label,
      score: m.score,
      weight: m.weight,
      score_band: toRepBand(m.band),
      details: {
        dimension: m.dimension,
        confidenceScore: m.confidenceScore,
        rawValue: m.rawValue ?? null,
        unit: m.unit ?? null,
      },
    })
  );

  const detectedFaults: InsertDto<"detected_faults">[] =
    result.detectedFaults.map((f) => ({
      rep_analysis_id: "",          // filled in by writeRepAnalysis
      fault_id: f.faultId,
      severity: f.severity,
      confidence: { score: f.confidenceScore },
      observation: f.observation ?? null,
      is_primary: result.primaryFault?.faultId === f.faultId,
    }));

  const recommendedCues: InsertDto<"recommended_cues">[] =
    result.recommendedCues.map((c) => ({
      rep_analysis_id: "",          // filled in by writeRepAnalysis
      cue_id: c.cueId,
      rank: c.priority,
      confidence: { score: result.confidenceScore },
      rationale: c.reason,
      is_primary: result.primaryCue?.cueId === c.cueId,
    }));

  return { analysis, metricScores, detectedFaults, recommendedCues };
}
