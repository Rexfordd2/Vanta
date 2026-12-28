/**
 * Rep Analysis: splits an uploaded clip's pose frames into reps and reads each
 * rep with the existing scoring engine, phase segmentation and capture gate.
 *
 * It runs no pose model. The frames come from the existing client pose
 * extractor, already on the device. It adds no fault rules, joint limits or
 * score weights:
 * - Reps are found the way the live coach engine finds them: a rolling window
 *   of pose, handed to the existing phase segmentation, cut at each complete
 *   rep (same window, gap and landmark-share settings as LIVE_COACH_TIMING).
 * - Each rep's score is the existing scoring engine's total for that rep's
 *   frames. The production grade for the whole clip is not touched.
 * - Checks are the exercise's existing fault definitions: seen, not seen, or
 *   waiting when the fault's metric was not measured.
 * - The verdict is the existing cue for the highest-priority fault, with the
 *   measured metric and the registry's own detection boundary as the target.
 *
 * A rep is "not scored", with the reason, when required points are missing,
 * the capture gate says recapture or is below the published confidence level,
 * or the engine itself declines to publish. Nothing is guessed.
 */

import { productionHybridAdapter } from "@/modules/analysis-adapters/production-adapter";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { getPrimaryCueForFault } from "@/modules/cues/library";
import { getFaultById, getFaultsForMovement } from "@/modules/faults/registry";
import { assessJointMapCapture } from "@/modules/joint-map/observability";
import { segmentMovementPhases } from "@/modules/joint-map/phase-segmentation";
import { LIVE_COACH_TIMING, type LiveCoachAnalyze, type LiveCoachAssess, type LiveCoachSegment } from "@/lib/capture/live-coach-engine";
import { getLiveCoachRequiredLandmarks } from "@/lib/capture/live-coach-exercises";
import { measureHeightScale, measureStandingSpan, type HeightScaleResult } from "@/lib/rep-analysis/height-scale";
import { centrePoint, median, type VideoSize } from "@/lib/rep-analysis/rep-geometry";
import {
  cmAllowedForView,
  getRepAnalysisAvailability,
  getRepAnalysisExercise,
  getRepAnalysisPhases,
  type RepAnalysisAvailability,
  type RepAnalysisExercise,
} from "@/lib/rep-analysis/rep-analysis-exercises";
import type { AnalysisCameraAngle, MovementScoringResult } from "@/types/analysis";
import type { MetricScore } from "@/types/scoring";
import type { DetectedFault, FaultSeverity } from "@/types/faults";
import type { MovementId } from "@/types/movements";

export const REP_ANALYSIS_VERSION = "rep-analysis-v1";

/** The existing adapter publishes medium confidence and up; below this a rep is not scored. Same as the live coach. */
export const REP_CONFIDENCE_FLOOR = 55;
/** Median gap between frames above this and timing numbers are not shown. Sampling bookkeeping, not physiology. */
export const MAX_TIMING_RESOLUTION_MS = 200;
/** A speed is only worked out across neighbours closer together than this. */
const MAX_SPEED_SPAN_MS = 400;
/** Frames at the start of a rep window averaged for its starting position. */
const BASELINE_FRAMES = 3;

const SEVERITY_WEIGHT: Record<FaultSeverity, number> = { critical: 3, major: 2, minor: 1 };

export type TravelUnit = "cm" | "percent_height";

export interface TravelSample {
  timestampMs: number;
  /** Up is positive. Centimetres, or percent of standing height when cm does not hold. */
  value: number | null;
  /** Per second in the same unit; m/s when the unit is cm. Up is positive. */
  speed: number | null;
}

export interface RepTimedValue {
  label: string;
  seconds: number | null;
  reason?: string;
}

export interface RepNumbers {
  lowering: RepTimedValue | null;
  pause: RepTimedValue | null;
  lift: RepTimedValue | null;
  peakSpeed: number | null;
  averageLoweringSpeed: number | null;
  reason?: string;
}

export type RepCheckStatus = "pass" | "fail" | "waiting";

export interface RepCheck {
  faultId: string;
  label: string;
  status: RepCheckStatus;
  reason?: string;
}

export interface RepPhaseMark {
  id: string;
  label: string;
  timestampMs: number;
}

export interface AnalyzedRep {
  index: number;
  startMs: number;
  endMs: number;
  /** Where tapping the rep card moves the video: the first phase event, or the window start. */
  jumpToMs: number;
  phases: RepPhaseMark[];
  scored: boolean;
  notScoredReason: string | null;
  score: number | null;
  /** The capture gate's cap for this rep, 0 to 100. */
  trackingConfidence: number;
  /** The engine's own confidence in its result, 0 to 100, when it ran. */
  analysisConfidence: number | null;
  faults: DetectedFault[];
  metricScores: MetricScore[];
  numbers: RepNumbers;
  checks: RepCheck[];
}

