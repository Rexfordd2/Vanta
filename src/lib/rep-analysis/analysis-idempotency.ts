/**
 * Server-side analysis write idempotency.
 *
 * One capture → at most one logical terminal analysis. Automated retries must
 * not overwrite coach-reviewed results or regress published → processing.
 */

import type { SupabaseTypedClient } from "@/lib/supabase/types";

export const TERMINAL_CAPTURE_ANALYSIS_STATUSES = [
  "completed",
  "published",
  "needs_review",
  "graded",
] as const;

export type TerminalCaptureAnalysisStatus =
  (typeof TERMINAL_CAPTURE_ANALYSIS_STATUSES)[number];

export function isTerminalCaptureAnalysisStatus(
  status: string | null | undefined
): status is TerminalCaptureAnalysisStatus {
  return (
    status != null &&
    (TERMINAL_CAPTURE_ANALYSIS_STATUSES as readonly string[]).includes(status)
  );
}

export type AnalysisIdempotencyDecision =
  | {
      decision: "proceed";
      captureStatus: string | null;
      analysisId: string | null;
      hasCoachReview: boolean;
    }
  | {
      decision: "return_existing";
      reason: "terminal_result" | "coach_reviewed" | "in_flight";
      captureStatus: string;
      analysisId: string | null;
      hasCoachReview: boolean;
    }
  | {
      decision: "retry_failed";
      captureStatus: "failed";
      analysisId: string | null;
      hasCoachReview: boolean;
    };

/**
 * Decide whether a new automated analysis write may proceed for a capture.
 *
 * - failed → retry allowed (unless coach review exists — extremely rare)
 * - terminal → return existing (never re-grade)
 * - coach review present → return existing / preserve review
 * - processing/queued → treat as in-flight join (do not start a second writer
 *   from API/action entry points; pipeline lease handles worker concurrency)
 */
export async function resolveAnalysisIdempotency(
  client: SupabaseTypedClient,
  captureId: string,
  options?: { athleteId?: string }
): Promise<AnalysisIdempotencyDecision> {
  let captureQuery = client
    .from("rep_captures")
    .select("id, analysis_status, athlete_id")
    .eq("id", captureId);

  if (options?.athleteId) {
    captureQuery = captureQuery.eq("athlete_id", options.athleteId);
  }

  const { data: capture, error: captureError } = await captureQuery.maybeSingle();

  if (captureError) {
    throw new Error(`Unable to load capture for idempotency: ${captureError.message}`);
  }

  if (!capture) {
    throw new Error("Capture not found for analysis idempotency check");
  }

  const { data: analysis } = await client
    .from("rep_analyses")
    .select("id, status, published_to_athlete")
    .eq("rep_capture_id", captureId)
    .maybeSingle();

  let hasCoachReview = false;
  if (analysis?.id) {
    const { data: review } = await client
      .from("coach_reviews")
      .select("id")
      .eq("rep_analysis_id", analysis.id)
      .limit(1)
      .maybeSingle();
    hasCoachReview = Boolean(review?.id);
  }

  const status = capture.analysis_status ?? null;

  if (hasCoachReview) {
    return {
      decision: "return_existing",
      reason: "coach_reviewed",
      captureStatus: status ?? "published",
      analysisId: analysis?.id ?? null,
      hasCoachReview: true,
    };
  }

  if (status === "failed") {
    return {
      decision: "retry_failed",
      captureStatus: "failed",
      analysisId: analysis?.id ?? null,
      hasCoachReview: false,
    };
  }

  if (isTerminalCaptureAnalysisStatus(status)) {
    return {
      decision: "return_existing",
      reason: "terminal_result",
      captureStatus: status,
      analysisId: analysis?.id ?? null,
      hasCoachReview: false,
    };
  }

  if (status === "processing" || status === "queued") {
    // Another writer owns the capture; callers should join / return existing
    // rather than start a conflicting automated grade.
    if (analysis?.id) {
      return {
        decision: "return_existing",
        reason: "in_flight",
        captureStatus: status,
        analysisId: analysis.id,
        hasCoachReview: false,
      };
    }
  }

  return {
    decision: "proceed",
    captureStatus: status,
    analysisId: analysis?.id ?? null,
    hasCoachReview: false,
  };
}

/**
 * Last-line persistence guard: refuse to upsert over a coach-reviewed analysis.
 * Returns the blocking analysis id when write must be skipped.
 */
export async function findCoachReviewBlockingWrite(
  client: SupabaseTypedClient,
  captureId: string
): Promise<string | null> {
  const { data: analysis } = await client
    .from("rep_analyses")
    .select("id")
    .eq("rep_capture_id", captureId)
    .maybeSingle();

  if (!analysis?.id) return null;

  const { data: review } = await client
    .from("coach_reviews")
    .select("id")
    .eq("rep_analysis_id", analysis.id)
    .limit(1)
    .maybeSingle();

  return review?.id ? analysis.id : null;
}
