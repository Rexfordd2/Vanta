import type { AnalysisStatus } from "@/lib/supabase/database.types";

export type RepHistoryTone = "ready" | "review" | "pending" | "failed";

export interface RepHistoryStatus {
  /** Short label for a compact history row. */
  label: string;
  tone: RepHistoryTone;
  /** True when a numeric score may be shown for this rep. */
  showsScore: boolean;
}

/**
 * Truthful status for one row of athlete rep history.
 *
 * A capture exists from the moment a clip is uploaded, but its analysis (and
 * therefore its score) arrives later or not at all. This keeps "no score yet"
 * and "analysis failed" visually distinct from a real graded result so a
 * pending or failed rep can never read as a successful analysis.
 */
export function repHistoryStatus(input: {
  analysisStatus: AnalysisStatus;
  hasScore: boolean;
  requiresCoachReview: boolean;
  /** Solo mode: no coach will review, so a review rep reads as a provisional grade. */
  solo?: boolean;
}): RepHistoryStatus {
  const { analysisStatus, hasScore, requiresCoachReview, solo = false } = input;

  if (analysisStatus === "failed" || analysisStatus === "grading_failed") {
    return { label: "Analysis failed", tone: "failed", showsScore: false };
  }

  if (requiresCoachReview || analysisStatus === "needs_review") {
    return {
      label: solo ? (hasScore ? "Provisional grade" : "Couldn't grade") : "Needs coach review",
      tone: "review",
      showsScore: hasScore,
    };
  }

  if (!hasScore) {
    switch (analysisStatus) {
      case "uploaded":
      case "queued":
      case "processing":
      case "processed":
      case "grading":
        return { label: "Processing", tone: "pending", showsScore: false };
      default:
        return { label: "No score recorded", tone: "pending", showsScore: false };
    }
  }

  return { label: "Graded", tone: "ready", showsScore: true };
}
