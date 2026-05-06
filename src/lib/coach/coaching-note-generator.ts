import type { ExerciseTypeId } from "@/lib/analysis/exercises";
import type { FeedbackItem } from "@/lib/analysis/feedback-engine";
import type { VelocityMetrics } from "@/lib/analysis/velocity-metrics";
import type { CoachingNote } from "@/lib/coach/coaching-note-types";
import type { LoadInput } from "@/types/load-input";

export interface CoachingHistorySummary {
  recentAverageScore: number | null;
  recentTrend: "up" | "flat" | "down" | "unknown";
  priorTopIssue?: string | null;
}

export interface CoachingNoteInput {
  exerciseType: ExerciseTypeId;
  movementScore: number;
  movementScoreLabel: string;
  feedbackItems: Array<Pick<FeedbackItem, "issueTitle" | "correctionCue" | "severity">>;
  topIssue: string | null;
  velocityMetrics: VelocityMetrics | null;
  loadInput: LoadInput;
  previousHistorySummary?: CoachingHistorySummary | null;
}

const DRILL_MAP: Array<{ match: RegExp; drill: string }> = [
  { match: /knee collapse|knee tracking/i, drill: "Banded squat + pause (2 x 6)" },
  { match: /depth|range/i, drill: "Tempo goblet squat (3-1-1, 3 x 5)" },
  { match: /bar drift|bar path/i, drill: "Wall-facing squat patterning (3 x 5)" },
  { match: /landing/i, drill: "Snap-down stick landing (3 x 4)" },
  { match: /overstrid|sprint/i, drill: "A-march to wall drill (3 x 10m)" },
  { match: /trunk|midline|ribs|shoulder/i, drill: "Front rack hold + breathing brace (3 x 20s)" },
];

function loadLabel(loadInput: LoadInput): string {
  if (loadInput.isBodyweight) return "bodyweight";
  if (loadInput.value != null && loadInput.unit) return `${loadInput.value} ${loadInput.unit}`;
  return "current load";
}

export function mapCorrectionDrill(issue: string | null): string {
  if (!issue) return "Quality movement prep + cue rehearsal (2 x 5 reps)";
  const found = DRILL_MAP.find((row) => row.match.test(issue));
  return found
    ? found.drill
    : "Segmented pattern drill with slow eccentrics (3 x 4 reps)";
}

export function getRegressionRecommendation(input: CoachingNoteInput): string {
  if (input.movementScore < 60) {
    return "Regress to tempo-controlled reps and shorten range until positions are repeatable.";
  }
  if (input.velocityMetrics?.source === "unavailable") {
    return "Regress complexity: prioritize cleaner camera angle and stable setup before adding speed intent.";
  }
  if ((input.velocityMetrics?.fatigueDropPercent ?? 0) >= 20) {
    return "Regress session volume by 1-2 reps per set to keep execution speed from falling off.";
  }
  return "Regress by reducing load 5-10% if technical quality drops below target.";
}

export function getProgressionRecommendation(input: CoachingNoteInput): string {
  if (
    input.movementScore >= 80 &&
    input.velocityMetrics?.avgConcentricMps != null &&
    (input.velocityMetrics.fatigueDropPercent ?? 0) < 10
  ) {
    return "Progress by adding 2.5-5% load while preserving bar speed and rep shape.";
  }
  if (input.previousHistorySummary?.recentTrend === "up" && input.movementScore >= 70) {
    return "Progress to a slightly harder variation while keeping the same primary cue.";
  }
  return "Progress by repeating the same load with a stricter cue standard across all reps.";
}

export function generateCoachingNote(input: CoachingNoteInput): CoachingNote {
  const topIssue = input.topIssue ?? input.feedbackItems[0]?.issueTitle ?? "No major issue flagged";
  const topCue = input.feedbackItems[0]?.correctionCue ?? "Repeat the clean rep shape.";
  const drill = mapCorrectionDrill(topIssue);
  const velocityInterpretation =
    input.velocityMetrics?.source === "unavailable" || input.velocityMetrics == null
      ? "Velocity unavailable"
      : input.velocityMetrics.fatigueDropPercent != null &&
          input.velocityMetrics.fatigueDropPercent >= 20
        ? "Velocity dropped significantly"
        : "Speed held steady";

  const summary = `${input.exerciseType} scored ${input.movementScore} (${input.movementScoreLabel}) at ${loadLabel(input.loadInput)}. ${velocityInterpretation}.`;
  const topPriority = `Address ${topIssue.toLowerCase()} with cue: ${topCue}`;
  const nextSessionFocus =
    input.movementScore >= 75
      ? getProgressionRecommendation(input)
      : getRegressionRecommendation(input);

  const caution =
    input.velocityMetrics?.source === "unavailable"
      ? "Velocity confidence is limited. Do not prescribe speed targets from this rep."
      : input.velocityMetrics?.warning ?? null;

  return {
    summary,
    topPriority,
    coachingCues: [topCue, `Correction drill: ${drill}`],
    nextSessionFocus,
    caution,
    generatedFrom: {
      exerciseType: input.exerciseType,
      movementScore: input.movementScore,
      topIssue,
      velocitySource: input.velocityMetrics?.source ?? "unavailable",
      hasLoad: input.loadInput.isBodyweight || input.loadInput.value != null,
      hasHistory: Boolean(input.previousHistorySummary),
    },
  };
}
