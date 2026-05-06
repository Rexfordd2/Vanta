import type { MovementScoringResult } from "@/types/analysis";
import type {
  RepVelocityMetric,
  VelocityMetrics,
} from "@/lib/analysis/velocity-metrics";
import {
  MIN_CONFIDENCE_FOR_VELOCITY,
  buildVelocityMetrics,
  buildVelocityMetricsFromRepVelocities,
  normalizeRepVelocityMetric,
  unavailableVelocityMetrics,
} from "@/lib/analysis/velocity-metrics";
import { extractBarPathVelocityMetrics } from "@/lib/analysis/bar-path-provider";
import { extractKeypointVelocityMetrics } from "@/lib/analysis/keypoint-velocity-provider";

export interface VelocityProviderInput {
  rawOutput?: unknown;
  result?: MovementScoringResult | null;
  analysisSource?: string | null;
}

type JsonObj = Record<string, unknown>;

function toRecord(value: unknown): JsonObj {
  return value && typeof value === "object" ? (value as JsonObj) : {};
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Number(value);
}

function toNullableVelocity(value: unknown): number | null {
  const n = toFiniteNumber(value);
  if (n == null || n <= 0 || n >= 15) return null;
  return Number(n.toFixed(3));
}

function normalizeLegacyVelocityMetrics(rawVelocity: JsonObj): VelocityMetrics {
  const source = (() => {
    if (
      rawVelocity.source === "pose" ||
      rawVelocity.source === "bar_path" ||
      rawVelocity.source === "heuristic" ||
      rawVelocity.source === "demo" ||
      rawVelocity.source === "unavailable"
    ) {
      return rawVelocity.source;
    }
    if (rawVelocity.estimatedFrom === "demo") return "demo";
    if (rawVelocity.estimatedFrom === "heuristic") return "heuristic";
    return "unavailable";
  })();
  const confidence = (() => {
    const numeric = toFiniteNumber(rawVelocity.confidence);
    if (numeric != null) return Math.max(0, Math.min(1, numeric));
    if (rawVelocity.confidence === "medium") return 0.75;
    if (rawVelocity.confidence === "low") return 0.55;
    return 0;
  })();
  const repVelocities = Array.isArray(rawVelocity.repVelocities)
    ? (rawVelocity.repVelocities as unknown[]).flatMap((row, index) => {
        if (!row || typeof row !== "object") return [];
        const rep = row as JsonObj;
        const repIndex = toFiniteNumber(rep.repIndex) ?? index + 1;
        return [
          normalizeRepVelocityMetric(
            repIndex,
            rep.avgMps,
            rep.peakMps,
            toFiniteNumber(rep.confidence) ?? confidence
          ),
        ];
      })
    : [];
  return {
    source,
    confidence: Number(confidence.toFixed(3)),
    avgConcentricMps: toNullableVelocity(
      rawVelocity.avgConcentricMps ?? rawVelocity.averageConcentricVelocity
    ),
    peakConcentricMps: toNullableVelocity(
      rawVelocity.peakConcentricMps ?? rawVelocity.peakConcentricVelocity
    ),
    eccentricTempoSec: toFiniteNumber(rawVelocity.eccentricTempoSec),
    repVelocities,
    fatigueDropPercent: toFiniteNumber(rawVelocity.fatigueDropPercent),
    fatigueLabel:
      rawVelocity.fatigueLabel === "low" ||
      rawVelocity.fatigueLabel === "moderate" ||
      rawVelocity.fatigueLabel === "high"
        ? rawVelocity.fatigueLabel
        : "unavailable",
    warning:
      typeof rawVelocity.warning === "string"
        ? rawVelocity.warning
        : typeof rawVelocity.note === "string"
          ? rawVelocity.note
          : null,
  };
}

