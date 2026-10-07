import type { AnalysisCameraAngle } from "@/types/analysis";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import type { MovementId } from "@/types/movements";

export type MeasurementTierId =
  | "single_view_2d"
  | "dual_view_2d"
  | "multi_camera_3d"
  | "kinetics";

export type MeasurementCapability =
  | "planar_kinematics"
  | "multi_planar_kinematics"
  | "three_dimensional_kinematics"
  | "ground_reaction_force"
  | "joint_kinetics";

export type EvidenceClass = "observed" | "derived" | "inferred";
export type CaptureDecision = "score" | "review" | "recapture";

export interface MeasurementTier {
  id: MeasurementTierId;
  rank: number;
  relativeCost: "lowest" | "low" | "moderate" | "high";
  capabilities: MeasurementCapability[];
  description: string;
}

export interface JointMapPrinciple {
  id: string;
  name: string;
  evidenceClass: EvidenceClass;
  description: string;
  operatingRule: string;
}

export interface JointMapPhaseDefinition {
  id: string;
  label: string;
}

export interface JointMapMovementContract {
  movementId: MovementId;
  primaryMeasurementTier: MeasurementTierId;
  requiredLandmarks: string[];
  phases: JointMapPhaseDefinition[];
  minimumFrames: number;
  minimumTemporalSpanMs: number;
}

export interface JointMapPhaseEvent {
  phaseId: string;
  label: string;
  frameIndex: number;
  timestampMs: number;
  confidenceScore: number;
  evidenceClass: "derived";
  proxy: true;
  method: string;
  evidence: string[];
}

export interface JointMapPhaseSegmentationResult {
  movementId: MovementId;
  events: JointMapPhaseEvent[];
  confidenceScore: number;
  complete: boolean;
  proxy: true;
  notes: string[];
}

export interface JointMapCaptureInput {
  movementId: MovementId;
  cameraAngle?: AnalysisCameraAngle;
  frames: LandmarkFrame[];
}

export interface JointMapCaptureAssessment {
  movementId: MovementId;
  cameraAngle: AnalysisCameraAngle | null;
  observabilityScore: number;
  confidenceCap: number;
  decision: CaptureDecision;
  frameCount: number;
  temporalSpanMs: number;
  approximateSamplingHz: number | null;
  meanLandmarkVisibility: number;
  requiredLandmarkVisibility: number;
  cameraSupport: "preferred" | "fallback" | "low-confidence" | "unsupported";
  scoringSupport: "full" | "limited";
  reasons: string[];
}

export interface JointMapMetricEvidenceContract {
  movementId: MovementId;
  metricId: string;
  phaseContextIds: string[];
  landmarks: string[];
  chain: string;
  measurementCapability: MeasurementCapability;
  precisionCapability?: MeasurementCapability;
  claimGuard?: string;
}

export type JointMapEvidenceNodeKind =
  | "capture_series"
  | "phase_event"
  | "temporal_feature"
  | "metric";

export interface JointMapEvidenceNode {
  id: string;
  kind: JointMapEvidenceNodeKind;
  label: string;
  evidenceClass: EvidenceClass;
  sourceIds: string[];
  metadata: Record<
    string,
    string | number | boolean | null | string[]
  >;
}

export interface JointMapEvidenceGraph {
  movementId: MovementId;
  nodes: JointMapEvidenceNode[];
  rootNodeIds: string[];
  minimumMeasurementTier: MeasurementTierId;
  precisionMeasurementTier: MeasurementTierId;
  warnings: string[];
}

export type JointMapTemporalQuality = "usable" | "review" | "insufficient";

export interface JointMapTemporalFeature {
  id: string;
  label: string;
  valueMs: number;
  confidenceScore: number;
  proxy: true;
  sourcePhaseIds: string[];
}

export interface JointMapTemporalFeatureSet {
  movementId: MovementId;
  quality: JointMapTemporalQuality;
  frameCount: number;
  temporalSpanMs: number;
  medianFrameIntervalMs: number | null;
  approximateSamplingHz: number | null;
  maxFrameGapMs: number | null;
  timestampJitterRatio: number | null;
  features: JointMapTemporalFeature[];
  notes: string[];
}

export type JointMapProcessingRoute =
  | "score_now"
  | "coach_review"
  | "recapture_same_tier"
  | "upgrade_capture";

export interface JointMapProcessingPlan {
  route: JointMapProcessingRoute;
  currentTier: MeasurementTierId;
  recommendedTier: MeasurementTierId;
  executeCurrentScoring: boolean;
  requestNewCapture: boolean;
  relativeCost: MeasurementTier["relativeCost"];
  reasons: string[];
}

export interface MeasurementTierRequest {
  capabilities: MeasurementCapability[];
}