export interface RepVerdict {
  tone: "fix" | "good" | "none";
  text: string;
  faultId?: string;
  cueId?: string;
  measured?: string;
  target?: string;
  repsSeen?: number;
}

export interface AiNote {
  id: string;
  repIndex: number;
  text: string;
  /** The engine's confidence that this fault is present, 0 to 100. */
  confidence: number;
}

export interface RepAnalysis {
  version: string;
  movementId: MovementId;
  cameraAngle: AnalysisCameraAngle;
  availability: RepAnalysisAvailability;
  exercise: RepAnalysisExercise | null;
  phases: { id: string; label: string }[];
  scale: HeightScaleResult;
  cmAllowed: boolean;
  unit: TravelUnit;
  travel: TravelSample[];
  reps: AnalyzedRep[];
  setScore: number | null;
  scoredCount: number;
  verdict: RepVerdict;
  aiNotes: AiNote[];
  /** Median gap between pose frames. */
  timingResolutionMs: number | null;
  notes: string[];
}

export interface RepAnalysisInput {
  movementId: MovementId;
  cameraAngle: AnalysisCameraAngle;
  experimentalAllowed: boolean;
  frames: readonly LandmarkFrame[];
  videoSize: VideoSize | null;
  heightCm: number | null;
  analyze?: LiveCoachAnalyze;
  segment?: LiveCoachSegment;
  assess?: LiveCoachAssess;
}

const defaultAnalyze: LiveCoachAnalyze = ({ movementId, cameraAngle, frames }) =>
  productionHybridAdapter.analyze({
    repId: "rep-analysis",
    movementId,
    cameraAngle,
    rawPayload: { poseFrames: frames },
  }) as MovementScoringResult;

interface RepWindow {
  frames: LandmarkFrame[];
  phases: RepPhaseMark[];
  endMs: number;
}

/**
 * Replays the clip through the live coach's rep detection: a rolling window
 * looked at every evaluateEveryMs, dropped across pose gaps, cut at each
 * complete rep the existing segmentation reports.
 */
export function splitReps(
  frames: readonly LandmarkFrame[],
  movementId: MovementId,
  cameraAngle: AnalysisCameraAngle,
  segment: LiveCoachSegment = segmentMovementPhases
): RepWindow[] {
  const timing = LIVE_COACH_TIMING;
  const sorted = [...frames].sort((a, b) => a.timestampMs - b.timestampMs);
  const reps: RepWindow[] = [];
  let window: LandmarkFrame[] = [];
  let lastEvalMs: number | null = null;
  let lastRepEndMs: number | null = null;

  for (const frame of sorted) {
    const prev = window[window.length - 1];
    if (prev && (frame.timestampMs <= prev.timestampMs || frame.timestampMs - prev.timestampMs > timing.maxFrameGapMs)) {
      window = [];
    }
    window.push(frame);
    const cutoff = frame.timestampMs - timing.windowMs;
    while (window.length > 0 && window[0]!.timestampMs < cutoff) window.shift();

    if (lastEvalMs != null && frame.timestampMs - lastEvalMs < timing.evaluateEveryMs) continue;
    if (window.length < MIN_FRAMES_REQUIRED) continue;
    lastEvalMs = frame.timestampMs;

    const result = segment({ movementId, cameraAngle, frames: window.slice() });
    if (!result.complete || result.events.length === 0) continue;
    const endMs = result.events[result.events.length - 1]!.timestampMs;
    if (lastRepEndMs != null && endMs <= lastRepEndMs) continue;
    lastRepEndMs = endMs;
    reps.push({
      frames: window.filter((f) => f.timestampMs <= endMs),
      phases: result.events.map((e) => ({ id: e.phaseId, label: e.label, timestampMs: e.timestampMs })),
      endMs,
    });
    window = window.filter((f) => f.timestampMs > endMs);
  }
  return reps;
}

function missingLandmarks(frames: readonly LandmarkFrame[], required: readonly string[], share: number): string[] {
  if (frames.length === 0) return [...required];
  return required.filter((name) => {
    let seen = 0;
    for (const frame of frames) if (frame.landmarks[name]) seen += 1;
    return seen / frames.length < share;
  });
}

function readable(name: string): string {
  return name.replace(/_/g, " ");
}

