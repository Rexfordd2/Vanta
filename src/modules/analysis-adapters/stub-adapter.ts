import type { AnalysisAdapter, AnalysisRequest } from "./types";
import { MOVEMENT_IDS } from "@/types/movements";
import { getMovementProfile } from "@/modules/movement-profiles";
import { scoreRep } from "@/modules/scoring";
import { getFaultsForMovement } from "@/modules/faults";
import {
  BASIC_JUMP_TAKEOFF_CAMERA_ANGLES,
  BASIC_JUMP_TAKEOFF_MOCK_PATTERNS,
  FIRST_STEP_ACCELERATION_CAMERA_ANGLES,
  FIRST_STEP_ACCELERATION_MOCK_PATTERNS,
  LANDING_MECHANICS_CAMERA_ANGLES,
  LANDING_MECHANICS_MOCK_PATTERNS,
  SPRINT_MECHANICS_CAMERA_ANGLES,
  SPRINT_MECHANICS_MOCK_PATTERNS,
} from "@/modules/movements";

function makeDeterministicScore(seed: string): number {
  return seed
    .split("")
    .reduce((sum, char, index) => sum + char.charCodeAt(0) * (index + 1), 0);
}

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

function normalizeCameraAngle(
  request: AnalysisRequest
): "front" | "front_45" | "side" | "rear_45" | null {
  const requestedAngle =
    request.cameraAngle ??
    (typeof request.rawPayload === "object" &&
    request.rawPayload !== null &&
    "cameraAngle" in request.rawPayload &&
    typeof request.rawPayload.cameraAngle === "string"
      ? request.rawPayload.cameraAngle
      : null);

  if (
    requestedAngle === "front" ||
    requestedAngle === "front_45" ||
    requestedAngle === "side" ||
    requestedAngle === "rear_45"
  ) {
    return requestedAngle;
  }

  if (requestedAngle === "front45" || requestedAngle === "three_quarter_front") {
    return "front_45";
  }

  if (requestedAngle === "rear" || requestedAngle === "three_quarter") {
    return "rear_45";
  }

  return null;
}

function normalizeBasicJumpVariant(request: AnalysisRequest): "standard" {
  const requestedVariant =
    typeof request.rawPayload === "object" &&
    request.rawPayload !== null &&
    "jumpVariant" in request.rawPayload &&
    typeof request.rawPayload.jumpVariant === "string"
      ? request.rawPayload.jumpVariant
      : null;

  return requestedVariant === "standard" ? "standard" : "standard";
}

function buildFirstStepObservations(request: AnalysisRequest) {
  const profile = getMovementProfile(request.movementId);
  const baseSeed = makeDeterministicScore(`${request.repId}:${request.movementId}`);
  const pattern =
    FIRST_STEP_ACCELERATION_MOCK_PATTERNS[
      baseSeed % FIRST_STEP_ACCELERATION_MOCK_PATTERNS.length
    ];
  const normalizedAngle = normalizeCameraAngle(request);
  const cameraAngle =
    normalizedAngle === "front" || normalizedAngle === "rear_45" || normalizedAngle === "side"
      ? normalizedAngle
      : "side";
  const confidenceBaseByAngle = {
    side: 90,
    rear_45: 76,
    front: 42,
  } as const;
  const cameraConfig = FIRST_STEP_ACCELERATION_CAMERA_ANGLES.find(
    (angle) => angle.id === cameraAngle
  );

  return {
    metricObservations: profile.metricDefinitions.map((metric, index) => {
      const seededBase = 80 + ((baseSeed + index * 19) % 13);
      const jitter = ((baseSeed + index * 7) % 7) - 3;
      const adjustment = pattern.metricAdjustments[metric.id] ?? 0;

      return {
        metricId: metric.id,
        score: clampScore(seededBase + jitter + adjustment),
        confidenceScore: clampScore(
          confidenceBaseByAngle[cameraAngle] - ((baseSeed + index * 5) % 7)
        ),
        rawValue: clampScore(seededBase + adjustment),
      };
    }),
    detectedFaultIds: pattern.faultIds,
    confidenceScore: clampScore(confidenceBaseByAngle[cameraAngle] - (baseSeed % 4)),
    notes:
      cameraAngle === "front"
        ? [
            "Front angle detected. Projection and displacement scoring is low-confidence and should be reviewed.",
            cameraConfig?.coachNote ?? "Front view is limited for this movement.",
          ]
        : [`Mock pattern: ${pattern.label}. ${cameraConfig?.coachNote ?? ""}`.trim()],
  };
}

