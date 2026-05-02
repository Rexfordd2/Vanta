import type { MovementScoringResult } from "@/types/analysis";
import type { ExerciseTypeId } from "@/lib/analysis/exercises";
import { FORM_RULES, type FeedbackSeverity } from "@/lib/analysis/form-rules";

export interface FeedbackItem {
  issueTitle: string;
  severity: FeedbackSeverity;
  bodyRegion: string;
  explanation: string;
  correctionCue: string;
  confidence: number;
  frameRange: { startMs: number; endMs: number } | null;
}

export function generateFeedbackItems(
  exerciseType: ExerciseTypeId,
  result: MovementScoringResult
): FeedbackItem[] {
  const rules = FORM_RULES[exerciseType] ?? FORM_RULES.custom_other;
  const confidence = Math.max(50, Math.min(95, result.confidenceScore));
  const seedCount = result.detectedFaults.length > 0 ? Math.min(5, result.detectedFaults.length + 1) : 1;
  const selected = rules.slice(0, seedCount);
  return selected.map((rule, idx) => ({
    issueTitle: rule.issueTitle,
    severity: rule.severity,
    bodyRegion: rule.bodyRegion,
    explanation: rule.explanation,
    correctionCue: rule.correctionCue,
    confidence: Math.max(35, confidence - idx * 8),
    frameRange: null,
  }));
}
