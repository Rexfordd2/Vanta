import type { MovementScoringResult } from "@/types/analysis";

export type VelocitySource =
  | "pose"
  | "bar_path"
  | "heuristic"
  | "demo"
  | "unavailable";

export interface RepVelocityMetric {
  repIndex: number;
  avgMps: number | null;
  peakMps: number | null;
  confidence: number;
}

export interface VelocityMetrics {
  source: VelocitySource;
  confidence: number;
  avgConcentricMps: number | null;
  peakConcentricMps: number | null;
  eccentricTempoSec: number | null;
  repVelocities: RepVelocityMetric[];
  fatigueDropPercent: number | null;
  fatigueLabel: "low" | "moderate" | "high" | "unavailable";
  warning?: string | null;
}

export const MIN_CONFIDENCE_FOR_VELOCITY = 0.45;

function toFixedOrNull(value: number | null): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Number(value.toFixed(3));
}

export function normalizeVelocityValue(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value <= 0 || value >= 15) return null;
  return toFixedOrNull(value);
}

export function normalizeRepVelocityMetric(
  repIndex: number,
  avgMps: unknown,
  peakMps: unknown,
  confidence: number
): RepVelocityMetric {
  const safeConfidence = Math.max(0, Math.min(1, confidence));
  return {
    repIndex,
    avgMps: normalizeVelocityValue(avgMps),
    peakMps: normalizeVelocityValue(peakMps),
    confidence: Number(safeConfidence.toFixed(3)),
  };
}

export function computeAverageVelocity(repVelocities: RepVelocityMetric[]): number | null {
  const values = repVelocities
    .map((rep) => rep.avgMps)
    .filter((value): value is number => value != null);
  if (values.length === 0) return null;
  const avg = values.reduce((sum, value) => sum + value, 0) / values.length;
  return toFixedOrNull(avg);
}

export function computePeakVelocity(repVelocities: RepVelocityMetric[]): number | null {
  const values = repVelocities
    .flatMap((rep) => [rep.peakMps, rep.avgMps])
    .filter((value): value is number => value != null);
  if (values.length === 0) return null;
  return toFixedOrNull(Math.max(...values));
}

export function computeFatigueDropPercent(repVelocities: RepVelocityMetric[]): number | null {
  const validAvg = repVelocities
    .map((rep) => rep.avgMps)
    .filter((value): value is number => value != null);
  if (validAvg.length < 2) return null;
  const first = validAvg[0];
  const last = validAvg[validAvg.length - 1];
  if (first <= 0) return null;
  const drop = ((first - last) / first) * 100;
  return toFixedOrNull(Math.max(0, drop));
}

export function toFatigueLabel(
  fatigueDropPercent: number | null
): VelocityMetrics["fatigueLabel"] {
  if (fatigueDropPercent == null) return "unavailable";
  if (fatigueDropPercent < 10) return "low";
  if (fatigueDropPercent < 20) return "moderate";
  return "high";
}

function toVelocitySource(result: MovementScoringResult): VelocitySource {
  if (result.provider === "mock") return "demo";
  return "heuristic";
}

export function extractRepVelocityMetrics(result: MovementScoringResult): RepVelocityMetric[] {
  const candidates = result.metricScores
    .filter((metric) => typeof metric.rawValue === "number")
    .filter((metric) => {
      const id = metric.metricId.toLowerCase();
      return id.includes("velocity") || id.includes("speed");
    });

  if (candidates.length === 0) {
    return [];
  }

  return candidates.map((metric, index) => {
    const id = metric.metricId.toLowerCase();
    const repMatch = id.match(/rep[_-]?(\d+)/i);
    const parsedIndex = repMatch ? Number(repMatch[1]) : index + 1;
    const confidence = Math.max(0, Math.min(1, metric.confidenceScore / 100));
    const raw = metric.rawValue;
    const avg = id.includes("peak") ? null : raw;
    const peak = id.includes("peak") ? raw : raw;
    return normalizeRepVelocityMetric(parsedIndex, avg, peak, confidence);
  });
}

export function unavailableVelocityMetrics(
  confidence: number,
  warning: string
): VelocityMetrics {
  return {
    source: "unavailable",
    confidence: Number(Math.max(0, Math.min(1, confidence)).toFixed(3)),
    avgConcentricMps: null,
    peakConcentricMps: null,
    eccentricTempoSec: null,
    repVelocities: [],
    fatigueDropPercent: null,
    fatigueLabel: "unavailable",
    warning,
  };
}

export function buildVelocityMetricsFromRepVelocities(args: {
  source: VelocitySource;
  confidence: number;
  repVelocities: RepVelocityMetric[];
  warning?: string | null;
  eccentricTempoSec?: number | null;
}): VelocityMetrics {
  const repVelocities = args.repVelocities.filter(
    (rep) => rep.avgMps != null || rep.peakMps != null
  );
  const avgConcentricMps = computeAverageVelocity(repVelocities);
  const peakConcentricMps = computePeakVelocity(repVelocities);
  const fatigueDropPercent = computeFatigueDropPercent(repVelocities);
  return {
    source: args.source,
    confidence: Number(Math.max(0, Math.min(1, args.confidence)).toFixed(3)),
    avgConcentricMps,
    peakConcentricMps,
    eccentricTempoSec: args.eccentricTempoSec ?? null,
    repVelocities,
    fatigueDropPercent,
    fatigueLabel: toFatigueLabel(fatigueDropPercent),
    warning: args.warning ?? null,
  };
}

export function buildVelocityMetrics(result: MovementScoringResult): VelocityMetrics {
  const confidence = Math.max(0, Math.min(1, result.confidenceScore / 100));
  if (confidence < MIN_CONFIDENCE_FOR_VELOCITY || result.confidenceRating.requiresReview) {
    return unavailableVelocityMetrics(
      confidence,
      "Velocity hidden due to low-confidence analysis. Capture a cleaner clip for a safe read."
    );
  }

  const repVelocities = extractRepVelocityMetrics(result);
  if (repVelocities.length === 0) {
    return unavailableVelocityMetrics(
      confidence,
      "Velocity tracking will appear when enough motion data is available."
    );
  }

  return buildVelocityMetricsFromRepVelocities({
    source: toVelocitySource(result),
    confidence,
    repVelocities,
    warning:
      result.provider === "mock" || result.provider === "vanta-rule-engine"
        ? "Heuristic/demo velocity for beta use only. Use as directional guidance."
        : null,
  });
}
