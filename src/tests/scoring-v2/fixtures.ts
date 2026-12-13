import { METRICS } from "@/lib/measurement/catalog";
import { PROFILES_BY_ID } from "@/lib/measurement/profiles";
import { MEASUREMENT_ENGINE_VERSION, MEASUREMENT_SCHEMA_VERSION, type AbstainReason, type MeasurementRecord, type MetricValue } from "@/lib/measurement/types";
import type { CameraView } from "@/lib/motion-capture/types";

type Val = number | { value: number; confidence?: number; plusMinus?: number } | { abstain: AbstainReason };

export function mv(metricId: string, v: Val): MetricValue {
  const spec = (METRICS as Record<string, { label: string; unit: MetricValue["unit"] }>)[metricId];
  if (!spec) throw new Error(`unknown metric ${metricId}`);
  const base = { metricId, label: spec.label, unit: spec.unit, evidenceTimestampsMs: [], method: "fixture" };
  if (typeof v === "object" && "abstain" in v) return { ...base, status: "abstained", value: null, abstainReason: v.abstain, abstainDetail: `fixture: ${v.abstain}`, confidence: 0 };
  const o = typeof v === "number" ? { value: v } : v;
  return { ...base, status: "measured", value: o.value, confidence: o.confidence ?? 0.95, ...(o.plusMinus ? { uncertainty: { plusMinus: o.plusMinus, basis: "fixture" } } : {}) };
}

/**
 * A measurement record for scoring tests. Attempt metrics the profile lists but the
 * fixture doesn't give are recorded as abstained (event_not_observed).
 */
export function record(
  profileId: string,
  attempt: Record<string, Val> = {},
  reps: Array<Record<string, Val>> = [],
  opts: { view?: CameraView; rateHz?: number } = {}
): MeasurementRecord {
  const p = PROFILES_BY_ID.get(profileId);
  if (!p) throw new Error(`no profile ${profileId}`);
  const attemptIds = new Set<string>([...p.metrics.filter((id) => METRICS[id].level === "attempt"), ...Object.keys(attempt)]);
  return {
    schemaVersion: MEASUREMENT_SCHEMA_VERSION,
    engineVersion: MEASUREMENT_ENGINE_VERSION,
    createdAt: "2026-12-13T00:00:00.000Z",
    profileId,
    profileVersion: p.version,
    status: "partial",
    source: {
      captureSchemaVersion: "fixture",
      provider: { id: "fixture", model: "fixture", modelVersion: "1", runtimeVersion: "1" },
      video: { durationMs: 5000, displayWidth: 1080, displayHeight: 1920, sourceFrameRateHz: opts.rateHz ?? 30 },
      view: opts.view ?? "sagittal",
      framesAvailable: 150,
      framesUsed: 150,
      framesExcludedPartial: 0,
      sampleRateHz: opts.rateHz ?? 30,
    },
    bodyLengthPx: 800,
    calibration: { method: "none", status: "uncalibrated", metresPerPixel: null, relativeUncertainty: null, notes: [] },
    events: [],
    reps: reps.map((r, i) => ({ index: i, startMs: i * 1000, endMs: i * 1000 + 900, phases: [], metrics: Object.entries(r).map(([k, v]) => mv(k, v)) })),
    attemptMetrics: [...attemptIds].map((id) => mv(id, attempt[id] ?? { abstain: "event_not_observed" })),
    abstentions: [],
  };
}
