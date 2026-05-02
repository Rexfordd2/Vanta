import type { MovementScoringResult } from "@/types/analysis";

export type AnalysisSource = "rule_engine" | "heuristic" | "demo";

export interface StructuredMovementData {
  keypoints: unknown[] | null;
  confidence: number;
  frameTimestampsMs: number[];
  movementPhases: string[];
  derivedMetrics: Record<string, number | null>;
}

export interface ProviderOutput {
  analysisSource: AnalysisSource;
  structured: StructuredMovementData;
}

export function inferAnalysisSource(result: MovementScoringResult): AnalysisSource {
  if (result.provider === "mock") return "demo";
  if (result.provider === "vanta-rule-engine") return "heuristic";
  return "rule_engine";
}

export function buildStructuredMovementData(result: MovementScoringResult): StructuredMovementData {
  return {
    keypoints: null,
    confidence: result.confidenceScore,
    frameTimestampsMs: [],
    movementPhases: ["setup", "drive", "finish"],
    derivedMetrics: {
      totalScore: result.totalScore,
      qualityScore: result.qualityScore,
      consistencyScore: result.consistencyScore,
    },
  };
}
