/**
 * Overlay layers that come from the measurement record and the V2 score: rep counter,
 * phase markers, events, timing, deviations and calibrated velocity.
 *
 * Every marker sits at a timestamp the measurement engine itself recorded. Event times
 * carry their ± uncertainty, and estimated events say so.
 */

import type { EventKind, MeasuredEvent, MeasurementRecord, MetricValue } from "@/lib/measurement/types";
import { judgeValues, type ValueJudgement } from "@/lib/scoring-v2/score";
import type { ScoreInputs, V2ScoreResult } from "@/lib/scoring-v2/types";
import { criterionStatus, type VisionStatus } from "./status";

export const EVENT_LABELS: Record<EventKind, string> = {
  movement_onset: "Movement starts",
  foot_contact_start: "Foot contact",
  foot_contact_end: "Foot off",
  takeoff: "Takeoff",
  landing: "Landing",
  stabilized: "Stable",
  direction_change: "Direction change",
  stop: "Stop",
  rep_top: "Top",
  rep_bottom: "Bottom",
};

export const PHASE_LABELS: Record<string, string> = {
  eccentric: "Lowering",
  bottom: "Bottom",
  bottom_pause: "Bottom pause",
  concentric: "Rising",
  top: "Top",
  preparation: "Preparation",
  flight: "Flight",
  landing: "Landing",
  contact: "Contact",
  ground_contact: "Ground contact",
  drive: "Drive",
};