function round(value: number, places: number): number {
  const f = 10 ** places;
  return Math.round(value * f) / f;
}

function timingResolution(frames: readonly LandmarkFrame[]): number | null {
  const gaps: number[] = [];
  for (let i = 1; i < frames.length; i += 1) {
    const gap = frames[i]!.timestampMs - frames[i - 1]!.timestampMs;
    if (gap > 0) gaps.push(gap);
  }
  return median(gaps);
}

/**
 * Hip-centre travel for the whole clip. Each sample is measured against the
 * starting position of the rep it sits in (or the nearest rep before it).
 */
function buildTravel(
  frames: readonly LandmarkFrame[],
  exercise: RepAnalysisExercise,
  windows: readonly RepWindow[],
  size: VideoSize | null,
  scale: HeightScaleResult,
  unit: TravelUnit
): TravelSample[] {
  const none = () => frames.map((f) => ({ timestampMs: f.timestampMs, value: null, speed: null }));
  if (!size || size.height <= 0) return none();
  if (unit === "cm" && !scale.ok) return none();
  const standing = measureStandingSpan(frames, size);

  const baselines = windows.map((w) => {
    const ys = w.frames
      .slice(0, BASELINE_FRAMES)
      .map((f) => centrePoint(f, exercise.travelPoints)?.y)
      .filter((y): y is number => y != null);
    return { startMs: w.frames[0]?.timestampMs ?? w.endMs, y: median(ys) };
  });

  // cm per px from the height, or percent of the standing span per px.
  const perPx = unit === "cm" && scale.ok ? scale.scale.cmPerPx : standing.ok ? 100 / standing.span.spanPx : null;

  const samples: TravelSample[] = frames.map((frame) => {
    const centre = centrePoint(frame, exercise.travelPoints);
    let base: number | null = baselines[0]?.y ?? null;
    for (const b of baselines) if (b.startMs <= frame.timestampMs && b.y != null) base = b.y;
    if (!centre || base == null || perPx == null) return { timestampMs: frame.timestampMs, value: null, speed: null };
    return { timestampMs: frame.timestampMs, value: (base - centre.y) * size.height * perPx, speed: null };
  });

  for (let i = 0; i < samples.length; i += 1) {
    const before = samples[i - 1];
    const after = samples[i + 1];
    if (!before || !after || before.value == null || after.value == null) continue;
    const span = after.timestampMs - before.timestampMs;
    if (span <= 0 || span > MAX_SPEED_SPAN_MS) continue;
    const perSecond = ((after.value - before.value) / span) * 1000;
    samples[i]!.speed = unit === "cm" ? perSecond / 100 : perSecond;
  }
  return samples;
}

function phaseTime(phases: readonly RepPhaseMark[], id: string): number | null {
  return phases.find((p) => p.id === id)?.timestampMs ?? null;
}

function travelAt(travel: readonly TravelSample[], timestampMs: number): number | null {
  let best: TravelSample | null = null;
  for (const s of travel) {
    if (s.value == null) continue;
    if (!best || Math.abs(s.timestampMs - timestampMs) < Math.abs(best.timestampMs - timestampMs)) best = s;
  }
  return best?.value ?? null;
}

function buildNumbers(
  exercise: RepAnalysisExercise,
  rep: RepWindow,
  travel: readonly TravelSample[],
  resolutionMs: number | null,
  unit: TravelUnit
): RepNumbers {
  const timingOk = resolutionMs != null && resolutionMs <= MAX_TIMING_RESOLUTION_MS;
  const timed = (def: { label: string; from: string; to: string } | null): RepTimedValue | null => {
    if (!def) return null;
    if (!timingOk) return { label: def.label, seconds: null, reason: "Too few frames per second to time this." };
    const from = phaseTime(rep.phases, def.from);
    const to = phaseTime(rep.phases, def.to);
    if (from == null || to == null || to < from) return { label: def.label, seconds: null, reason: "That phase wasn't found on this rep." };
    return { label: def.label, seconds: round((to - from) / 1000, 2) };
  };

  const startMs = rep.frames[0]?.timestampMs ?? rep.endMs;
  const inRep = travel.filter((s) => s.timestampMs >= startMs && s.timestampMs <= rep.endMs && s.speed != null);
  const peakSpeed = inRep.length > 0 ? round(Math.max(...inRep.map((s) => Math.abs(s.speed!))), 2) : null;

  const lowering = timed(exercise.timing.lowering);
  let averageLoweringSpeed: number | null = null;
  if (lowering?.seconds && exercise.timing.lowering) {
    const a = travelAt(travel, phaseTime(rep.phases, exercise.timing.lowering.from)!);
    const b = travelAt(travel, phaseTime(rep.phases, exercise.timing.lowering.to)!);
    if (a != null && b != null) {
      const perSecond = Math.abs(b - a) / lowering.seconds;
      averageLoweringSpeed = round(unit === "cm" ? perSecond / 100 : perSecond, 2);
    }
  }
  return {
    lowering,
    pause: timed(exercise.timing.pause),
    lift: timed(exercise.timing.lift),
    peakSpeed,
    averageLoweringSpeed,
  };
}

