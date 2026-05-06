import type { VelocityMetrics } from "@/lib/analysis/velocity-metrics";
import {
  buildVelocityMetricsFromRepVelocities,
  normalizeRepVelocityMetric,
  unavailableVelocityMetrics,
} from "@/lib/analysis/velocity-metrics";

interface BarPathPoint {
  tMs: number;
  yMeters: number;
  confidence: number;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Number(value);
  return null;
}

function resolveScaleMetersPerUnit(payload: Record<string, unknown>): number | null {
  const direct = toFiniteNumber(payload.scaleMetersPerUnit);
  if (direct && direct > 0) return direct;
  const barPath = typeof payload.barPath === "object" && payload.barPath
    ? (payload.barPath as Record<string, unknown>)
    : null;
  const fromBarPath = barPath ? toFiniteNumber(barPath.scaleMetersPerUnit) : null;
  return fromBarPath && fromBarPath > 0 ? fromBarPath : null;
}

function getBarPathCandidates(payload: Record<string, unknown>): unknown[] {
  const direct = payload.barPath;
  const snake = payload.bar_path;
  const nested =
    typeof payload.structuredMovementData === "object" && payload.structuredMovementData
      ? (payload.structuredMovementData as Record<string, unknown>).barPath
      : null;
  return [direct, snake, nested];
}

function parseBarPathPoints(payload: Record<string, unknown>): BarPathPoint[] {
  const scaleMetersPerUnit = resolveScaleMetersPerUnit(payload);
  for (const candidate of getBarPathCandidates(payload)) {
    if (!candidate || typeof candidate !== "object") continue;
    const row = candidate as Record<string, unknown>;
    const points = Array.isArray(row.points) ? row.points : Array.isArray(candidate) ? candidate : null;
    if (!points || points.length < 2) continue;

    const normalized: BarPathPoint[] = [];
    for (const point of points) {
      if (!point || typeof point !== "object") continue;
      const p = point as Record<string, unknown>;
      const tMs =
        toFiniteNumber(p.timestampMs) ??
        toFiniteNumber(p.tMs) ??
        toFiniteNumber(p.timeMs) ??
        toFiniteNumber(p.t);
      if (tMs == null) continue;

      const yMetersDirect =
        toFiniteNumber(p.yMeters) ??
        toFiniteNumber(p.y_meters) ??
        toFiniteNumber(p.yM);
      const yRaw = toFiniteNumber(p.y) ?? toFiniteNumber(p.vertical);
      const yMeters =
        yMetersDirect ??
        (yRaw != null && scaleMetersPerUnit != null ? yRaw * scaleMetersPerUnit : null);

      if (yMeters == null) continue;
      const confidence = clamp01(toFiniteNumber(p.confidence) ?? toFiniteNumber(row.confidence) ?? 0.75);
      normalized.push({ tMs, yMeters, confidence });
    }
    if (normalized.length >= 2) {
      return normalized.sort((a, b) => a.tMs - b.tMs);
    }
  }
  return [];
}

export function extractBarPathVelocityMetrics(
  payload: Record<string, unknown>
): VelocityMetrics | null {
  const points = parseBarPathPoints(payload);
  if (points.length < 2) return null;

  const speeds: number[] = [];
  const confidences: number[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const next = points[i];
    const dtSec = (next.tMs - prev.tMs) / 1000;
    if (dtSec <= 0) continue;
    const speedMps = Math.abs(next.yMeters - prev.yMeters) / dtSec;
    if (!Number.isFinite(speedMps) || speedMps <= 0 || speedMps > 8) continue;
    speeds.push(speedMps);
    confidences.push((prev.confidence + next.confidence) / 2);
  }

  if (speeds.length === 0) {
    return unavailableVelocityMetrics(0.4, "Bar path data was present but too noisy to compute safe velocity.");
  }

  const confidence =
    confidences.length > 0
      ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length
      : 0.6;
  if (confidence < 0.55) {
    return unavailableVelocityMetrics(
      confidence,
      "Bar path confidence is low, so velocity is hidden to avoid false precision."
    );
  }

  const avg = speeds.reduce((sum, value) => sum + value, 0) / speeds.length;
  const peak = Math.max(...speeds);
  return buildVelocityMetricsFromRepVelocities({
    source: "bar_path",
    confidence,
    repVelocities: [normalizeRepVelocityMetric(1, avg, peak, confidence)],
    warning: null,
  });
}