function buildSprintMechanicsObservations(request: AnalysisRequest) {
  const profile = getMovementProfile(request.movementId);
  const baseSeed = makeDeterministicScore(`${request.repId}:${request.movementId}`);
  const pattern =
    SPRINT_MECHANICS_MOCK_PATTERNS[
      baseSeed % SPRINT_MECHANICS_MOCK_PATTERNS.length
    ];
  const normalizedAngle = normalizeCameraAngle(request);
  const cameraAngle =
    normalizedAngle === "front" || normalizedAngle === "rear_45" || normalizedAngle === "side"
      ? normalizedAngle
      : "side";
  const confidenceBaseByAngle = {
    side: 88,
    rear_45: 74,
    front: 46,
  } as const;
  const cameraConfig = SPRINT_MECHANICS_CAMERA_ANGLES.find(
    (angle) => angle.id === cameraAngle
  );

  return {
    metricObservations: profile.metricDefinitions.map((metric, index) => {
      const seededBase = 78 + ((baseSeed + index * 23) % 15);
      const jitter = ((baseSeed + index * 9) % 7) - 3;
      const adjustment = pattern.metricAdjustments[metric.id] ?? 0;

      return {
        metricId: metric.id,
        score: clampScore(seededBase + jitter + adjustment),
        confidenceScore: clampScore(
          confidenceBaseByAngle[cameraAngle] - ((baseSeed + index * 3) % 8)
        ),
        rawValue: clampScore(seededBase + adjustment),
      };
    }),
    detectedFaultIds: pattern.faultIds,
    confidenceScore: clampScore(confidenceBaseByAngle[cameraAngle] - (baseSeed % 5)),
    notes:
      cameraAngle === "front"
        ? [
            "Front angle detected. Sprint mechanics strike and force-direction scoring is low-confidence and should be reviewed.",
            cameraConfig?.coachNote ?? "Front view is limited for this movement.",
          ]
        : [
            `Mock pattern: ${pattern.label}. ${cameraConfig?.coachNote ?? ""}`.trim(),
          ],
  };
}

function buildBasicJumpTakeoffObservations(request: AnalysisRequest) {
  const profile = getMovementProfile(request.movementId);
  const baseSeed = makeDeterministicScore(`${request.repId}:${request.movementId}`);
  const jumpVariant = normalizeBasicJumpVariant(request);
  const patterns = BASIC_JUMP_TAKEOFF_MOCK_PATTERNS.filter(
    (pattern) => !pattern.variant || pattern.variant === jumpVariant
  );
  const pattern = patterns[baseSeed % patterns.length];
  const normalizedAngle = normalizeCameraAngle(request);
  const cameraAngle = normalizedAngle === "front" ? "front" : "side";
  const confidenceBaseByAngle = {
    side: 90,
    front: 63,
  } as const;
  const frontPenaltyByMetric: Record<string, number> = {
    loadingPosition: 6,
    armSwingTiming: 8,
    hipKneeAnkleSequencing: 12,
    forceDirection: 14,
    trunkPosition: 6,
    symmetryBalance: 0,
    takeoffCoordination: 10,
    landingPreparation: 4,
  };
  const cameraConfig = BASIC_JUMP_TAKEOFF_CAMERA_ANGLES.find(
    (angle) => angle.id === cameraAngle
  );

  return {
    metricObservations: profile.metricDefinitions.map((metric, index) => {
      const seededBase = 79 + ((baseSeed + index * 21) % 14);
      const jitter = ((baseSeed + index * 6) % 7) - 3;
      const adjustment = pattern.metricAdjustments[metric.id] ?? 0;
      const frontPenalty =
        cameraAngle === "front" ? frontPenaltyByMetric[metric.id] ?? 0 : 0;

      return {
        metricId: metric.id,
        score: clampScore(seededBase + jitter + adjustment),
        confidenceScore: clampScore(
          confidenceBaseByAngle[cameraAngle] -
            ((baseSeed + index * 4) % 7) -
            frontPenalty
        ),
        rawValue: clampScore(seededBase + adjustment),
      };
    }),
    detectedFaultIds: pattern.faultIds,
    confidenceScore: clampScore(confidenceBaseByAngle[cameraAngle] - (baseSeed % 5)),
    notes:
      cameraAngle === "front"
        ? [
            "Front angle detected. Use only when symmetry is clearly visible; sequencing and force-direction scoring carry lower confidence.",
            cameraConfig?.coachNote ?? "Front view is limited for this movement.",
            `Variant: ${jumpVariant}.`,
          ]
        : [
            `Mock pattern: ${pattern.label}. Variant: ${jumpVariant}. ${
              cameraConfig?.coachNote ?? ""
            }`.trim(),
          ],
  };
}

