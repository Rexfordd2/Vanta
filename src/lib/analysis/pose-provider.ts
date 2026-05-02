import type { MovementScoringResult } from "@/types/analysis";
import { buildStructuredMovementData } from "@/lib/analysis/analysis-provider";

/**
 * Placeholder pose provider for the current rule-engine path.
 * This keeps a stable provider contract until full CV inference is integrated.
 */
export function runPoseProvider(result: MovementScoringResult) {
  return {
    analysisSource: "heuristic" as const,
    structured: buildStructuredMovementData(result),
  };
}
