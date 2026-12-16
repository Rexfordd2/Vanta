/**
 * Versioned measurement records (Vanta V2 Phase 2).
 *
 * Every number here is computed deterministically from captured landmarks and their
 * real frame timestamps. Nothing is estimated by a language model, nothing is filled in
 * across gaps, and a metric that can't be measured is recorded as abstained with a
 * reason instead of being given a value.
 */

import type { CameraView } from "@/lib/motion-capture/types";

export const MEASUREMENT_SCHEMA_VERSION = "vanta.measurement.v2.0" as const;
export const MEASUREMENT_ENGINE_VERSION = "2.1.4-phase3" as const;

/**
 * Units. Without a physical calibration, distances are in body lengths (BL): the
 * athlete's own shoulder→hip→knee→ankle segment length, measured in the same clip.
 */
export type MeasurementUnit =
  | "deg"
  | "s"
  | "ms"
  | "hz"
  | "steps_per_s"
  | "count"
  | "percent"
  | "ratio"
  | "bl"
  | "bl_per_s"
  | "m"
  | "m_per_s";

export type CalibrationMethod =
  | "none"
  | "reference_object"
  | "distance_markers"
  | "athlete_height"
  | "camera_calibration"
  | "connected_hardware";

export type CalibrationStatus = "calibrated" | "approximate" | "uncalibrated" | "failed";

export type MeasurementLevel = "rep" | "event" | "attempt";

export type AbstainReason =
  | "landmarks_not_visible"
  | "too_few_frames"
  | "sample_rate_too_low"
  | "event_not_observed"
  | "no_still_start"
  | "calibration_required"
  | "calibration_failed"
  | "no_validated_detector"
  | "no_validated_method"
  | "input_not_provided"
  | "exercise_unspecified"
  | "view_not_supported"
  | "invalid_denominator"
  | "not_applicable";

export interface MetricValue {
  metricId: string;
  label: string;
  unit: MeasurementUnit;
  status: "measured" | "abstained";
  value: number | null;
  abstainReason?: AbstainReason;
  abstainDetail?: string;
  /** 0–1: share of the needed landmark observations that were present and visible. */
  confidence: number;
  /** ± half-width when the method has a known resolution limit (e.g. one frame interval). */
  uncertainty?: { plusMinus: number; basis: string };
  /** Frame times the value was computed from (first, last and key frames; not every frame). */
  evidenceTimestampsMs: number[];
  /** Which formula in the registry produced it. */
  method: string;
  /** Set when the value is in metres and the scale came from an approximate method. */
  calibration?: CalibrationStatus;
}

export type EventKind =
  | "movement_onset"
  | "foot_contact_start"
  | "foot_contact_end"
  | "takeoff"
  | "landing"
  | "stabilized"
  | "direction_change"
  | "stop"
  | "rep_top"
  | "rep_bottom";

export interface MeasuredEvent {
  kind: EventKind;
  timestampMs: number;
  /** ± ms: half the local frame interval on each side of the detected transition. */
  uncertaintyMs: number;
  /** Events derived from foot position are estimates; the record says so. */
  estimate: boolean;
  detail?: Record<string, number | string>;
}

export interface PhaseSpan {
  phaseId: string;
  startMs: number;
  endMs: number;
}

export interface RepRecord {
  index: number;
  startMs: number;
  endMs: number;
  phases: PhaseSpan[];
  metrics: MetricValue[];
}

export interface CalibrationResult {
  method: CalibrationMethod;
  status: CalibrationStatus;
  /** Metres per display pixel when status is calibrated or approximate. */
  metresPerPixel: number | null;
  /** Relative ± uncertainty of the scale, when known (0.2 = ±20%). */
  relativeUncertainty: number | null;
  notes: string[];
}

export interface MeasurementRecord {
  schemaVersion: typeof MEASUREMENT_SCHEMA_VERSION;
  engineVersion: typeof MEASUREMENT_ENGINE_VERSION;
  createdAt: string;
  profileId: string;
  profileVersion: string;
  /** Overall: measured (all attempt metrics measured), partial, or abstained (none). */
  status: "measured" | "partial" | "abstained";
  source: {
    captureSchemaVersion: string;
    provider: { id: string; model: string; modelVersion: string; runtimeVersion: string };
    video: { durationMs: number; displayWidth: number; displayHeight: number; sourceFrameRateHz: number };
    view: CameraView;
    framesAvailable: number;
    framesUsed: number;
    framesExcludedPartial: number;
    /** Side-view frames whose skeleton faced the opposite way to the rest of the clip (see context.ts). */
    framesExcludedReversed?: number;
    /** Median sample rate of the frames used. */
    sampleRateHz: number;
  };
  bodyLengthPx: number | null;
  calibration: CalibrationResult;
  events: MeasuredEvent[];
  reps: RepRecord[];
  attemptMetrics: MetricValue[];
  /** Record-level reasons something could not be measured at all. */
  abstentions: Array<{ reason: AbstainReason; detail: string }>;
}
