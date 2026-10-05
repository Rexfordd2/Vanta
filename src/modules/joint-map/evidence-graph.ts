import type {
  LandmarkFrame,
  MetricObservation,
} from "@/modules/analysis-adapters/types";
import type { AnalysisCameraAngle } from "@/types/analysis";
import type { MovementId } from "@/types/movements";
import { getMetricEvidenceContract } from "./metric-evidence-contracts";
import { selectCheapestMeasurementTier } from "./observability";
import type {
  JointMapEvidenceGraph,
  JointMapEvidenceNode,
  JointMapPhaseEvent,
  JointMapTemporalFeatureSet,
  MeasurementCapability,
} from "./types";

export interface BuildJointMapEvidenceGraphInput {
  movementId: MovementId;
  cameraAngle?: AnalysisCameraAngle;
  frames: LandmarkFrame[];
  metricObservations: MetricObservation[];
  phaseEvents: JointMapPhaseEvent[];
  temporalFeatures?: JointMapTemporalFeatureSet;
}

function temporalSpanMs(frames: LandmarkFrame[]): number {
  if (frames.length < 2) return 0;
  const timestamps = frames
    .map((frame) => frame.timestampMs)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  if (timestamps.length < 2) return 0;
  return Math.max(0, timestamps[timestamps.length - 1]! - timestamps[0]!);
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

export function buildJointMapEvidenceGraph(
  input: BuildJointMapEvidenceGraphInput
): JointMapEvidenceGraph {
  const captureNodeId = `capture:${input.movementId}`;
  const nodes: JointMapEvidenceNode[] = [
    {
      id: captureNodeId,
      kind: "capture_series",
      label: "Pose capture series",
      evidenceClass: "observed",
      sourceIds: [],
      metadata: {
        movementId: input.movementId,
        cameraAngle: input.cameraAngle ?? "unknown",
        frameCount: input.frames.length,
        temporalSpanMs: temporalSpanMs(input.frames),
      },
    },
  ];

  const phaseNodeIds = new Map<string, string>();
  for (const event of input.phaseEvents) {
    const nodeId = `phase:${event.phaseId}`;
    phaseNodeIds.set(event.phaseId, nodeId);
    nodes.push({
      id: nodeId,
      kind: "phase_event",
      label: event.label,
      evidenceClass: "derived",
      sourceIds: [captureNodeId],
      metadata: {
        phaseId: event.phaseId,
        frameIndex: event.frameIndex,
        timestampMs: event.timestampMs,
        confidenceScore: event.confidenceScore,
        proxy: event.proxy,
        method: event.method,
        evidence: event.evidence,
      },
    });
  }

  const temporalNodeIds: string[] = [];
  for (const feature of input.temporalFeatures?.features ?? []) {
    const nodeId = `temporal:${feature.id}`;
    temporalNodeIds.push(nodeId);
    nodes.push({
      id: nodeId,
      kind: "temporal_feature",
      label: feature.label,
      evidenceClass: "derived",
      sourceIds: feature.sourcePhaseIds
        .map((phaseId) => phaseNodeIds.get(phaseId))
        .filter((sourceId): sourceId is string => Boolean(sourceId)),
      metadata: {
        featureId: feature.id,
        valueMs: feature.valueMs,
        confidenceScore: feature.confidenceScore,
        proxy: feature.proxy,
        sourcePhaseIds: feature.sourcePhaseIds,
        temporalQuality: input.temporalFeatures?.quality ?? "unknown",
      },
    });
  }

  const minimumCapabilities: MeasurementCapability[] = [];
  const precisionCapabilities: MeasurementCapability[] = [];
  const warnings: string[] = [];
  const metricNodeIds: string[] = [];

  for (const observation of input.metricObservations) {
    const evidenceContract = getMetricEvidenceContract(
      input.movementId,
      observation.metricId
    );
    const nodeId = `metric:${observation.metricId}`;
    metricNodeIds.push(nodeId);

    if (!evidenceContract) {
      warnings.push(
        `Metric ${observation.metricId} has no joint-map evidence contract.`
      );
      nodes.push({
        id: nodeId,
        kind: "metric",
        label: observation.metricId,
        evidenceClass: "derived",
        sourceIds: [captureNodeId],
        metadata: {
          metricId: observation.metricId,
          score: observation.score,
          confidenceScore: observation.confidenceScore ?? null,
          rawValue: observation.rawValue ?? null,
          evidenceContract: "missing",
        },
      });
      continue;
    }

    minimumCapabilities.push(evidenceContract.measurementCapability);
    precisionCapabilities.push(
      evidenceContract.precisionCapability ??
        evidenceContract.measurementCapability
    );

    const resolvedPhaseContextIds =
      evidenceContract.phaseContextIds.filter((phaseId) =>
        phaseNodeIds.has(phaseId)
      );
    const missingPhaseContextIds =
      evidenceContract.phaseContextIds.filter(
        (phaseId) => !phaseNodeIds.has(phaseId)
      );
    if (missingPhaseContextIds.length > 0) {
      warnings.push(
        `Metric ${observation.metricId} is missing phase context: ${missingPhaseContextIds.join(", ")}.`
      );
    }
    if (evidenceContract.claimGuard) {
      warnings.push(
        `Metric ${observation.metricId} claim guard: ${evidenceContract.claimGuard}`
      );
    }

    nodes.push({
      id: nodeId,
      kind: "metric",
      label: observation.metricId,
      evidenceClass: "derived",
      sourceIds: [captureNodeId],
      metadata: {
        metricId: observation.metricId,
        score: observation.score,
        confidenceScore: observation.confidenceScore ?? null,
        rawValue: observation.rawValue ?? null,
        phaseContextIds: evidenceContract.phaseContextIds,
        resolvedPhaseContextIds,
        landmarks: unique(evidenceContract.landmarks),
        chain: evidenceContract.chain,
        measurementCapability: evidenceContract.measurementCapability,
        precisionCapability:
          evidenceContract.precisionCapability ??
          evidenceContract.measurementCapability,
        ...(evidenceContract.claimGuard
          ? { claimGuard: evidenceContract.claimGuard }
          : {}),
      },
    });
  }

  const minimumMeasurementTier = selectCheapestMeasurementTier({
    capabilities: unique(minimumCapabilities),
  }).id;
  const precisionMeasurementTier = selectCheapestMeasurementTier({
    capabilities: unique(precisionCapabilities),
  }).id;

  return {
    movementId: input.movementId,
    nodes,
    rootNodeIds: [...metricNodeIds, ...temporalNodeIds],
    minimumMeasurementTier,
    precisionMeasurementTier,
    warnings,
  };
}