function emptyNumbers(exercise: RepAnalysisExercise, reason: string): RepNumbers {
  const waiting = (def: { label: string } | null): RepTimedValue | null => (def ? { label: def.label, seconds: null, reason } : null);
  return {
    lowering: waiting(exercise.timing.lowering),
    pause: waiting(exercise.timing.pause),
    lift: waiting(exercise.timing.lift),
    peakSpeed: null,
    averageLoweringSpeed: null,
    reason,
  };
}

function buildChecks(movementId: MovementId, result: MovementScoringResult | null, reason: string | null): RepCheck[] {
  const measured = new Set((result?.metricScores ?? []).map((m) => m.metricId));
  const seen = new Set((result?.detectedFaults ?? []).map((f) => f.faultId));
  return getFaultsForMovement(movementId).map((fault) => {
    if (!result || reason) return { faultId: fault.id, label: fault.name, status: "waiting", reason: reason ?? "Not scored." };
    if (!measured.has(fault.metricId)) return { faultId: fault.id, label: fault.name, status: "waiting", reason: "Not measured on this rep." };
    return { faultId: fault.id, label: fault.name, status: seen.has(fault.id) ? "fail" : "pass" };
  });
}

function formatMetric(metric: MetricScore | undefined): string | undefined {
  if (!metric) return undefined;
  const raw = metric.rawValue != null ? `${round(metric.rawValue, 1)}${metric.unit ? ` ${metric.unit}` : ""}, ` : "";
  return `${metric.label}: ${raw}score ${Math.round(metric.score)} of 100`;
}

function buildVerdict(movementId: MovementId, reps: readonly AnalyzedRep[]): RepVerdict {
  const scored = reps.filter((r) => r.scored);
  if (scored.length === 0) {
    return { tone: "none", text: reps.length === 0 ? "No full rep was found in this clip." : "No rep could be scored, so there's no verdict." };
  }
  const tally = new Map<string, { fault: DetectedFault; reps: number; lastRep: AnalyzedRep }>();
  for (const rep of scored) {
    for (const fault of rep.faults) {
      const entry = tally.get(fault.faultId);
      tally.set(fault.faultId, { fault, reps: (entry?.reps ?? 0) + 1, lastRep: rep });
    }
  }
  const ranked = [...tally.values()]
    .map((entry) => {
      const definition = getFaultById(movementId, entry.fault.faultId);
      const cue = getPrimaryCueForFault(movementId, entry.fault.faultId);
      return { ...entry, definition, cue, severity: definition?.severity ?? entry.fault.severity };
    })
    .filter((entry) => entry.cue)
    .sort(
      (a, b) =>
        SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity] ||
        b.reps - a.reps ||
        a.cue!.priority - b.cue!.priority ||
        a.fault.faultId.localeCompare(b.fault.faultId)
    );
  const top = ranked[0];
  if (!top) {
    return { tone: "good", text: `Nothing to fix was flagged on ${scored.length} scored ${scored.length === 1 ? "rep" : "reps"}.` };
  }
  const metric = top.lastRep.metricScores.find((m) => m.metricId === top.fault.metricId);
  const boundary = top.definition?.typicalScoreRange?.[1];
  return {
    tone: "fix",
    text: top.cue!.shortCue ?? top.cue!.athleteCue,
    faultId: top.fault.faultId,
    cueId: top.cue!.id,
    measured: formatMetric(metric),
    target: boundary != null && metric ? `aim for a ${metric.label.toLowerCase()} score above ${boundary}` : undefined,
    repsSeen: top.reps,
  };
}

