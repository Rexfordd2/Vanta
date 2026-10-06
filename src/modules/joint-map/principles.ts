import type { JointMapPrinciple, MeasurementTier } from "./types";

/**
 * Evidence governance for the joint map.
 *
 * The distinction between observed, derived, and inferred evidence is deliberate:
 * Vanta must not present a coaching inference as if a phone camera measured it directly.
 */
export const JOINT_MAP_PRINCIPLES: JointMapPrinciple[] = [
  {
    id: "observe-before-infer",
    name: "Observe Before Infer",
    evidenceClass: "observed",
    description:
      "Only score variables that are observable from the submitted view and capture quality.",
    operatingRule:
      "Unsupported views, weak visibility, or inadequate temporal coverage must cap confidence or route to review/recapture.",
  },
  {
    id: "task-and-phase-first",
    name: "Task And Phase First",
    evidenceClass: "derived",
    description:
      "A joint position only has meaning in the movement task and phase in which it occurs.",
    operatingRule:
      "Do not grade an isolated angle without the movement goal, camera view, and relevant movement phase.",
  },
  {
    id: "chain-over-joint",
    name: "Chain Over Joint",
    evidenceClass: "derived",
    description:
      "Prioritize foot-knee-hip-pelvis-trunk and arm-leg relationships over isolated joint snapshots.",
    operatingRule:
      "Fault logic should retain the segment or joint-chain evidence that contributed to the conclusion.",
  },
  {
    id: "time-series-over-keyframe",
    name: "Time Series Over Keyframe",
    evidenceClass: "derived",
    description:
      "Sequencing and changes across frames are stronger evidence than one visually convenient frame.",
    operatingRule:
      "Temporal metrics require adequate frame count and time span; otherwise confidence must be reduced.",
  },
  {
    id: "repeatability-before-personalization",
    name: "Repeatability Before Personalization",
    evidenceClass: "derived",
    description:
      "One rep is an observation; repeated comparable reps are stronger evidence of an athlete pattern.",
    operatingRule:
      "Personal baselines and progress claims require repeated captures with comparable capture metadata.",
  },
  {
    id: "kinematics-are-not-kinetics",
    name: "Kinematics Are Not Kinetics",
    evidenceClass: "inferred",
    description:
      "Video-derived position and velocity do not directly measure ground reaction force, joint moments, or tissue loading.",
    operatingRule:
      "Use explicit proxy language unless force/kinetic instrumentation or a separately validated dynamics model is present.",
  },
  {
    id: "progressive-precision",
    name: "Progressive Precision",
    evidenceClass: "inferred",
    description:
      "Use the least expensive measurement tier that can answer the decision-critical coaching question.",
    operatingRule:
      "Escalate from one phone to two views, 3D reconstruction, or kinetic instrumentation only when the cheaper tier cannot observe the required variable.",
  },
];

export const MEASUREMENT_TIERS: MeasurementTier[] = [
  {
    id: "single_view_2d",
    rank: 0,
    relativeCost: "lowest",
    capabilities: ["planar_kinematics"],
    description:
      "One phone/camera for controlled planar movement, timing proxies, and repeated screening.",
  },
  {
    id: "dual_view_2d",
    rank: 1,
    relativeCost: "low",
    capabilities: ["planar_kinematics", "multi_planar_kinematics"],
    description:
      "Two coordinated views to improve plane coverage and reduce occlusion uncertainty.",
  },
  {
    id: "multi_camera_3d",
    rank: 2,
    relativeCost: "moderate",
    capabilities: [
      "planar_kinematics",
      "multi_planar_kinematics",
      "three_dimensional_kinematics",
    ],
    description:
      "Calibrated multi-camera reconstruction for decision-critical 3D kinematics.",
  },
  {
    id: "kinetics",
    rank: 3,
    relativeCost: "high",
    capabilities: [
      "planar_kinematics",
      "multi_planar_kinematics",
      "three_dimensional_kinematics",
      "ground_reaction_force",
      "joint_kinetics",
    ],
    description:
      "3D kinematics plus force instrumentation or a separately validated dynamics workflow.",
  },
];
