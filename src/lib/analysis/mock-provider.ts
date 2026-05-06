import type { MovementScoringResult } from "@/types/analysis";
import { buildStructuredMovementData } from "@/lib/analysis/analysis-provider";

export function runMockProvider(result: MovementScoringResult) {
  return {
    analysisSource: "demo" as const,
    structured: buildStructuredMovementData(result),
  };
}
