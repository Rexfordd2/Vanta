import type { MovementId } from "@/types/movements";
import type { JointMapMetricEvidenceContract } from "./types";

const SHOULDERS_HIPS = [
  "left_shoulder",
  "right_shoulder",
  "left_hip",
  "right_hip",
];

const HIPS = ["left_hip", "right_hip"];
const KNEES_ANKLES = [
  "left_knee",
  "right_knee",
  "left_ankle",
  "right_ankle",
];
const HIPS_ANKLES = [
  "left_hip",
  "right_hip",
  "left_ankle",
  "right_ankle",
];
const LOWER_CHAIN = [
  "left_hip",
  "right_hip",
  "left_knee",
  "right_knee",
  "left_ankle",
  "right_ankle",
];
const ARM_CHAIN = [
  "left_shoulder",
  "right_shoulder",
  "left_elbow",
  "right_elbow",
  "left_wrist",
  "right_wrist",
];
const WRISTS = ["left_wrist", "right_wrist"];

function contract(
  movementId: MovementId,
  metricId: string,
  phaseContextIds: string[],
  landmarks: string[],
  chain: string,
  options: Pick<
    JointMapMetricEvidenceContract,
    "measurementCapability" | "precisionCapability" | "claimGuard"
  > = { measurementCapability: "planar_kinematics" }
): JointMapMetricEvidenceContract {
  return {
    movementId,
    metricId,
    phaseContextIds,
    landmarks,
    chain,
    measurementCapability: options.measurementCapability,
    ...(options.precisionCapability
      ? { precisionCapability: options.precisionCapability }
      : {}),
    ...(options.claimGuard ? { claimGuard: options.claimGuard } : {}),
  };
}

/**
 * These contracts describe the CURRENT extractor dependencies, not the ideal
 * future biomechanics model. phaseContextIds are interpretation context only:
 * current metric formulas still consume their existing full-clip/fixed-window
 * inputs until each formula is explicitly migrated to phase-aware windows.
 */
export const JOINT_MAP_METRIC_EVIDENCE_CONTRACTS: Record<
  MovementId,
  JointMapMetricEvidenceContract[]
