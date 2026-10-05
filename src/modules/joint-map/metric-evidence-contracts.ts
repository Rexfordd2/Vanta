import type { MovementId } from "@/types/movements";
import type { JointMapMetricEvidenceContract } from "./types";

const TRUNK_PELVIS = [
  "left_shoulder",
  "right_shoulder",
  "left_hip",
  "right_hip",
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

const FULL_CHAIN = [...TRUNK_PELVIS, "left_knee", "right_knee", "left_ankle", "right_ankle"];

function contract(
  movementId: MovementId,
  metricId: string,
  phaseIds: string[],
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
    phaseIds,
    landmarks,
    chain,
    measurementCapability: options.measurementCapability,
    ...(options.precisionCapability
      ? { precisionCapability: options.precisionCapability }
      : {}),
    ...(options.claimGuard ? { claimGuard: options.claimGuard } : {}),
  };
}

export const JOINT_MAP_METRIC_EVIDENCE_CONTRACTS: Record<
  MovementId,
  JointMapMetricEvidenceContract[]
> = {
  "first-step-acceleration": [
    contract(
      "first-step-acceleration",
      "projectionAngle",
      ["first_movement", "launch"],
      TRUNK_PELVIS,
      "trunk-pelvis projection"
    ),
    contract(
      "first-step-acceleration",
      "frontShinAngle",
      ["first_movement", "launch"],
      LOWER_CHAIN,
      "hip-knee-ankle drive line"
    ),
    contract(
      "first-step-acceleration",
      "rearLegTripleExtension",
      ["launch"],
      LOWER_CHAIN,
      "rear hip-knee-ankle extension"
    ),
    contract(
      "first-step-acceleration",
      "firstStepPlacement",
      ["first_contact"],
      ["left_hip", "right_hip", "left_ankle", "right_ankle"],
      "pelvis-foot placement"
    ),
    contract(
      "first-step-acceleration",
      "armActionTiming",
      ["first_movement", "launch"],
      [...ARM_CHAIN, "left_hip", "right_hip"],
      "arm-pelvis timing"
    ),
    contract(
      "first-step-acceleration",
      "headTorsoPelvisAlignment",
      ["set", "launch"],
      TRUNK_PELVIS,
      "trunk-pelvis alignment"
    ),
    contract(
      "first-step-acceleration",
      "wastedMotionPenalty",
      ["set", "first_movement"],
      ["left_hip", "right_hip", "left_ankle", "right_ankle"],
      "pre-launch displacement"
    ),
    contract(
      "first-step-acceleration",
      "launchEfficiency",
      ["first_movement", "launch", "first_contact"],
      FULL_CHAIN,
      "whole-body launch trajectory",
      {
        measurementCapability: "planar_kinematics",
        claimGuard:
          "Launch efficiency is a video-derived movement proxy, not a direct measurement of propulsive force or mechanical efficiency.",
      }
    ),
  ],

  "sprint-mechanics": [
    contract(
      "sprint-mechanics",
      "postureAndProjection",
      ["contact", "stance", "toe_off"],
      TRUNK_PELVIS,
      "trunk-pelvis sprint line"
    ),
    contract(
      "sprint-mechanics",
      "shinAnglesAndStrikePattern",
      ["contact", "stance"],
      LOWER_CHAIN,
      "hip-knee-ankle strike line"
    ),
    contract(
      "sprint-mechanics",
      "frontsideMechanics",
      ["swing"],
      LOWER_CHAIN,
      "frontside hip-knee-ankle recovery"
    ),
    contract(
      "sprint-mechanics",
      "backsideRecoveryEfficiency",
      ["toe_off", "swing"],
      LOWER_CHAIN,
      "backside-to-frontside leg recovery"
    ),
    contract(
      "sprint-mechanics",
      "armActionRhythm",
      ["contact", "swing", "next_contact"],
      ARM_CHAIN,
      "shoulder-elbow-wrist rhythm"
    ),
    contract(
      "sprint-mechanics",
      "pelvisTrunkStability",
      ["contact", "stance", "swing"],
      TRUNK_PELVIS,
      "pelvis-trunk stability",
      {
        measurementCapability: "planar_kinematics",
        precisionCapability: "multi_planar_kinematics",
      }
    ),
    contract(
      "sprint-mechanics",
      "strideTimingRhythm",
      ["contact", "next_contact"],
      ["left_ankle", "right_ankle", "left_hip", "right_hip"],
      "contact-to-contact timing"
    ),
    contract(
      "sprint-mechanics",
      "contactEfficiencyProxy",
      ["contact", "stance", "toe_off"],
      LOWER_CHAIN,
      "stance/contact kinematic proxy",
      {
        measurementCapability: "planar_kinematics",
        claimGuard:
          "Contact efficiency is inferred from video timing and positions; it is not direct ground-contact force, impulse, or force-time measurement.",
      }
    ),
  ],

  "basic-jump-takeoff": [
    contract(
      "basic-jump-takeoff",
      "loadingPosition",
      ["countermovement", "reversal"],
      LOWER_CHAIN,
      "hip-knee-ankle loading chain"
    ),
    contract(
      "basic-jump-takeoff",
      "armSwingTiming",
      ["countermovement", "propulsion"],
      [...ARM_CHAIN, "left_hip", "right_hip"],
      "arm-load-propulsion timing"
    ),
    contract(
      "basic-jump-takeoff",
      "hipKneeAnkleSequencing",
      ["reversal", "propulsion", "takeoff"],
      LOWER_CHAIN,
      "hip-knee-ankle extension sequence"
    ),
    contract(
      "basic-jump-takeoff",
      "forceDirection",
      ["propulsion", "takeoff"],
      FULL_CHAIN,
      "body projection direction proxy",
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
      TRUNK_PELVIS,
      "trunk-pelvis position"
    ),
    contract(
      "basic-jump-takeoff",
      "symmetryBalance",
      ["countermovement", "takeoff"],
      LOWER_CHAIN,
      "bilateral lower-chain symmetry",
      {
        measurementCapability: "planar_kinematics",
        precisionCapability: "multi_planar_kinematics",
      }
    ),
    contract(
      "basic-jump-takeoff",
      "takeoffCoordination",
      ["reversal", "propulsion", "takeoff"],
      [...FULL_CHAIN, ...ARM_CHAIN],
      "whole-body takeoff timing"
    ),
    contract(
      "basic-jump-takeoff",
      "landingPreparation",
      ["takeoff"],
      FULL_CHAIN,
      "takeoff shape preceding landing"
    ),
  ],

  "landing-mechanics": [
    contract(
      "landing-mechanics",
      "footContactPosition",
      ["initial_contact"],
      ["left_hip", "right_hip", "left_ankle", "right_ankle"],
      "pelvis-foot contact position",
      {
        measurementCapability: "planar_kinematics",
        precisionCapability: "multi_planar_kinematics",
      }
    ),
    contract(
      "landing-mechanics",
      "kneeTracking",
      ["initial_contact", "peak_absorption"],
      LOWER_CHAIN,
      "hip-knee-ankle frontal tracking",
      {
        measurementCapability: "planar_kinematics",
        precisionCapability: "multi_planar_kinematics",
      }
    ),
    contract(
      "landing-mechanics",
      "hipControl",
      ["initial_contact", "peak_absorption"],
      [...TRUNK_PELVIS, "left_knee", "right_knee"],
      "pelvis-hip absorption control",
      {
        measurementCapability: "planar_kinematics",
        precisionCapability: "multi_planar_kinematics",
      }
    ),
    contract(
      "landing-mechanics",
      "trunkControl",
      ["initial_contact", "peak_absorption"],
      TRUNK_PELVIS,
      "trunk-pelvis control"
    ),
    contract(
      "landing-mechanics",
      "pelvicStability",
      ["initial_contact", "peak_absorption", "stabilization"],
      ["left_hip", "right_hip", "left_shoulder", "right_shoulder"],
      "bilateral pelvic stability",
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
      "bilateral lower-chain symmetry",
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
      "lower-limb flexion absorption proxy",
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
      [...TRUNK_PELVIS, "left_ankle", "right_ankle"],
      "post-landing stabilization"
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