export function buildRepAnalysis(input: RepAnalysisInput): RepAnalysis {
  const { movementId, cameraAngle } = input;
  const analyze = input.analyze ?? defaultAnalyze;
  const segment = input.segment ?? segmentMovementPhases;
  const assess = input.assess ?? assessJointMapCapture;
  const availability = getRepAnalysisAvailability({
    movementId,
    cameraAngle,
    experimentalAllowed: input.experimentalAllowed,
  });
  const exercise = getRepAnalysisExercise(movementId);
  const phases = getRepAnalysisPhases(movementId);
  const frames = [...input.frames].sort((a, b) => a.timestampMs - b.timestampMs);
  const scale = measureHeightScale(frames, input.heightCm, input.videoSize);
  const cmAllowed = exercise ? cmAllowedForView(exercise, cameraAngle) : false;
  const unit: TravelUnit = cmAllowed && scale.ok ? "cm" : "percent_height";
  const notes: string[] = [];

  const base: RepAnalysis = {
    version: REP_ANALYSIS_VERSION,
    movementId,
    cameraAngle,
    availability,
    exercise,
    phases,
    scale,
    cmAllowed,
    unit,
    travel: [],
    reps: [],
    setScore: null,
    scoredCount: 0,
    verdict: { tone: "none", text: availability.available ? "No full rep was found in this clip." : availability.message },
    aiNotes: [],
    timingResolutionMs: timingResolution(frames),
    notes,
  };
  if (!availability.available || !exercise) return base;

  if (!cmAllowed) notes.push("This camera view can't be converted to centimetres, so distances show as a share of your standing height.");
  else if (!scale.ok) notes.push("Add your height to see distances in centimetres. Until then they show as a share of your standing height.");
  if (base.timingResolutionMs != null && base.timingResolutionMs > MAX_TIMING_RESOLUTION_MS) {
    notes.push("This clip was read at too few frames per second to time each phase.");
  }

  const windows = splitReps(frames, movementId, cameraAngle, segment);
  const travel = buildTravel(frames, exercise, windows, input.videoSize, scale, unit);
  const required = getLiveCoachRequiredLandmarks(movementId);

  const reps: AnalyzedRep[] = windows.map((window, i) => {
    const startMs = window.frames[0]?.timestampMs ?? window.endMs;
    const common = {
      index: i + 1,
      startMs,
      endMs: window.endMs,
      jumpToMs: window.phases[0]?.timestampMs ?? startMs,
      phases: window.phases,
    };
    const captureInput = { movementId, cameraAngle, frames: window.frames };
    const assessment = assess(captureInput);
    const missing = missingLandmarks(window.frames, required, LIVE_COACH_TIMING.requiredLandmarkShare);

    let reason: string | null = null;
    let result: MovementScoringResult | null = null;
    if (missing.length > 0) reason = `Some body points were out of view: ${missing.map(readable).join(", ")}.`;
    else if (assessment.decision === "recapture") reason = assessment.reasons[0] ?? "Tracking was too poor on this rep.";
    else if (assessment.confidenceCap < REP_CONFIDENCE_FLOOR) reason = assessment.reasons[0] ?? "Tracking confidence was too low on this rep.";
    else {
      try {
        result = analyze({ movementId, cameraAngle, frames: window.frames });
        if (!result.publishedToAthlete || result.metricScores.length === 0) {
          reason = result.confidenceRating?.reasons?.[0] ?? "The scoring engine wasn't confident enough to score this rep.";
        }
      } catch {
        reason = "This rep could not be read.";
        result = null;
      }
    }

    const scored = reason == null && result != null;
    return {
      ...common,
      scored,
      notScoredReason: reason,
      score: scored ? Math.round(result!.totalScore) : null,
      trackingConfidence: Math.round(assessment.confidenceCap),
      analysisConfidence: result ? Math.round(result.confidenceScore) : null,
      faults: scored ? result!.detectedFaults : [],
      metricScores: scored ? result!.metricScores : [],
      numbers: scored ? buildNumbers(exercise, window, travel, base.timingResolutionMs, unit) : emptyNumbers(exercise, reason ?? "Not scored."),
      checks: buildChecks(movementId, scored ? result : null, scored ? null : reason),
    };
  });

  const scoredReps = reps.filter((r) => r.scored);
  const setScore =
    scoredReps.length > 0 ? Math.round(scoredReps.reduce((sum, r) => sum + (r.score ?? 0), 0) / scoredReps.length) : null;
  const aiNotes: AiNote[] = scoredReps.flatMap((rep) =>
    rep.faults.map((fault) => ({
      id: `ai-${rep.index}-${fault.faultId}`,
      repIndex: rep.index,
      text: fault.observation ? `${fault.name}: ${fault.observation}` : fault.name,
      confidence: Math.round(fault.confidenceScore),
    }))
  );

  return {
    ...base,
    travel,
    reps,
    setScore,
    scoredCount: scoredReps.length,
    verdict: buildVerdict(movementId, reps),
    aiNotes,
  };
}
