import type { VelocityMetrics } from "@/lib/analysis/velocity-metrics";
import {
  buildVelocityMetricsFromRepVelocities,
  normalizeRepVelocityMetric,
  unavailableVelocityMetrics,
} from "@/lib/analysis/velocity-metrics";

interface KeypointSample {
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
  const structured =
    typeof payload.structuredMovementData === "object" && payload.structuredMovementData
      ? (payload.structuredMovementData as Record<string, unknown>)
      : null;
  const fromStructured = structured ? toFiniteNumber(structured.scaleMetersPerUnit) : null;
  return fromStructured && fromStructured > 0 ? fromStructured : null;
}

function readLandmarkValue(
  landmarks: Record<string, unknown>,
  key: string
): Record<string, unknown> | null {
  const candidate = landmarks[key];
  return candidate && typeof candidate === "object"
    ? (candidate as Record<string, unknown>)
    : null;
}

function deriveLandmarkYAndConfidence(
  landmarks: Record<string, unknown>
): { y: number; confidence: number } | null {
  const pairs: Array<[string, string]> = [
    ["left_wrist", "right_wrist"],
    ["left_hip", "right_hip"],
    ["left_shoulder", "right_shoulder"],
    ["left_knee", "right_knee"],
  ];
  for (const [leftKey, rightKey] of pairs) {
    const left = readLandmarkValue(landmarks, leftKey);
    const right = readLandmarkValue(landmarks, rightKey);
    const leftY = left ? toFiniteNumber(left.y) : null;
    const rightY = right ? toFiniteNumber(right.y) : null;
    if (leftY == null && rightY == null) continue;
    const y =
      leftY != null && rightY != null ? (leftY + rightY) / 2 : (leftY ?? rightY ?? 0);
    const leftConf = left ? toFiniteNumber(left.visibility) : null;
    const rightConf = right ? toFiniteNumber(right.visibility) : null;
    const confidence = clamp01(
      leftConf != null && rightConf != null
        ? (leftConf + rightConf) / 2
        : (leftConf ?? rightConf ?? 0.65)
    );
    return { y, confidence };
  }

  for (const value of Object.values(landmarks)) {
    if (!value || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    const y = toFiniteNumber(row.y);
    if (y == null) continue;
    const confidence = clamp01(toFiniteNumber(row.visibility) ?? 0.55);
    return { y, confidence };
  }
  return null;
}

function parsePoseFrames(payload: Record<string, unknown>): Array<Record<string, unknown>> {
  const direct = Array.isArray(payload.poseFrames) ? payload.poseFrames : [];
  const keypoints = Array.isArray(payload.keypoints) ? payload.keypoints : [];
  const nested =
    typeof payload.structuredMovementData === "object" && payload.structuredMovementData
      ? Array.isArray((payload.structuredMovementData as Record<string, unknown>).keypoints)
        ? ((payload.structuredMovementData as Record<string, unknown>).keypoints as Array<Record<string, unknown>>)
        : []
      : [];
  return [...direct, ...keypoints, ...nested].filter(
    (frame): frame is Record<string, unknown> => !!frame && typeof frame === "object"
  );
}

export function extractKeypointVelocityMetrics(
  payload: Record<string, unknown>
): VelocityMetrics | null {
  const scaleMetersPerUnit = resolveScaleMetersPerUnit(payload);
  if (scaleMetersPerUnit == null) return null;

  const frames = parsePoseFrames(payload);
  if (frames.length < 2) return null;

  const samples: KeypointSample[] = [];
  for (const frame of frames) {
    const tMs =
      toFiniteNumber(frame.timestampMs) ??
      toFiniteNumber(frame.tMs) ??
      toFiniteNumber(frame.timeMs) ??
      null;
    const landmarks =
      frame.landmarks && typeof frame.landmarks === "object"
        ? (frame.landmarks as Record<string, unknown>)
        : null;
    if (tMs == null || landmarks == null) continue;
    const read = deriveLandmarkYAndConfidence(landmarks);
    if (!read) continue;
    samples.push({
      tMs,
      yMeters: read.y * scaleMetersPerUnit,
      confidence: read.confidence,
    });
  }

  if (samples.length < 2) return null;
  samples.sort((a, b) => a.tMs - b.tMs);

  const speeds: number[] = [];
  const confidences: number[] = [];
  for (let i = 1; i < samples.length; i += 1) {
    const prev = samples[i - 1];
    const next = samples[i];
    const dtSec = (next.tMs - prev.tMs) / 1000;
    if (dtSec <= 0) continue;
    const speedMps = Math.abs(next.yMeters - prev.yMeters) / dtSec;
    if (!Number.isFinite(speedMps) || speedMps <= 0 || speedMps > 8) continue;
    speeds.push(speedMps);
    confidences.push((prev.confidence + next.confidence) / 2);
  }

  if (speeds.length === 0) {
    return unavailableVelocityMetrics(
      0.45,
      "Keypoint motion exists but the frame sequence is too noisy for safe velocity."
    );
  }

  const confidence =
    confidences.length > 0
      ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length
      : 0.6;
  if (confidence < 0.55) {
    return unavailableVelocityMetrics(
      confidence,
      "Keypoint visibility is low, so velocity is hidden to avoid overconfidence."
    );
  }

  const avg = speeds.reduce((sum, value) => sum + value, 0) / speeds.length;
  const peak = Math.max(...speeds);
  return buildVelocityMetricsFromRepVelocities({
    source: "pose",
    confidence,
    repVelocities: [normalizeRepVelocityMetric(1, avg, peak, confidence)],
    warning: null,
  });
}
