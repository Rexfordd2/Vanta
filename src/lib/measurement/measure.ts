/**
 * measureSession: one versioned measurement record from a capture session and a
 * movement profile. Deterministic: the same session, profile and inputs give the same
 * record apart from createdAt.
 */

import type { MotionCaptureSession } from "@/lib/motion-capture/types";
import { METRICS, type MetricId, type MetricSpec } from "./catalog";

const RHYTHM_METRICS: MetricId[] = ["beat_offset_mean_abs_ms", "beat_offset_sd_ms", "beats_on_time_pct"];
import { buildContext, meetsRate, repContext, type MeasureContext } from "./context";
import {
  analyzeAcceleration,
  analyzeCyclic,
  analyzeDeceleration,
  analyzeDirectionChange,
  analyzeGait,
  analyzeJump,
  analyzeLanding,
  analyzeSprint,
  type AnalyzerOutput,
  type MeasureInputs,
} from "./analyzers";
import { abstained } from "./metric";
import type { MeasurementProfile } from "./profile-types";
import {
  MEASUREMENT_ENGINE_VERSION,
  MEASUREMENT_SCHEMA_VERSION,
  type AbstainReason,
  type MeasurementRecord,
  type MetricValue,
} from "./types";

function listedMetrics(p: MeasurementProfile, inputs: MeasureInputs): MetricSpec[] {
  const ids: MetricId[] = p.metrics.filter((id) => id !== "bar_mean_concentric_velocity" || inputs.barSpeedRequested);
  // Beat Drop measures rhythm on cyclic profiles that don't list it for their own challenge.
  if (p.family === "cyclic" && (inputs.rhythm || inputs.beats)) {
    for (const id of RHYTHM_METRICS) if (!ids.includes(id)) ids.push(id);
  }
  return ids.map((id) => METRICS[id]).filter((s) => s.level === "attempt");
}

function analyze(ctx: MeasureContext, p: MeasurementProfile, inputs: MeasureInputs): AnalyzerOutput {
  switch (p.family) {
    case "cyclic":
      return analyzeCyclic(ctx, p, inputs);
    case "acceleration":
      return analyzeAcceleration(ctx, p, inputs);
    case "sprint":
      return analyzeSprint(ctx);
    case "gait":
      return analyzeGait(ctx);
    case "jump":
      return analyzeJump(ctx, p, inputs);
    case "landing":
      return analyzeLanding(ctx);
    case "direction_change":
      return analyzeDirectionChange(ctx, p, inputs);
    case "deceleration":
      return analyzeDeceleration(ctx);
    case "device_clock":
      return { events: [], reps: [], metrics: new Map(), abstentions: [{ reason: "not_applicable", detail: "React is timed by the device clock; video doesn't time it." }] };
  }
}

export function measureSession(
  session: MotionCaptureSession,
  profile: MeasurementProfile,
  inputs: MeasureInputs = {},
  now: () => Date = () => new Date()
): MeasurementRecord {
  const ctx = buildContext(session, { view: inputs.view, calibration: inputs.calibration });
  // Rep counting also uses frames where only body points it doesn't follow are outside the
  // picture, so its frame count and sample rate are judged on those frames.
  const used = profile.family === "cyclic" && profile.cyclic ? repContext(ctx, [profile.cyclic.point, ...(profile.cyclic.joint ?? [])]) : ctx;
  const specs = listedMetrics(profile, inputs);
  const abstentions: MeasurementRecord["abstentions"] = [];
  let out: AnalyzerOutput | null = null;

  const blockAll = (reason: AbstainReason, detail: string) => abstentions.push({ reason, detail });
  if (profile.family !== "device_clock") {
    if (used.frames.length < profile.confidence.minFramesUsed) blockAll("too_few_frames", `${used.frames.length} usable frames; at least ${profile.confidence.minFramesUsed} are needed.`);
    else if (ctx.view !== "unknown" && !profile.supportedViews.includes(ctx.view)) blockAll("view_not_supported", `${profile.label} isn't measured from a ${ctx.view} view.`);
    else if (!meetsRate(used.rateHz, profile.minSampleRateHz)) blockAll("sample_rate_too_low", `${used.rateHz.toFixed(1)} Hz; ${profile.label} needs ${profile.minSampleRateHz} Hz.`);
    else if (!ctx.bodyLengthPx) blockAll("landmarks_not_visible", "Shoulder, hip, knee and ankle weren't visible together on enough frames to set a body scale.");
  }
  if (!abstentions.length) out = analyze(ctx, profile, inputs);
  if (out) abstentions.push(...out.abstentions);

  const fallbackReason: AbstainReason = abstentions[0]?.reason ?? "event_not_observed";
  const fallbackDetail = abstentions[0]?.detail ?? "Not measured.";
  const attemptMetrics: MetricValue[] = specs.map((s) => {
    const got = out?.metrics.get(s.id);
    if (got) return got;
    if (s.needs === "bar_detector") return abstained(s, "no_validated_detector", "No validated bar tracker; bar speed isn't inferred from wrists.");
    if (s.needs === "validated_jump_method") return abstained(s, "no_validated_method", "Needs a validated method.");
    return abstained(s, fallbackReason, fallbackDetail);
  });

  // Keep only the rep metrics this profile lists.
  const allowed = new Set<string>(specs.map((s) => s.id).concat(profile.metrics));
  const reps = (out?.reps ?? []).map((r) => ({ ...r, metrics: r.metrics.filter((m) => allowed.has(m.metricId)) }));

  const measuredCount = attemptMetrics.filter((m) => m.status === "measured").length;
  return {
    schemaVersion: MEASUREMENT_SCHEMA_VERSION,
    engineVersion: MEASUREMENT_ENGINE_VERSION,
    createdAt: now().toISOString(),
    profileId: profile.id,
    profileVersion: profile.version,
    status: measuredCount === 0 ? "abstained" : measuredCount === attemptMetrics.length ? "measured" : "partial",
    source: {
      captureSchemaVersion: session.schemaVersion,
      provider: { id: session.provider.id, model: session.provider.model, modelVersion: session.provider.modelVersion, runtimeVersion: session.provider.runtimeVersion },
      video: { durationMs: session.video.durationMs, displayWidth: session.video.displayWidth, displayHeight: session.video.displayHeight, sourceFrameRateHz: session.video.sourceFrameRateHz },
      view: ctx.view,
      framesAvailable: ctx.framesAvailable,
      framesUsed: used.frames.length,
      framesExcludedPartial: used.framesExcludedPartial,
      framesExcludedReversed: ctx.framesExcludedReversed,
      sampleRateHz: Math.round(used.rateHz * 100) / 100,
    },
    bodyLengthPx: ctx.bodyLengthPx == null ? null : Math.round(ctx.bodyLengthPx * 10) / 10,
    calibration: ctx.calibration,
    events: (out?.events ?? []).sort((a, b) => a.timestampMs - b.timestampMs),
    reps,
    attemptMetrics,
    abstentions,
  };
}
