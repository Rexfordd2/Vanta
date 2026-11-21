/**
 * Pure aggregation of analytics event rows — used by:
 * - Client `getLocalKpis()` (in-memory queue)
 * - Server `getInternalDatabaseAnalyticsAction` (analytics_events table)
 *
 * Analytics rows are client-reported. Nothing here counts a paid conversion;
 * that comes from `billing_customers` (Stripe webhook), never from events.
 */

import { UNVERIFIED_CHECKOUT_SUCCESS_EVENT_NAMES } from "@/lib/analytics-trust";

export interface AnalyticsEventRow {
  name: string;
  props: Record<string, unknown>;
}

export interface AnalyticsAggregates {
  signups: number;
  clipUploads: number;
  analysesCompleted: number;
  retryRate: number | null;
  retrySuccessRate: number | null;
  avgImprovementDelta: number | null;
  trialsCompleted: number;
  missionsCompleted: number;
  coachReviewsCompleted: number;
  checkoutsStarted: number;
  /** Success-page beacons reported by browsers. Not proof of payment. */
  checkoutSuccessViewsUnverified: number;
}

export function aggregateAnalyticsEvents(rows: AnalyticsEventRow[]): AnalyticsAggregates {
  const uploads = rows.filter((e) => e.name === "rep_uploaded" || e.name === "clip_upload");
  const retryStarts = rows.filter((e) => e.name === "retry_started");
  const retryCompletes = rows.filter((e) => e.name === "retry_completed");
  const analyses = rows.filter((e) => e.name === "analysis_completed");
  const trialsCompleted = rows.filter((e) => e.name === "trial_completed");
  const missionsCompleted = rows.filter((e) => e.name === "mission_completed");
  const reviews = rows.filter((e) => e.name === "coach_review_completed");
  const signups = rows.filter((e) => e.name === "signup" || e.name === "coach_signup");
  const checkoutsStarted = rows.filter((e) => e.name === "checkout_started");
  const checkoutSuccessViews = rows.filter((e) =>
    UNVERIFIED_CHECKOUT_SUCCESS_EVENT_NAMES.has(e.name)
  );

  const improvedRetries = retryCompletes.filter(
    (e) => (e.props as { improved?: boolean }).improved === true
  );

  const scoreDeltaSum = retryCompletes.reduce(
    (acc, e) => acc + (Number((e.props as { scoreDelta?: number }).scoreDelta) || 0),
    0
  );

  const avgImprovementDelta =
    retryCompletes.length > 0 ? Math.round(scoreDeltaSum / retryCompletes.length) : null;

  return {
    signups: signups.length,
    clipUploads: uploads.length,
    analysesCompleted: analyses.length,
    retryRate:
      uploads.length > 0 ? Math.round((retryStarts.length / uploads.length) * 100) : null,
    retrySuccessRate:
      retryStarts.length > 0
        ? Math.round((improvedRetries.length / retryStarts.length) * 100)
        : null,
    avgImprovementDelta,
    trialsCompleted: trialsCompleted.length,
    missionsCompleted: missionsCompleted.length,
    coachReviewsCompleted: reviews.length,
    checkoutsStarted: checkoutsStarted.length,
    checkoutSuccessViewsUnverified: checkoutSuccessViews.length,
  };
}
