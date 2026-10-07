import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import type { MovementId } from "@/types/movements";
import { getJointMapMovementContract } from "./movement-contracts";
import type {
  JointMapPhaseEvent,
  JointMapTemporalFeature,
  JointMapTemporalFeatureSet,
  JointMapTemporalQuality,
} from "./types";

interface TemporalFeatureDefinition {
  id: string;
  label: string;
  startPhaseId: string;
  endPhaseId: string;
}

const TEMPORAL_FEATURE_DEFINITIONS: Record<
  MovementId,
  TemporalFeatureDefinition[]
> = {
  "first-step-acceleration": [
    {
      id: "setToFirstMovementMs",
      label: "Set to first movement",
      startPhaseId: "set",
      endPhaseId: "first_movement",
    },
    {
      id: "firstMovementToLaunchProxyMs",
      label: "First movement to launch proxy",
      startPhaseId: "first_movement",
      endPhaseId: "launch",
    },
    {
      id: "launchToFirstContactProxyMs",
      label: "Launch to first-contact proxy",
      startPhaseId: "launch",
      endPhaseId: "first_contact",
    },
  ],
  "sprint-mechanics": [
    {
      id: "contactToToeOffProxyMs",
      label: "Contact to toe-off proxy",
      startPhaseId: "contact",
      endPhaseId: "toe_off",
    },
    {
      id: "toeOffToSwingProxyMs",
      label: "Toe-off to swing proxy",
      startPhaseId: "toe_off",
      endPhaseId: "swing",
    },
    {
      id: "contactToNextContactProxyMs",
      label: "Contact-to-contact proxy",
      startPhaseId: "contact",
      endPhaseId: "next_contact",
    },
  ],
  "basic-jump-takeoff": [
    {
      id: "countermovementToReversalMs",
      label: "Countermovement to reversal",
      startPhaseId: "countermovement",
      endPhaseId: "reversal",
    },
    {
      id: "reversalToTakeoffProxyMs",
      label: "Reversal to takeoff proxy",
      startPhaseId: "reversal",
      endPhaseId: "takeoff",
    },
    {
      id: "propulsionToTakeoffProxyMs",
      label: "Propulsion to takeoff proxy",
      startPhaseId: "propulsion",
      endPhaseId: "takeoff",
    },
  ],
  "landing-mechanics": [
    {
      id: "contactToPeakAbsorptionProxyMs",
      label: "Contact to peak-absorption proxy",
      startPhaseId: "initial_contact",
      endPhaseId: "peak_absorption",
    },
    {
      id: "peakAbsorptionToStabilizationProxyMs",
      label: "Peak absorption to stabilization proxy",
      startPhaseId: "peak_absorption",
      endPhaseId: "stabilization",
    },
    {
      id: "contactToStabilizationProxyMs",
      label: "Contact to stabilization proxy",
      startPhaseId: "initial_contact",
      endPhaseId: "stabilization",
    },
  ],
};

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1]! + sorted[middle]!) / 2
    : sorted[middle]!;
}