> = {
  "first-step-acceleration": [
    contract(
      "first-step-acceleration",
      "projectionAngle",
      ["first_movement", "launch"],
      SHOULDERS_HIPS,
      "shoulder-midpoint to hip-midpoint trunk angle"
    ),
    contract(
      "first-step-acceleration",
      "frontShinAngle",
      ["first_movement", "launch"],
      KNEES_ANKLES,
      "front knee-to-ankle shin angle"
    ),
    contract(
      "first-step-acceleration",
      "rearLegTripleExtension",
      ["launch"],
      LOWER_CHAIN,
      "rear hip-knee-ankle extension angle"
    ),
    contract(
      "first-step-acceleration",
      "firstStepPlacement",
      ["first_contact"],
      HIPS_ANKLES,
      "front ankle horizontal offset from ipsilateral hip"
    ),
    contract(
      "first-step-acceleration",
      "armActionTiming",
      ["first_movement", "launch"],
      ARM_CHAIN,
      "bilateral shoulder-elbow-wrist angle"
    ),
    contract(
      "first-step-acceleration",
      "headTorsoPelvisAlignment",
      ["set", "launch"],
      ["nose", ...SHOULDERS_HIPS],
      "nose-shoulder-midpoint-hip-midpoint collinearity"
    ),
    contract(
      "first-step-acceleration",
      "wastedMotionPenalty",
      ["set", "first_movement"],
      HIPS,
      "hip-midpoint vertical variance"
    ),
    contract(
      "first-step-acceleration",
      "launchEfficiency",
      ["first_movement", "launch", "first_contact"],
      SHOULDERS_HIPS,
      "hip horizontal displacement normalized by shoulder-to-hip distance",
      {
        measurementCapability: "planar_kinematics",
        claimGuard:
          "Launch efficiency is a video-derived displacement proxy, not a direct measurement of propulsive force or mechanical efficiency.",
      }
    ),
  ],

  "sprint-mechanics": [
    contract(
      "sprint-mechanics",
      "postureAndProjection",
      ["contact", "stance", "toe_off"],
      SHOULDERS_HIPS,
      "shoulder-midpoint to hip-midpoint trunk angle"
    ),
    contract(
      "sprint-mechanics",
      "shinAnglesAndStrikePattern",
      ["contact", "stance"],
      KNEES_ANKLES,
      "bilateral knee-to-ankle shin angle"
    ),
    contract(
      "sprint-mechanics",
      "frontsideMechanics",
      ["swing"],
      ["left_hip", "right_hip", "left_knee", "right_knee"],
      "hip-to-knee thigh angle"
    ),
    contract(
      "sprint-mechanics",
      "backsideRecoveryEfficiency",
      ["toe_off", "swing"],
      ["left_hip", "right_hip", "left_knee", "right_knee"],
      "hip-to-knee backside thigh angle"
    ),
    contract(
      "sprint-mechanics",
      "armActionRhythm",
      ["contact", "swing", "next_contact"],
      ARM_CHAIN,
      "bilateral shoulder-elbow-wrist angle symmetry"
    ),
    contract(
      "sprint-mechanics",
      "pelvisTrunkStability",
      ["contact", "stance", "swing"],
      HIPS,
      "hip-midpoint lateral variance",
      {
        measurementCapability: "planar_kinematics",
        precisionCapability: "multi_planar_kinematics",
        claimGuard:
          "Current pelvisTrunkStability implementation uses hip-midpoint lateral variance only; trunk landmarks are not part of this metric yet.",
      }
    ),
    contract(
      "sprint-mechanics",
      "strideTimingRhythm",
      ["contact", "next_contact"],
      ["left_ankle", "right_ankle"],
      "bilateral ankle-position rhythm proxy"
    ),
    contract(
      "sprint-mechanics",
      "contactEfficiencyProxy",
      ["contact", "stance", "toe_off"],
      ["left_ankle", "right_ankle"],
      "ankle-position contact proxy",
      {
        measurementCapability: "planar_kinematics",
        claimGuard:
          "Contact efficiency is inferred from ankle motion in video; it is not direct ground-contact force, impulse, or force-time measurement.",
      }
    ),
  ],

  "basic-jump-takeoff": [
    contract(
      "basic-jump-takeoff",
      "loadingPosition",
      ["countermovement", "reversal"],
      LOWER_CHAIN,
      "bilateral hip-knee-ankle loading angle"
    ),
    contract(
      "basic-jump-takeoff",
      "armSwingTiming",
      ["countermovement", "propulsion"],
      WRISTS,
      "bilateral wrist vertical displacement"
    ),
    contract(
      "basic-jump-takeoff",
      "hipKneeAnkleSequencing",
      ["reversal", "propulsion", "takeoff"],
      LOWER_CHAIN,
      "bilateral hip-knee-ankle extension angle"
    ),
    contract(
      "basic-jump-takeoff",
      "forceDirection",
      ["propulsion", "takeoff"],
      SHOULDERS_HIPS,
      "trunk/body projection direction proxy",
      {
        measurementCapability: "planar_kinematics",
        claimGuard:
          "Force direction is a body-motion proxy in the current video path; no ground-reaction-force vector is directly measured.",
      }
    ),
    contract(
      "basic-jump-takeoff",
      "trunkPosition",
      ["countermovement", "propulsion"],
      SHOULDERS_HIPS,
      "shoulder-midpoint to hip-midpoint trunk angle"
    ),
    contract(
      "basic-jump-takeoff",
      "symmetryBalance",
      ["countermovement", "takeoff"],
      LOWER_CHAIN,
      "left-right knee-angle difference",
      {
        measurementCapability: "planar_kinematics",
        precisionCapability: "multi_planar_kinematics",
      }
    ),
    contract(
      "basic-jump-takeoff",
      "takeoffCoordination",
      ["reversal", "propulsion", "takeoff"],
      LOWER_CHAIN,
      "late-clip bilateral knee extension"
    ),
    contract(
      "basic-jump-takeoff",
      "landingPreparation",
      ["takeoff"],
      LOWER_CHAIN,
      "late-clip bilateral knee angle"
    ),
  ],

  "landing-mechanics": [
    contract(
      "landing-mechanics",
      "footContactPosition",
      ["initial_contact"],
      HIPS_ANKLES,
      "ankle-midpoint horizontal offset from hip midpoint",
      {
        measurementCapability: "planar_kinematics",
        precisionCapability: "multi_planar_kinematics",
      }
    ),
    contract(
      "landing-mechanics",
      "kneeTracking",
      ["initial_contact", "peak_absorption"],
      KNEES_ANKLES,
      "knee horizontal offset from ankle",
      {
        measurementCapability: "planar_kinematics",
        precisionCapability: "multi_planar_kinematics",
      }
    ),
    contract(
      "landing-mechanics",
      "hipControl",
      ["initial_contact", "peak_absorption"],
      HIPS,
      "hip-midpoint vertical variance",
      {
        measurementCapability: "planar_kinematics",
        precisionCapability: "multi_planar_kinematics",
      }
    ),
    contract(
      "landing-mechanics",
      "trunkControl",
      ["initial_contact", "peak_absorption"],
      SHOULDERS_HIPS,
      "shoulder-midpoint to hip-midpoint trunk angle"
    ),
    contract(
      "landing-mechanics",
      "pelvicStability",
      ["initial_contact", "peak_absorption", "stabilization"],
      HIPS,
      "left-right hip-height difference",
      {
        measurementCapability: "planar_kinematics",
        precisionCapability: "multi_planar_kinematics",
      }
    ),
    contract(
      "landing-mechanics",
      "symmetry",
      ["initial_contact", "peak_absorption"],
      LOWER_CHAIN,
      "left-right knee-angle difference",
      {
        measurementCapability: "planar_kinematics",
        precisionCapability: "multi_planar_kinematics",
      }
    ),
    contract(
      "landing-mechanics",
      "softnessForceAbsorptionProxy",
      ["initial_contact", "peak_absorption"],
      LOWER_CHAIN,
      "peak bilateral knee-flexion proxy",
      {
        measurementCapability: "planar_kinematics",
        claimGuard:
          "Force absorption is approximated from landing kinematics; the current video path does not directly measure ground reaction force or impulse.",
      }
    ),
    contract(
      "landing-mechanics",
      "recoveryBalance",
      ["peak_absorption", "stabilization"],
      HIPS,
      "late-clip hip-midpoint lateral variance"
    ),
  ],
};

export function getMetricEvidenceContract(
  movementId: MovementId,
  metricId: string
): JointMapMetricEvidenceContract | null {
  return (
    JOINT_MAP_METRIC_EVIDENCE_CONTRACTS[movementId].find(
      (candidate) => candidate.metricId === metricId
    ) ?? null
  );
}
