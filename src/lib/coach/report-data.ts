import type { CoachCommentDto } from "@/app/coach/actions";
import type { CoachRepRecord } from "@/lib/coach-workspace";

export interface CoachReportData {
  brand: string;
  athleteName: string;
  athleteEmail: string | null;
  coachName: string | null;
  generatedAt: string;
  exerciseType: string;
  analyzedAt: string;
  movementScore: number | null;
  movementScoreLabel: string;
  topIssue: string | null;
  feedbackItems: string[];
  coachingNote: string | null;
  correctionDrill: string | null;
  loadLabel: string | null;
  velocitySummary: string;
  coachComments: Array<{
    id: string;
    body: string;
    createdAt: string;
    coachName: string | null;
  }>;
  analysisSource: string;
  analysisConfidence: string;
  privacyNote: string;
}

function toLoadLabel(rep: CoachRepRecord): string | null {
  if (!rep.loadInput) return null;
  if (rep.loadInput.isBodyweight) return "Bodyweight";
  if (rep.loadInput.value != null && rep.loadInput.unit) {
    return `${rep.loadInput.value} ${rep.loadInput.unit}`;
  }
  return null;
}

function toVelocitySummary(rep: CoachRepRecord): string {
  if (!rep.velocityMetrics) {
    return "Not enough data yet";
  }
  const avg =
    rep.velocityMetrics.avgConcentricMps != null
      ? `${rep.velocityMetrics.avgConcentricMps.toFixed(2)} m/s`
      : "Unavailable";
  const peak =
    rep.velocityMetrics.peakConcentricMps != null
      ? `${rep.velocityMetrics.peakConcentricMps.toFixed(2)} m/s`
      : "Unavailable";
  return `Avg ${avg} · Peak ${peak} · Source ${rep.velocityMetrics.source}`;
}

export function buildCoachReportData(input: {
  athleteName: string;
  athleteEmail: string | null;
  coachName: string | null;
  rep: CoachRepRecord;
  effectiveScore: number;
  effectiveFaultName: string | null;
  effectiveCue: string | null;
  confidenceScore: number;
  coachComments: CoachCommentDto[];
}): CoachReportData {
  return {
    brand: "Vanta",
    athleteName: input.athleteName,
    athleteEmail: input.athleteEmail,
    coachName: input.coachName,
    generatedAt: new Date().toISOString(),
    exerciseType: input.rep.exerciseType ?? "Not set",
    analyzedAt: input.rep.createdAt,
    movementScore: input.effectiveScore,
    movementScoreLabel:
      input.effectiveScore >= 75 ? "Strong" : input.effectiveScore >= 55 ? "Developing" : "Needs Work",
    topIssue: input.rep.topIssue ?? input.effectiveFaultName ?? null,
    feedbackItems: [
      input.effectiveFaultName ? `Top fault: ${input.effectiveFaultName}` : "Top fault: Not enough data yet",
      input.effectiveCue ? `Primary cue: ${input.effectiveCue}` : "Primary cue: Not enough data yet",
    ],
    coachingNote: input.rep.coachingNote?.summary ?? null,
    correctionDrill:
      input.rep.coachingNote?.coachingCues.find((cue) => cue.startsWith("Correction drill:")) ?? null,
    loadLabel: toLoadLabel(input.rep),
    velocitySummary: toVelocitySummary(input.rep),
    coachComments: input.coachComments.map((comment) => ({
      id: comment.id,
      body: comment.body,
      createdAt: comment.createdAt,
      coachName: null,
    })),
    analysisSource: input.rep.analysisSource ?? "heuristic",
    analysisConfidence: `${Math.round(input.confidenceScore)}%`,
    privacyNote:
      "This report excludes raw private video URLs and is intended for athlete + coach training review only.",
  };
}
