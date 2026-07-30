/**
 * Truthful mapping from a scored MovementScoringResult → rep_captures.analysis_status.
 *
 * "graded" is reserved for legitimate automated movement analysis with usable
 * observations and non-empty metric outputs. Insufficient / review routes must
 * never be labeled graded merely because the analysis function returned.
 */

import type { AnalysisStatus } from "@/lib/supabase/database.types";
import type { MovementScoringResult } from "@/types/analysis";
import { isInsufficientDataAdapter } from "@/modules/analysis-adapters/insufficient-data-result";

/**
 * Derives the capture-level analysis_status after persistence.
 *
 * Schema-supported values only (no new enum):
 * - graded — usable pose/metrics, production adapter scored, not held for review
 * - needs_review — insufficient data, low confidence, or explicit review required
 */
export function deriveRepCaptureAnalysisStatus(
  result: MovementScoringResult
): Extract<AnalysisStatus, "graded" | "needs_review"> {
  if (isInsufficientDataAdapter(result)) return "needs_review";
  if (result.confidenceRating.requiresReview) return "needs_review";
  if (!result.metricScores.length) return "needs_review";
  if (result.totalScore == null || !Number.isFinite(result.totalScore)) {
    return "needs_review";
  }
  return "graded";
}
