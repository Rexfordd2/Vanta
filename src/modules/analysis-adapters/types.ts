import type { MovementScoringResult } from "@/types/analysis";
import type { AnalysisCameraAngle } from "@/types/analysis";
import type { MovementId } from "@/types/movements";
import type { DetectedFault } from "@/types/faults";
import type {
  JointMapEvidenceGraph,
  JointMapPhaseEvent,
  JointMapTemporalFeatureSet,
} from "@/modules/joint-map/types";

export interface MetricObservation {
  metricId: string;
  score: number;
  confidenceScore?: number;
  rawValue?: number | null;
}

export interface AnalysisRequest {
  repId: string;
  movementId: MovementId;
  cameraAngle?: AnalysisCameraAngle;
  metricObservations?: MetricObservation[];
  detectedFaultIds?: string[];
  previousResults?: MovementScoringResult[];
  confidenceOverride?: number;
  rawPayload?: unknown;
}

export interface AnalysisAdapter {
  readonly adapterId: string;
  readonly provider: string;
  readonly supportedMovements: MovementId[];
  analyze(request: AnalysisRequest): Promise<MovementScoringResult> | MovementScoringResult;
}

/**
 * A single pose landmark from a pose estimation model (MediaPipe-compatible format).
 * Coordinates are normalized to [0, 1] within the frame.
 * y=0 is the top of the frame; y=1 is the bottom.
 */
export interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

/**
 * A single frame of pose estimation output.
 * `landmarks` keys follow MediaPipe Pose naming (e.g. "left_knee", "right_hip").
 */
export interface LandmarkFrame {
  frameIndex: number;
  timestampMs: number;
  landmarks: Record<string, LandmarkPoint>;
}

/**
 * Extraction result returned by the landmark extractor.
 * Contains per-metric observations and an overall adapter-level confidence score.
 */
export interface LandmarkExtractionResult {
  metricObservations: MetricObservation[];
  overallConfidence: number;
  notes: string[];
  phaseEvents?: JointMapPhaseEvent[];
  evidenceGraph?: JointMapEvidenceGraph;
  temporalFeatures?: JointMapTemporalFeatureSet;
}

export interface PoseEstimationRequest extends AnalysisRequest {
  poseFrames: LandmarkFrame[];
}

export interface PoseEstimationAdapter extends AnalysisAdapter {
  analyzePoseFrames(
    request: PoseEstimationRequest
  ): Promise<MovementScoringResult> | MovementScoringResult;
}

export interface ManualReviewInput {
  repId: string;
  movementId: MovementId;
  note?: string;
  flaggedFaults?: DetectedFault[];
}

/**
 * Describes a submitted video rep awaiting analysis.
 * This is the entry point for the production pipeline when a real video URL
 * is available (e.g. after Supabase Storage upload).
 *
 * In beta, when pose estimation is not yet running server-side, callers
 * should supply `poseFrames` extracted client-side (e.g. via MediaPipe) or
 * trusted `metricObservations`. Omitting both yields an insufficient-data
 * result (no fabricated scores) routed to coach review.
 */
export interface VideoIngestionRequest {
  /** The rep_captures.id this video belongs to. */
  repCaptureId: string;
  /** Supabase Storage URL or signed URL for the uploaded video. */
  videoUrl: string;
  movementId: MovementId;
  sessionId: string;
  athleteId: string;
  cameraAngle?: AnalysisCameraAngle;
  /**
   * Client-extracted pose landmarks, if available.
   * When present, the production adapter runs rule-based metric extraction.
   * When absent, the rep is routed to manual review.
   */
  poseFrames?: LandmarkFrame[];
  /**
   * Pre-computed metric observations, if the caller already has them
   * (e.g. from a third-party CV service). Takes precedence over poseFrames
   * when both are supplied.
   */
  metricObservations?: MetricObservation[];
  previousResults?: Array<Pick<MovementScoringResult, "totalScore">>;
  scoringModelId?: string;
  confidenceOverride?: number;
}

/**
 * Abstraction for a provider that can ingest either video URLs or pose frames
 * and return a scored `MovementScoringResult` with a persistence payload.
 *
 * In production beta this is implemented by `productionHybridAdapter` wired
 * through the `/api/analyze` route. A future CV-capable provider would
 * implement this interface with an actual model inference step.
 */
export interface VideoAnalysisProvider {
  readonly providerId: string;
  /** All movements this provider can handle. */
  readonly supportedMovements: MovementId[];
  /**
   * Ingest a video or pose frame set and return analysis.
   * Confidence routing (high → publish, low → manual review) is the
   * provider's responsibility.
   */
  ingest(request: VideoIngestionRequest): Promise<VideoAnalysisResult>;
}

/**
 * Result returned by a `VideoAnalysisProvider`.
 * Wraps `MovementScoringResult` with the context fields needed for DB write.
 */
export interface VideoAnalysisResult {
  scoring: MovementScoringResult;
  repCaptureId: string;
  sessionId: string;
  athleteId: string;
  scoringModelId: string | null;
}
