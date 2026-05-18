/**
 * Analysis Orchestrator
 *
 * Single entry point for all rep analysis in production. Selects the
 * correct adapter based on context, then returns a `MovementScoringResult`.
 *
 * Routing rules:
 *   - `isDemoMode: true`  → mockAnalysisEngine  (synthetic, deterministic)
 *   - `isDemoMode: false` → productionHybridAdapter  (real landmarks or metrics)
 *
 * The production adapter internally returns an explicit insufficient-data result when:
 *   - No pose frames and no metric observations are present
 *   - Frame count is below the minimum required
 *   - Overall landmark confidence falls below the abort threshold
 *
 * Persistence is the caller's responsibility. This module only returns the
 * `MovementScoringResult`; the caller should write it to `rep_analyses`,
 * `metric_scores`, `detected_faults`, and `recommended_cues` via the
 * repository functions in `src/lib/supabase/repositories/sessions.ts`.
 */

import type { AnalysisRequest } from "./types";
import type { MovementScoringResult } from "@/types/analysis";
import { mockAnalysisEngine } from "./stub-adapter";
import { productionHybridAdapter } from "./production-adapter";

export interface OrchestratorOptions {
  /**
   * When true, the mock/demo adapter is used instead of the production engine.
   * Must only be set in demo mode contexts (/demo route or NEXT_PUBLIC_DEMO_MODE=true).
   */
  isDemoMode?: boolean;
}

/**
 * Runs analysis for a rep and returns a `MovementScoringResult`.
 *
 * Both the mock and production adapters resolve synchronously in their current
 * implementations. The cast to `MovementScoringResult` is safe because neither
 * implementation actually returns a Promise.
 *
 * @param request - The analysis request containing repId, movementId, and
 *   either poseFrames (in rawPayload), metricObservations, or nothing (→ review).
 * @param options - Orchestration options; set `isDemoMode: true` for demo contexts.
 */
export function orchestrateAnalysis(
  request: AnalysisRequest,
  options: OrchestratorOptions = {}
): MovementScoringResult {
  if (options.isDemoMode) {
    return mockAnalysisEngine.analyze(request) as MovementScoringResult;
  }

  return productionHybridAdapter.analyze(request);
}

/**
 * Returns the adapter id and provider that would be used for the given options.
 * Useful for logging and debugging without running the full analysis pipeline.
 */
export function resolveAdapterInfo(options: OrchestratorOptions = {}): {
  adapterId: string;
  provider: string;
} {
  if (options.isDemoMode) {
    return {
      adapterId: mockAnalysisEngine.adapterId,
      provider: mockAnalysisEngine.provider,
    };
  }

  return {
    adapterId: productionHybridAdapter.adapterId,
    provider: productionHybridAdapter.provider,
  };
}
