/** Building metric values: measured with evidence, or abstained with a reason. */

import type { AbstainReason, CalibrationStatus, MeasurementUnit, MetricValue } from "./types";

export interface MetricSpecLite {
  id: string;
  label: string;
  unit: MeasurementUnit;
  method: string;
}

const round = (v: number, dp = 4) => Math.round(v * 10 ** dp) / 10 ** dp;

export function measured(
  spec: MetricSpecLite,
  value: number,
  opts: {
    confidence: number;
    evidence: number[];
    unit?: MeasurementUnit;
    uncertainty?: { plusMinus: number; basis: string };
    calibration?: CalibrationStatus;
  }
): MetricValue {
  return {
    metricId: spec.id,
    label: spec.label,
    unit: opts.unit ?? spec.unit,
    status: "measured",
    value: round(value),
    confidence: round(Math.max(0, Math.min(1, opts.confidence)), 3),
    ...(opts.uncertainty ? { uncertainty: { plusMinus: round(opts.uncertainty.plusMinus), basis: opts.uncertainty.basis } } : {}),
    evidenceTimestampsMs: [...new Set(opts.evidence.map((t) => round(t, 1)))].sort((a, b) => a - b),
    method: spec.method,
    ...(opts.calibration ? { calibration: opts.calibration } : {}),
  };
}

export function abstained(spec: MetricSpecLite, reason: AbstainReason, detail: string, unit?: MeasurementUnit): MetricValue {
  return {
    metricId: spec.id,
    label: spec.label,
    unit: unit ?? spec.unit,
    status: "abstained",
    value: null,
    abstainReason: reason,
    abstainDetail: detail,
    confidence: 0,
    evidenceTimestampsMs: [],
    method: spec.method,
  };
}

/** Smallest denominator accepted for a velocity-loss calculation, in the velocity's unit. */
export const MIN_VELOCITY_FOR_LOSS = 0.05;

/**
 * Velocity loss between the first and last rep: 100 × (first − last) / first.
 * Rejects missing, non-finite, negative or near-zero first velocities.
 */
export function velocityLossPercent(
  first: number | null | undefined,
  last: number | null | undefined,
  minFirst = MIN_VELOCITY_FOR_LOSS
): { ok: true; value: number } | { ok: false; reason: AbstainReason; detail: string } {
  if (first == null || last == null || !Number.isFinite(first) || !Number.isFinite(last)) {
    return { ok: false, reason: "too_few_frames", detail: "First or last rep velocity is missing." };
  }
  if (first < minFirst) {
    return { ok: false, reason: "invalid_denominator", detail: `First-rep velocity ${first} is below ${minFirst}; the ratio would be meaningless.` };
  }
  if (last < 0) return { ok: false, reason: "invalid_denominator", detail: "Last-rep velocity is negative." };
  return { ok: true, value: (100 * (first - last)) / first };
}

/** Coefficient of variation in percent; null for fewer than 2 values or a near-zero mean. */
export function cvPercent(values: readonly number[]): number | null {
  const v = values.filter(Number.isFinite);
  if (v.length < 2) return null;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  if (Math.abs(m) < 1e-9) return null;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
  return (100 * sd) / Math.abs(m);
}
