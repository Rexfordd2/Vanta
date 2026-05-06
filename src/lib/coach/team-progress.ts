import {
  getAthleteSummaries,
  getEffectiveRepView,
  type CoachWorkspaceState,
} from "@/lib/coach-workspace";
import { deriveCoachRosterRow, type CoachRosterStatus } from "@/lib/coach/roster-status";

export type MetricOrigin = "real" | "derived" | "unavailable";

export interface TeamProgressMetric<T> {
  value: T | null;
  origin: MetricOrigin;
  fallbackLabel?: string;
}

export interface TeamReviewActivityItem {
  repId: string;
  athleteId: string;
  athleteName: string;
  reviewedAt: string;
  status: "approved" | "overridden";
  note: string | null;
}

export interface TeamAttentionItem {
  athleteId: string;
  athleteName: string;
  latestScore: number;
  pendingReviewCount: number;
  topIssue: string | null;
}

export interface TeamProgressSnapshot {
  totalAthletes: TeamProgressMetric<number>;
  activeAthletes: TeamProgressMetric<number>;
  invitedAthletes: TeamProgressMetric<number>;
  athletesPendingReview: TeamProgressMetric<number>;
  totalSubmittedAnalyses: TeamProgressMetric<number>;
  averageMovementScore: TeamProgressMetric<number>;
  mostCommonTopIssue: TeamProgressMetric<string>;
  recentReviewActivity: TeamReviewActivityItem[];
  topImprovingAthlete: TeamProgressMetric<{ athleteId: string; athleteName: string; delta: number }>;
  lowScoreAttentionList: TeamAttentionItem[];
  statusCounts: Record<CoachRosterStatus, number>;
}

function metric<T>(value: T | null, origin: MetricOrigin, fallbackLabel?: string): TeamProgressMetric<T> {
  return { value, origin, fallbackLabel };
}

export function getTeamProgressSnapshot(state: CoachWorkspaceState): TeamProgressSnapshot {
  const summaries = getAthleteSummaries(state);
  const statusCounts: Record<CoachRosterStatus, number> = {
    invited: 0,
    active: 0,
    pending_review: 0,
    inactive: 0,
  };

  for (const summary of summaries) {
    const roster = deriveCoachRosterRow({
      athleteId: summary.athlete.id,
      name: summary.athlete.name,
      email: summary.athlete.email ?? null,
      relationshipStatus: "connected",
      pendingReviewCount: summary.reviewCount,
      lastUploadAt: summary.latestRep?.rep.createdAt ?? null,
      latestMovementScore: summary.latestRep?.score ?? null,
      latestTopIssue: summary.latestRep?.rep.topIssue ?? summary.recurringFault ?? null,
    });
    statusCounts[roster.status] += 1;
  }

  const allEffectiveReps = state.reps.map((rep) => getEffectiveRepView(state, rep));
  const allScores = allEffectiveReps.map((rep) => rep.score);
  const issueCounts = new Map<string, number>();
  for (const rep of allEffectiveReps) {
    const key = rep.rep.topIssue?.trim() || rep.fault?.name || "";
    if (!key) continue;
    issueCounts.set(key, (issueCounts.get(key) ?? 0) + 1);
  }

  const mostCommonTopIssue = [...issueCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const improvingCandidates = summaries.filter((summary) => {
    const repCount = state.reps.filter((rep) => rep.athleteId === summary.athlete.id).length;
    return repCount >= 2 && summary.deltaFromBaseline > 0;
  });
  const topImproving = [...improvingCandidates].sort(
    (a, b) => b.deltaFromBaseline - a.deltaFromBaseline
  )[0];

  const recentReviewActivity: TeamReviewActivityItem[] = Object.values(state.reviews)
    .sort((a, b) => b.reviewedAt.localeCompare(a.reviewedAt))
    .slice(0, 5)
    .map((review) => {
      const rep = state.reps.find((candidate) => candidate.repId === review.repId);
      const athlete = state.athletes.find((candidate) => candidate.id === rep?.athleteId);
      return {
        repId: review.repId,
        athleteId: rep?.athleteId ?? "unknown-athlete",
        athleteName: athlete?.name ?? "Athlete",
        reviewedAt: review.reviewedAt,
        status: review.status,
        note: review.note?.trim() || null,
      };
    });

  const lowScoreAttentionList: TeamAttentionItem[] = summaries
    .filter((summary) => {
      const score = summary.latestRep?.score ?? null;
      return score !== null && (score <= 60 || summary.reviewCount > 0);
    })
    .sort((a, b) => {
      const scoreA = a.latestRep?.score ?? 100;
      const scoreB = b.latestRep?.score ?? 100;
      if (scoreA !== scoreB) return scoreA - scoreB;
      return b.reviewCount - a.reviewCount;
    })
    .slice(0, 5)
    .map((summary) => ({
      athleteId: summary.athlete.id,
      athleteName: summary.athlete.name,
      latestScore: summary.latestRep?.score ?? 0,
      pendingReviewCount: summary.reviewCount,
      topIssue: summary.latestRep?.rep.topIssue ?? summary.recurringFault ?? null,
    }));

  return {
    totalAthletes: metric(state.athletes.length, "real"),
    activeAthletes: metric(statusCounts.active, "derived"),
    invitedAthletes: metric(statusCounts.invited, "derived", "Not enough data yet"),
    athletesPendingReview: metric(statusCounts.pending_review, "derived"),
    totalSubmittedAnalyses: metric(state.reps.length, "real"),
    averageMovementScore:
      allScores.length > 0
        ? metric(Math.round(allScores.reduce((sum, score) => sum + score, 0) / allScores.length), "derived")
        : metric<number>(null, "unavailable", "Not enough data yet"),
    mostCommonTopIssue:
      mostCommonTopIssue
        ? metric(mostCommonTopIssue, "derived")
        : metric<string>(null, "unavailable", "Not enough data yet"),
    recentReviewActivity,
    topImprovingAthlete:
      topImproving
        ? metric(
            {
              athleteId: topImproving.athlete.id,
              athleteName: topImproving.athlete.name,
              delta: topImproving.deltaFromBaseline,
            },
            "derived"
          )
        : metric<{ athleteId: string; athleteName: string; delta: number }>(
            null,
            "unavailable",
            "Not enough data yet"
          ),
    lowScoreAttentionList,
    statusCounts,
  };
}
