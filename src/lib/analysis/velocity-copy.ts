import type { LoadInput } from "@/types/load-input";
import type { VelocityMetrics } from "@/lib/analysis/velocity-metrics";

export function getVelocitySourceLabel(source: VelocityMetrics["source"] | string): string {
  if (source === "bar_path") return "Bar path tracking";
  if (source === "pose") return "Pose/keypoint tracking";
  if (source === "heuristic") return "Heuristic estimate";
  if (source === "demo") return "Demo seed";
  return "Unavailable";
}

export function getVelocityUnavailableReason(metrics: VelocityMetrics | null): string {
  if (!metrics) {
    return "Velocity unavailable: not enough motion data was captured for this rep.";
  }
  return (
    metrics.warning ??
    "Velocity unavailable: not enough motion data was captured for this rep."
  );
}

export function getVelocityInterpretation(metrics: VelocityMetrics | null): string {
  if (!metrics || metrics.source === "unavailable" || metrics.avgConcentricMps == null) {
    return "Velocity unavailable: not enough motion data";
  }
  if (metrics.fatigueDropPercent == null) return "Single-rep velocity captured";
  if (metrics.fatigueDropPercent < 10) return "Speed held steady";
  if (metrics.fatigueDropPercent >= 20) return "Velocity dropped significantly";
  return "Mild velocity drop across reps";
}

export function getLoadVelocityContext(
  loadInput: LoadInput,
  metrics: VelocityMetrics | null
): string | null {
  if (!metrics || metrics.avgConcentricMps == null) return null;
  if (loadInput.isBodyweight) {
    return `Bodyweight set at ${metrics.avgConcentricMps.toFixed(2)} m/s average concentric speed.`;
  }
  if (loadInput.value != null && loadInput.unit) {
    return `${loadInput.value} ${loadInput.unit} moved at ${metrics.avgConcentricMps.toFixed(2)} m/s average concentric speed.`;
  }
  return null;
}