function extractEventVelocityMetrics(payload: JsonObj): VelocityMetrics | null {
  const repEvents = Array.isArray(payload.repEvents) ? payload.repEvents : [];
  if (repEvents.length === 0) return null;
  const globalDisplacementM = toFiniteNumber(payload.concentricDisplacementM);
  const repVelocities: RepVelocityMetric[] = [];
  repEvents.forEach((event, index) => {
    if (!event || typeof event !== "object") return;
    const row = event as JsonObj;
    const durationSec =
      toFiniteNumber(row.concentricDurationSec) ??
      (() => {
        const start = toFiniteNumber(row.concentricStartMs);
        const end = toFiniteNumber(row.concentricEndMs);
        if (start == null || end == null || end <= start) return null;
        return (end - start) / 1000;
      })();
    const displacementM = toFiniteNumber(row.displacementM) ?? globalDisplacementM;
    if (durationSec == null || durationSec <= 0 || displacementM == null || displacementM <= 0) {
      return;
    }
    const avgMps = displacementM / durationSec;
    const repIndex = toFiniteNumber(row.repIndex) ?? index + 1;
    const confidence = Math.max(
      0,
      Math.min(1, toFiniteNumber(row.confidence) ?? toFiniteNumber(payload.repEventConfidence) ?? 0.6)
    );
    repVelocities.push(normalizeRepVelocityMetric(repIndex, avgMps, avgMps, confidence));
  });

  if (repVelocities.length === 0) return null;
  const confidence =
    repVelocities.reduce((sum, rep) => sum + rep.confidence, 0) / repVelocities.length;
  if (confidence < 0.55) {
    return unavailableVelocityMetrics(
      confidence,
      "Rep event confidence is low, so velocity is hidden to avoid false precision."
    );
  }
  return buildVelocityMetricsFromRepVelocities({
    source: "pose",
    confidence,
    repVelocities,
    warning: "Velocity estimated from rep event timing and known displacement.",
  });
}

function isExplicitHeuristicOrDemo(args: VelocityProviderInput, payload: JsonObj): boolean {
  if (payload.velocityMode === "heuristic" || payload.velocityMode === "demo") return true;
  if (args.analysisSource === "heuristic" || args.analysisSource === "demo") return true;
  const provider = args.result?.provider;
  return provider === "mock" || provider === "vanta-rule-engine";
}

export function getVelocityMetricsFromRawOutput(rawOutput: unknown): VelocityMetrics | null {
  const raw = toRecord(rawOutput);
  const row = toRecord(raw.velocityMetrics);
  if (Object.keys(row).length === 0) return null;
  return normalizeLegacyVelocityMetrics(row);
}

export function extractVelocityMetricsFromPayload(
  input: VelocityProviderInput
): VelocityMetrics {
  const payload = toRecord(input.rawOutput);
  const parsedStored = getVelocityMetricsFromRawOutput(payload);
  if (parsedStored) return parsedStored;

  const analysisConfidence = (() => {
    if (input.result) return Math.max(0, Math.min(1, input.result.confidenceScore / 100));
    return Math.max(0, Math.min(1, toFiniteNumber(payload.confidenceScore) ?? 0.6));
  })();
  if (input.result?.confidenceRating.requiresReview || analysisConfidence < MIN_CONFIDENCE_FOR_VELOCITY) {
    return unavailableVelocityMetrics(
      analysisConfidence,
      "Velocity hidden due to low-confidence analysis. Capture a cleaner clip for a safe read."
    );
  }

  const fromBarPath = extractBarPathVelocityMetrics(payload);
  if (fromBarPath) return fromBarPath;

  const fromKeypoints = extractKeypointVelocityMetrics(payload);
  if (fromKeypoints) return fromKeypoints;

  const fromRepEvents = extractEventVelocityMetrics(payload);
  if (fromRepEvents) return fromRepEvents;

  if (input.result && isExplicitHeuristicOrDemo(input, payload)) {
    return buildVelocityMetrics(input.result);
  }

  return unavailableVelocityMetrics(
    analysisConfidence,
    "Velocity unavailable: not enough motion data (bar path, keypoints, or timed rep events)."
  );
}