function clamp(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function timestampDiagnostics(
  movementId: MovementId,
  frames: LandmarkFrame[]
): Omit<
  JointMapTemporalFeatureSet,
  "movementId" | "features" | "notes"
> & { notes: string[] } {
  const contract = getJointMapMovementContract(movementId);
  const timestamps = frames
    .map((frame) => frame.timestampMs)
    .filter(Number.isFinite);
  const originalMonotonic = timestamps.every(
    (timestamp, index) => index === 0 || timestamp > timestamps[index - 1]!
  );
  const sorted = [...timestamps].sort((a, b) => a - b);
  const deltas = sorted.slice(1).map((timestamp, index) => {
    return timestamp - sorted[index]!;
  });
  const positiveDeltas = deltas.filter((delta) => delta > 0);
  const temporalSpanMs =
    sorted.length >= 2 ? Math.max(0, sorted[sorted.length - 1]! - sorted[0]!) : 0;
  const medianFrameIntervalMs =
    positiveDeltas.length > 0 ? median(positiveDeltas) : null;
  const approximateSamplingHz =
    medianFrameIntervalMs && medianFrameIntervalMs > 0
      ? Math.round((1000 / medianFrameIntervalMs) * 10) / 10
      : null;
  const maxFrameGapMs =
    positiveDeltas.length > 0 ? Math.max(...positiveDeltas) : null;

  let timestampJitterRatio: number | null = null;
  if (medianFrameIntervalMs && positiveDeltas.length > 0) {
    const absoluteDeviations = positiveDeltas.map((delta) =>
      Math.abs(delta - medianFrameIntervalMs)
    );
    timestampJitterRatio =
      Math.round(
        (median(absoluteDeviations) / medianFrameIntervalMs) * 1000
      ) / 1000;
  }

  const notes: string[] = [];
  let quality: JointMapTemporalQuality = "usable";

  if (
    frames.length < contract.minimumFrames ||
    temporalSpanMs < contract.minimumTemporalSpanMs ||
    positiveDeltas.length < Math.max(1, frames.length - 1)
  ) {
    quality = "insufficient";
    notes.push(
      "Timestamp coverage is insufficient for reliable derivative or interval features."
    );
  } else if (
    !originalMonotonic ||
    (medianFrameIntervalMs != null &&
      maxFrameGapMs != null &&
      maxFrameGapMs > medianFrameIntervalMs * 2.5) ||
    (timestampJitterRatio != null && timestampJitterRatio > 0.5)
  ) {
    quality = "review";
    notes.push(
      "Frame timing is irregular enough that fast event intervals should be reviewed before use."
    );
  }

  return {
    quality,
    frameCount: frames.length,
    temporalSpanMs,
    medianFrameIntervalMs,
    approximateSamplingHz,
    maxFrameGapMs,
    timestampJitterRatio,
    notes,
  };
}

export function deriveJointMapTemporalFeatures(input: {
  movementId: MovementId;
  frames: LandmarkFrame[];
  phaseEvents: JointMapPhaseEvent[];
}): JointMapTemporalFeatureSet {
  const diagnostics = timestampDiagnostics(input.movementId, input.frames);
  const events = new Map(
    input.phaseEvents.map((event) => [event.phaseId, event])
  );
  const qualityMultiplier =
    diagnostics.quality === "usable"
      ? 1
      : diagnostics.quality === "review"
        ? 0.75
        : 0;

  const features: JointMapTemporalFeature[] =
    TEMPORAL_FEATURE_DEFINITIONS[input.movementId].flatMap((definition) => {
      const start = events.get(definition.startPhaseId);
      const end = events.get(definition.endPhaseId);
      if (!start || !end || end.timestampMs < start.timestampMs) return [];

      return [
        {
          id: definition.id,
          label: definition.label,
          valueMs: Math.round((end.timestampMs - start.timestampMs) * 10) / 10,
          confidenceScore: clamp(
            Math.min(start.confidenceScore, end.confidenceScore) *
              qualityMultiplier
          ),
          proxy: true as const,
          sourcePhaseIds: [
            definition.startPhaseId,
            definition.endPhaseId,
          ],
        },
      ];
    });

  return {
    movementId: input.movementId,
    quality: diagnostics.quality,
    frameCount: diagnostics.frameCount,
    temporalSpanMs: diagnostics.temporalSpanMs,
    medianFrameIntervalMs: diagnostics.medianFrameIntervalMs,
    approximateSamplingHz: diagnostics.approximateSamplingHz,
    maxFrameGapMs: diagnostics.maxFrameGapMs,
    timestampJitterRatio: diagnostics.timestampJitterRatio,
    features,
    notes: [
      "Temporal features are derived from pose-frame timestamps and phase proxies; they are not instrumented force/contact measurements.",
      ...diagnostics.notes,
      ...(features.length === 0
        ? ["No declared phase interval could be resolved from the available event set."]
        : []),
    ],
  };
}