export function phaseLabel(id: string): string {
  return PHASE_LABELS[id] ?? id.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export interface RepState {
  /** Reps whose end time has passed. */
  completed: number;
  total: number;
  /** 1-based number of the rep in progress at this moment, or null between reps. */
  current: number | null;
  phase: { id: string; label: string; startMs: number; endMs: number } | null;
}

export function repStateAt(record: MeasurementRecord | null, tMs: number): RepState {
  if (!record) return { completed: 0, total: 0, current: null, phase: null };
  const reps = record.reps;
  const completed = reps.filter((r) => r.endMs <= tMs).length;
  const curIdx = reps.findIndex((r) => r.startMs <= tMs && tMs < r.endMs);
  const cur = curIdx >= 0 ? reps[curIdx] : null;
  const ph = cur?.phases.find((p) => p.startMs <= tMs && tMs < p.endMs) ?? null;
  return {
    completed,
    total: reps.length,
    current: cur ? curIdx + 1 : null,
    phase: ph ? { id: ph.phaseId, label: phaseLabel(ph.phaseId), startMs: ph.startMs, endMs: ph.endMs } : null,
  };
}

/** Events whose uncertainty window overlaps [tMs - holdMs, tMs]: shown briefly after they happen. */
export function eventsAt(record: MeasurementRecord | null, tMs: number, holdMs = 400): MeasuredEvent[] {
  if (!record) return [];
  return record.events.filter((e) => e.timestampMs - e.uncertaintyMs <= tMs && tMs <= e.timestampMs + e.uncertaintyMs + holdMs);
}

export function eventText(e: MeasuredEvent): string {
  const pm = e.uncertaintyMs > 0 ? ` ±${Math.round(e.uncertaintyMs)} ms` : "";
  return `${EVENT_LABELS[e.kind]}${pm}${e.estimate ? " (estimate)" : ""}`;
}

export type TimelineMarker =
  | { kind: "rep"; startMs: number; endMs: number; label: string }
  | { kind: "phase"; startMs: number; endMs: number; label: string; repIndex: number }
  | { kind: "event"; tMs: number; uncertaintyMs: number; label: string; estimate: boolean }
  | { kind: "deviation"; tMs: number; label: string; status: VisionStatus };

export interface Deviation {
  criterionId: string;
  label: string;
  repNumber: number | null;
  /** The frame the value was read from (key evidence timestamp). */
  tMs: number;
  /** First and last frames the value used. */
  spanMs: [number, number];
  value: number;
  unit: string;
  threshold: number | null;
  status: VisionStatus;
  text: string;
}

export function keyTimestamp(m: MetricValue): number | null {
  const ts = m.evidenceTimestampsMs;
  if (!ts.length) return null;
  // Evidence lists first, last and key frames; the key frame is the middle entry when present.
  return ts.length >= 3 ? ts[Math.floor(ts.length / 2)] : ts[0];
}

function fmt(v: number, unit: string): string {
  if (unit === "deg") return `${Math.round(v)}°`;
  if (unit === "s") return `${v.toFixed(2)} s`;
  if (unit === "ms") return `${Math.round(v)} ms`;
  if (unit === "percent") return `${Math.round(v)}%`;
  return `${Math.round(v * 100) / 100} ${unit}`;
}

function judgementStatus(j: ValueJudgement, primaryCriterionId: string | null): VisionStatus {
  if (j.status === "low_confidence") return "unavailable";
  return criterionStatus({ status: j.status, withinErrorBand: j.withinErrorBand }, { isPrimaryCorrection: j.criterionId === primaryCriterionId });
}

/**
 * Each judged value as a marker on the video at the frame it was measured from. Uses
 * the scorer's own per-value judgements, so the colours can't disagree with the score.
 */
export function deviations(record: MeasurementRecord | null, score: V2ScoreResult | null, inputs: ScoreInputs = {}): Deviation[] {
  if (!record || !score) return [];
  const primary = score.coaching.primaryCorrection?.criterionId ?? null;
  const out: Deviation[] = [];
  for (const j of judgeValues(record, inputs)) {
    const t = keyTimestamp(j.metric);
    if (t == null || j.metric.value == null) continue;
    const ts = j.metric.evidenceTimestampsMs;
    const status = judgementStatus(j, primary);
    const valueText = fmt(j.metric.value, j.metric.unit);
    const target =
      j.threshold == null ? "" : j.rule === "at_least" ? ` (target ≥ ${fmt(j.threshold, j.metric.unit)})` : j.rule === "at_most" ? ` (target ≤ ${fmt(j.threshold, j.metric.unit)})` : ` (target ${fmt(j.threshold, j.metric.unit)})`;
    out.push({
      criterionId: j.criterionId,
      label: j.label,
      repNumber: j.repIndex == null ? null : j.repIndex + 1,
      tMs: t,
      spanMs: [Math.min(...ts), Math.max(...ts)],
      value: j.metric.value,
      unit: j.metric.unit,
      threshold: j.threshold,
      status,
      text: status === "unavailable" ? `${j.label}: ${valueText}, low confidence, not judged` : `${j.label}: ${valueText}${target}`,
    });
  }
  return out.sort((a, b) => a.tMs - b.tMs);
}

/** Deviations whose evidence span covers this moment (held briefly so they can be read). */
export function deviationsAt(list: readonly Deviation[], tMs: number, holdMs = 600): Deviation[] {
  return list.filter((d) => d.spanMs[0] <= tMs && tMs <= Math.max(d.spanMs[1], d.tMs) + holdMs);
}

export function timelineMarkers(record: MeasurementRecord | null, devs: readonly Deviation[] = []): TimelineMarker[] {
  if (!record) return [];
  const out: TimelineMarker[] = [];
  record.reps.forEach((r, i) => {
    out.push({ kind: "rep", startMs: r.startMs, endMs: r.endMs, label: `Rep ${i + 1}` });
    for (const p of r.phases) out.push({ kind: "phase", startMs: p.startMs, endMs: p.endMs, label: phaseLabel(p.phaseId), repIndex: i });
  });
  for (const e of record.events) {
    if (e.kind === "rep_top" || e.kind === "rep_bottom") continue;
    out.push({ kind: "event", tMs: e.timestampMs, uncertaintyMs: e.uncertaintyMs, label: EVENT_LABELS[e.kind], estimate: e.estimate });
  }
  for (const d of devs) if (d.status !== "within") out.push({ kind: "deviation", tMs: d.tMs, label: d.label, status: d.status });
  return out;
}

export interface VelocityReading {
  label: string;
  text: string;
  calibrated: boolean;
}

/**
 * Speeds in metres per second, only when the scale is calibrated or approximate.
 * Body-length speeds are relative and labelled that way; nothing is converted to metres
 * without a scale.
 */
export function velocityReadings(record: MeasurementRecord | null): VelocityReading[] {
  if (!record) return [];
  const out: VelocityReading[] = [];
  for (const m of record.attemptMetrics) {
    if (m.status !== "measured" || m.value == null) continue;
    if (m.unit === "m_per_s" && (m.calibration === "calibrated" || m.calibration === "approximate")) {
      out.push({ label: m.label, text: `${m.value.toFixed(2)} m/s${m.calibration === "approximate" ? " (approximate scale)" : ""}`, calibrated: true });
    } else if (m.unit === "bl_per_s") {
      out.push({ label: m.label, text: `${m.value.toFixed(2)} body lengths/s (not calibrated to metres)`, calibrated: false });
    }
  }
  return out;
}

/** Elapsed time from the recorded movement onset, when the record has one. */
export function elapsedFromOnset(record: MeasurementRecord | null, tMs: number): number | null {
  const onset = record?.events.find((e) => e.kind === "movement_onset");
  if (!onset || tMs < onset.timestampMs) return null;
  return tMs - onset.timestampMs;
}