function buildLandingMechanicsObservations(request: AnalysisRequest) {
  const profile = getMovementProfile(request.movementId);
  const baseSeed = makeDeterministicScore(`${request.repId}:${request.movementId}`);
  const normalizedAngle = normalizeCameraAngle(request);
  const cameraAngle =
    normalizedAngle === "front_45" || normalizedAngle === "front" || normalizedAngle === "side"
      ? normalizedAngle
      : "front_45";
  const pattern =
    LANDING_MECHANICS_MOCK_PATTERNS[
      baseSeed % LANDING_MECHANICS_MOCK_PATTERNS.length
    ];
  const confidenceBaseByAngle = {
    front_45: 89,
    side: 84,
    front: 60,
  } as const;
  const frontPenaltyByMetric: Record<string, number> = {
    footContactPosition: 4,
    kneeTracking: 0,
    hipControl: 10,
    trunkControl: 8,
    pelvicStability: 2,
    symmetry: 0,
    softnessForceAbsorptionProxy: 12,
    recoveryBalance: 4,
  };
  const cameraConfig = LANDING_MECHANICS_CAMERA_ANGLES.find(
    (angle) => angle.id === cameraAngle
  );

  return {
    metricObservations: profile.metricDefinitions.map((metric, index) => {
      const seededBase = 80 + ((baseSeed + index * 17) % 13);
      const jitter = ((baseSeed + index * 5) % 7) - 3;
      const adjustment = pattern.metricAdjustments[metric.id] ?? 0;
      const frontPenalty =
        cameraAngle === "front" ? frontPenaltyByMetric[metric.id] ?? 0 : 0;

      return {
        metricId: metric.id,
        score: clampScore(seededBase + jitter + adjustment),
        confidenceScore: clampScore(
          confidenceBaseByAngle[cameraAngle] -
            ((baseSeed + index * 4) % 7) -
            frontPenalty
        ),
        rawValue: clampScore(seededBase + adjustment),
      };
    }),
    detectedFaultIds: pattern.faultIds,
    confidenceScore: clampScore(confidenceBaseByAngle[cameraAngle] - (baseSeed % 5)),
    notes:
      cameraAngle === "front"
        ? [
            "Front angle detected. Use only when lower-body tracking is clear; depth-heavy landing absorption detail carries lower confidence.",
            cameraConfig?.coachNote ?? "Front view is limited for this movement.",
          ]
        : [
            `Mock pattern: ${pattern.label}. ${cameraConfig?.coachNote ?? ""}`.trim(),
          ],
  };
}

function buildMetricObservations(request: AnalysisRequest) {
  if (request.movementId === "first-step-acceleration") {
    return buildFirstStepObservations(request);
  }

  if (request.movementId === "basic-jump-takeoff") {
    return buildBasicJumpTakeoffObservations(request);
  }

  if (request.movementId === "sprint-mechanics") {
    return buildSprintMechanicsObservations(request);
  }

  if (request.movementId === "landing-mechanics") {
    return buildLandingMechanicsObservations(request);
  }

  const profile = getMovementProfile(request.movementId);
  const baseSeed = makeDeterministicScore(`${request.repId}:${request.movementId}`);

  return {
    metricObservations: profile.metricDefinitions.map((metric, index) => {
      const seeded = 55 + ((baseSeed + index * 17) % 36);
      const confidence = 72 + ((baseSeed + index * 11) % 24);

      return {
        metricId: metric.id,
        score: seeded,
        confidenceScore: confidence,
        rawValue: seeded,
      };
    }),
    detectedFaultIds: null,
    confidenceScore: null,
    notes: [],
  };
}

export const mockAnalysisEngine: AnalysisAdapter = {
  adapterId: "mock-analysis-engine",
  provider: "mock",
  supportedMovements: [...MOVEMENT_IDS],

  analyze(request) {
    const seededAnalysis = buildMetricObservations(request);
    const metricObservations =
      request.metricObservations && request.metricObservations.length > 0
        ? request.metricObservations
        : seededAnalysis.metricObservations;
    const confidenceScore =
      request.confidenceOverride ??
      seededAnalysis.confidenceScore ??
      Math.round(
        metricObservations.reduce(
          (sum, metric) => sum + (metric.confidenceScore ?? 75),
          0
        ) / metricObservations.length
      );
    const defaultFaults = getFaultsForMovement(request.movementId);

    return scoreRep({
      repId: request.repId,
      movementId: request.movementId,
      provider: this.provider,
      adapterId: this.adapterId,
      metricInputs: metricObservations,
      detectedFaultIds:
        request.detectedFaultIds ??
        seededAnalysis.detectedFaultIds ??
        defaultFaults.slice(0, 1).map((fault) => fault.id),
      confidenceScore,
      repHistory: request.previousResults ?? [],
      notes: seededAnalysis.notes,
    });
  },
};

export const stubAdapter = {
  supportedMovements: mockAnalysisEngine.supportedMovements,
  adapt(
    raw: {
      provider: string;
      modelVersion: string;
      movementId: AnalysisRequest["movementId"];
      rawScore: number;
      rawConfidence: number;
      processingMs: number;
    },
    repId: string
  ) {
    const profile = getMovementProfile(raw.movementId);
    const metricObservations = profile.metricDefinitions.map((metric, index) => ({
      metricId: metric.id,
      score: Math.max(0, Math.min(100, Math.round(raw.rawScore - index * 2))),
      confidenceScore: Math.round(raw.rawConfidence * 100),
      rawValue: raw.rawScore,
    }));

    return mockAnalysisEngine.analyze({
      repId,
      movementId: raw.movementId,
      metricObservations,
      confidenceOverride: Math.round(raw.rawConfidence * 100),
    });
  },
};
