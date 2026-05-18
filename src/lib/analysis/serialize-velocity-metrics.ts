import type { VelocityMetrics } from "@/lib/analysis/velocity-metrics";

/**
 * Shape persisted under `rep_analyses.raw_output.velocityMetrics`; compatible with
 * `getVelocityMetricsFromRawOutput`.
 */
export function serializeVelocityMetricsForDb(vm: VelocityMetrics): Record<string, unknown> {
  return {
    source: vm.source,
    confidence: vm.confidence,
    avgConcentricMps: vm.avgConcentricMps,
    peakConcentricMps: vm.peakConcentricMps,
    eccentricTempoSec: vm.eccentricTempoSec,
    repVelocities: vm.repVelocities,
    fatigueDropPercent: vm.fatigueDropPercent,
    fatigueLabel: vm.fatigueLabel,
    warning: vm.warning ?? null,
  };
}
