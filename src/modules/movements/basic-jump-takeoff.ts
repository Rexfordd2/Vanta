import type { CueDefinition } from "@/types/cues";
import type { FaultDefinition } from "@/types/faults";
import type { MetricDefinition, ScoringModel } from "@/types/scoring";

export type BasicJumpTakeoffCameraAngleId = "side" | "front";
export type BasicJumpTakeoffVariant = "standard";

export interface BasicJumpTakeoffCameraAngleConfig {
  id: BasicJumpTakeoffCameraAngleId;
  label: string;
  support: "preferred" | "low-confidence";
  scoringSupport: "full" | "limited";
  coachNote: string;
}

export interface BasicJumpTakeoffVariantConfig {
  id: BasicJumpTakeoffVariant;
  label: string;
  coachNote: string;
}

export interface BasicJumpTakeoffCueDefinition extends CueDefinition {
  shortCue: string;
  detailedCue: string;
}

interface BasicJumpTakeoffMockFaultPattern {
  id: string;
  label: string;
  variant?: BasicJumpTakeoffVariant;
  faultIds: string[];
  metricAdjustments: Record<string, number>;
}

export const BASIC_JUMP_TAKEOFF_MOVEMENT_GOAL =
  "Measure force production mechanics and takeoff organization for a basic jump pattern.";

export const BASIC_JUMP_TAKEOFF_VARIANTS: BasicJumpTakeoffVariantConfig[] = [
  {
    id: "standard",
    label: "Standard Jump",
    coachNote:
      "V1 scores the shared countermovement takeoff pattern only. Future variants can layer on top of this flag.",
  },
];

export const BASIC_JUMP_TAKEOFF_CAMERA_ANGLES: BasicJumpTakeoffCameraAngleConfig[] =
  [
    {
      id: "side",
      label: "Side",
      support: "preferred",
      scoringSupport: "full",
      coachNote:
        "Best angle for loading depth, arm timing, triple-extension sequencing, trunk shape, and force direction.",
    },
    {
      id: "front",
      label: "Front",
      support: "low-confidence",
      scoringSupport: "limited",
      coachNote:
        "Front view is allowed when symmetry is clearly visible, but directional force and sequencing should carry lower confidence.",
    },
  ];

export const BASIC_JUMP_TAKEOFF_METRICS: MetricDefinition[] = [
  {
    id: "loadingPosition",
    label: "Loading Position",
    description:
      "Quality of the countermovement load before the athlete reverses into takeoff.",
    weight: 0.15,
    dimension: "quality",
    goodCriteria:
      "Athlete owns a clean, tense load with hips back, knees organized, and pressure through the whole foot.",
    faultCriteria:
      "Load is shallow, rushed, chaotic, or unstable before the athlete tries to leave the ground.",
  },
  {
    id: "armSwingTiming",
    label: "Arm Swing Timing",
    description:
      "Timing and intent of the arm swing relative to the load and launch.",
    weight: 0.1,
    dimension: "quality",
    goodCriteria:
      "Arms sweep with the load and punch through the takeoff without lagging behind the jump.",
    faultCriteria:
      "Arm action is passive, late, cut short, or disconnected from the takeoff rhythm.",
  },
  {
    id: "hipKneeAnkleSequencing",
    label: "Hip Knee Ankle Sequencing",
    description:
      "How well the lower body extends through the ground as the athlete leaves the floor.",
    weight: 0.2,
    dimension: "quality",
    goodCriteria:
      "Hips, knees, and ankles extend through one clean push with no obvious leak.",
    faultCriteria:
      "Triple extension is incomplete, mistimed, or cut off before the push is finished.",
  },
  {
    id: "forceDirection",
    label: "Force Direction",
    description:
      "How clearly the athlete directs force in the intended jump direction at takeoff.",
    weight: 0.15,
    dimension: "output",
    goodCriteria:
      "The body leaves the ground cleanly on the intended line with visible force through the floor.",
    faultCriteria:
      "Force sprays sideways, drifts off line, or lacks clear takeoff intent.",
  },
  {
    id: "trunkPosition",
    label: "Trunk Position",
    description:
      "Whether the chest and trunk stay organized through the load-to-launch transition.",
    weight: 0.1,
    dimension: "quality",
    goodCriteria:
      "Chest stays stacked and connected so the trunk helps transfer force through takeoff.",
    faultCriteria:
      "Chest collapses, trunk folds, or posture breaks as the athlete jumps.",
  },
  {
    id: "symmetryBalance",
    label: "Symmetry Balance",
    description:
      "How evenly the athlete organizes both sides during the load and push.",
    weight: 0.1,
    dimension: "quality",
    goodCriteria:
      "Both legs load and push evenly without obvious collapse, twist, or side bias.",
    faultCriteria:
      "One side leaks force, knees cave unevenly, or the athlete pushes asymmetrically.",
  },
  {
    id: "takeoffCoordination",
    label: "Takeoff Coordination",
    description:
      "Rhythm and timing quality of the overall countermovement-to-launch sequence.",
    weight: 0.1,
    dimension: "quality",
    goodCriteria:
      "Load, arm swing, and ground push connect into one fast, clean takeoff action.",
    faultCriteria:
      "Timing looks disconnected, sloppy, hesitant, or out of sequence at launch.",
  },
  {
    id: "landingPreparation",
    label: "Landing Preparation",
    description:
      "Whether the athlete finishes takeoff in a shape that prepares them to receive the landing.",
    weight: 0.1,
    dimension: "quality",
    goodCriteria:
      "Athlete leaves the floor with enough organization to find a clean, prepared landing.",
    faultCriteria:
      "Takeoff is so loose or rushed that the athlete looks unprepared to land under control.",
  },
];

export const BASIC_JUMP_TAKEOFF_SCORING_MODEL: ScoringModel = {
  id: "bjt-v2",
  movementId: "basic-jump-takeoff",
  version: "2.0.0",
  qualityWeight: 0.85,
  outputWeight: 0.15,
  consistencyWeight: 0.15,
  consistencyRepThreshold: 3,
  trialPassThreshold: 70,
};

export const BASIC_JUMP_TAKEOFF_FAULTS: FaultDefinition[] = [
  {
    id: "shallow_or_chaotic_load",
    movementId: "basic-jump-takeoff",
    name: "Shallow Or Chaotic Load",
    description:
      "The athlete never settles into a clean, tension-filled load before trying to jump.",
    athleteExplanation:
      "Your load is too quick or too shallow, so you are trying to jump before you own the position.",
    coachExplanation:
      "Countermovement depth and timing are inconsistent. The athlete is not organizing the pre-takeoff load with enough stiffness or intent.",
    severity: "major",
    metricId: "loadingPosition",
    linkedMetrics: ["takeoffCoordination", "hipKneeAnkleSequencing"],
    typicalScoreRange: [15, 60],
  },
  {
    id: "passive_or_late_arm_swing",
    movementId: "basic-jump-takeoff",
    name: "Passive Or Late Arm Swing",
    description:
      "Arm action is too passive or too late to contribute to the takeoff rhythm.",
    athleteExplanation:
      "Your arms are arriving late, so the jump loses rhythm and pop.",
    coachExplanation:
      "Upper-limb timing lags the countermovement. The arms are not helping set timing or contribute to takeoff intent.",
    severity: "major",
    metricId: "armSwingTiming",
    linkedMetrics: ["takeoffCoordination", "forceDirection"],
    typicalScoreRange: [20, 62],
  },
  {
    id: "poor_triple_extension",
    movementId: "basic-jump-takeoff",
    name: "Poor Triple Extension",
    description:
      "The lower body does not finish a clean hip-knee-ankle push through the floor.",
    athleteExplanation:
      "You are cutting off the push before your hips, knees, and ankles finish together.",
    coachExplanation:
      "The athlete is leaking force by under-extending or mistiming distal extension through takeoff.",
    severity: "critical",
    metricId: "hipKneeAnkleSequencing",
    linkedMetrics: ["forceDirection", "takeoffCoordination"],
    typicalScoreRange: [0, 58],
  },
  {
    id: "collapsing_chest_or_trunk",
    movementId: "basic-jump-takeoff",
    name: "Collapsing Chest Or Trunk",
    description:
      "The trunk loses shape and stiffness during the load or launch.",
    athleteExplanation:
      "Your chest drops or folds, so force is leaking before you leave the floor.",
    coachExplanation:
      "Visible trunk collapse or chest dump is disconnecting the athlete from a clean force-transfer line.",
    severity: "major",
    metricId: "trunkPosition",
    linkedMetrics: ["loadingPosition", "forceDirection"],
    typicalScoreRange: [10, 60],
  },
  {
    id: "asymmetrical_push",
    movementId: "basic-jump-takeoff",
    name: "Asymmetrical Push",
    description:
      "One side is doing more of the push and the athlete leaves the floor unevenly.",
    athleteExplanation:
      "You are not pushing evenly off both sides, so the jump drifts and loses force.",
    coachExplanation:
      "Takeoff shows a clear side bias with uneven contribution from the lower limbs.",
    severity: "major",
    metricId: "symmetryBalance",
    linkedMetrics: ["forceDirection", "landingPreparation"],
    typicalScoreRange: [15, 62],
  },
  {
    id: "knees_caving_on_load",
    movementId: "basic-jump-takeoff",
    name: "Knees Caving On Load",
    description:
      "The knees collapse inward as the athlete loads instead of staying organized over the feet.",
    athleteExplanation:
      "Your knees are falling in on the load, which weakens the push before takeoff.",
    coachExplanation:
      "Frontal-plane knee collapse is present in the countermovement and is likely reducing tension and symmetry.",
    severity: "critical",
    metricId: "loadingPosition",
    linkedMetrics: ["symmetryBalance", "landingPreparation"],
    typicalScoreRange: [0, 55],
  },
  {
    id: "drifting_directionally_on_takeoff",
    movementId: "basic-jump-takeoff",
    name: "Drifting Directionally On Takeoff",
    description:
      "The body leaves the floor with sideways or off-line drift instead of a clean takeoff path.",
    athleteExplanation:
      "You are drifting off line on takeoff instead of leaving the floor clean.",
    coachExplanation:
      "Directional force is not centered on the intended jump line, often with visible lateral or rotational drift.",
    severity: "major",
    metricId: "forceDirection",
    linkedMetrics: ["symmetryBalance", "trunkPosition"],
    typicalScoreRange: [10, 62],
  },
  {
    id: "low_takeoff_intent",
    movementId: "basic-jump-takeoff",
    name: "Low Takeoff Intent",
    description:
      "The athlete is organized enough to jump but does not drive through the floor with enough conviction.",
    athleteExplanation:
      "The jump looks too soft. You need to drive harder through the floor.",
    coachExplanation:
      "The pattern is present, but intent into the ground is muted and the athlete is under-attacking the takeoff.",
    severity: "major",
    metricId: "forceDirection",
    linkedMetrics: ["hipKneeAnkleSequencing", "takeoffCoordination"],
    typicalScoreRange: [15, 66],
  },
  {
    id: "disconnected_takeoff_timing",
    movementId: "basic-jump-takeoff",
    name: "Disconnected Takeoff Timing",
    description:
      "Load, arm swing, and push do not connect into one coordinated jump action.",
    athleteExplanation:
      "Your timing is off, so the jump looks broken into separate pieces instead of one punch.",
    coachExplanation:
      "Segment timing is out of sync across countermovement, upper-limb contribution, and lower-limb push.",
    severity: "critical",
    metricId: "takeoffCoordination",
    linkedMetrics: ["armSwingTiming", "hipKneeAnkleSequencing"],
    typicalScoreRange: [0, 58],
  },
  {
    id: "poor_landing_prep",
    movementId: "basic-jump-takeoff",
    name: "Poor Landing Prep",
    description:
      "The athlete leaves the floor without enough organization to receive the landing well.",
    athleteExplanation:
      "You are leaving the floor messy, so the landing looks unprepared before you even come down.",
    coachExplanation:
      "Takeoff shape does not set up a controlled landing and likely reflects a rushed or unstable launch pattern.",
    severity: "major",
    metricId: "landingPreparation",
    linkedMetrics: ["symmetryBalance", "takeoffCoordination"],
    typicalScoreRange: [15, 64],
  },
];

export const BASIC_JUMP_TAKEOFF_CUES: BasicJumpTakeoffCueDefinition[] = [
  {
    id: "load_with_tension",
    movementId: "basic-jump-takeoff",
    faultId: "shallow_or_chaotic_load",
    athleteCue: "Load with tension.",
    shortCue: "Load with tension.",
    detailedCue: "Own the load first, then reverse hard out of it.",
    coachNote:
      "Use when the countermovement is rushed or too shallow to build a strong launch position.",
    priority: 1,
    phase: "setup",
  },
  {
    id: "sweep_then_punch",
    movementId: "basic-jump-takeoff",
    faultId: "passive_or_late_arm_swing",
    athleteCue: "Sweep then punch.",
    shortCue: "Sweep then punch.",
    detailedCue: "Sweep the arms with the load, then punch them through the takeoff.",
    coachNote:
      "Best when the arms lag behind the jump or stay too passive to help timing and intent.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "extend_hips_knees_ankles",
    movementId: "basic-jump-takeoff",
    faultId: "poor_triple_extension",
    athleteCue: "Extend hips, knees, ankles.",
    shortCue: "Extend hips, knees, ankles.",
    detailedCue:
      "Finish the whole lower-body push through the floor instead of cutting it off early.",
    coachNote:
      "Cue complete triple extension when the athlete leaks force before the push is finished.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "stay_tall_through_takeoff",
    movementId: "basic-jump-takeoff",
    faultId: "collapsing_chest_or_trunk",
    athleteCue: "Stay tall through takeoff.",
    shortCue: "Stay tall through takeoff.",
    detailedCue:
      "Keep the chest organized and connected while the legs drive through the jump.",
    coachNote:
      "Primary trunk cue when the athlete folds or dumps the chest during launch.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "push_even_off_both_sides",
    movementId: "basic-jump-takeoff",
    faultId: "asymmetrical_push",
    athleteCue: "Push even off both sides.",
    shortCue: "Push even off both sides.",
    detailedCue:
      "Leave the floor evenly instead of letting one side dominate the push.",
    coachNote:
      "Good when takeoff shows a clear right-left bias and the athlete drifts off one side.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "own_the_load",
    movementId: "basic-jump-takeoff",
    faultId: "knees_caving_on_load",
    athleteCue: "Own the load.",
    shortCue: "Own the load.",
    detailedCue:
      "Stay strong through the load and keep the knees organized over the feet.",
    coachNote:
      "Use when valgus or soft knees show up before the athlete ever starts the push.",
    priority: 1,
    phase: "setup",
  },
  {
    id: "leave_the_floor_straight",
    movementId: "basic-jump-takeoff",
    faultId: "drifting_directionally_on_takeoff",
    athleteCue: "Leave the floor straight.",
    shortCue: "Leave the floor straight.",
    detailedCue:
      "Push on the jump line and finish the takeoff without drifting off it.",
    coachNote:
      "Useful when the body leaks sideways or rotates off the intended jump direction.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "drive_through_the_floor",
    movementId: "basic-jump-takeoff",
    faultId: "low_takeoff_intent",
    athleteCue: "Drive through the floor.",
    shortCue: "Drive through the floor.",
    detailedCue:
      "Attack the ground harder so the takeoff has more conviction and pop.",
    coachNote:
      "Use when positions are mostly present but the athlete is not putting enough intent into the push.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "jump_clean_not_sloppy",
    movementId: "basic-jump-takeoff",
    faultId: "disconnected_takeoff_timing",
    athleteCue: "Jump clean, not sloppy.",
    shortCue: "Jump clean, not sloppy.",
    detailedCue:
      "Connect the load, arm swing, and push into one quick, clean takeoff.",
    coachNote:
      "Primary rhythm cue when the whole jump looks broken into separate parts.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "prepare_to_land",
    movementId: "basic-jump-takeoff",
    faultId: "poor_landing_prep",
    athleteCue: "Prepare to land.",
    shortCue: "Prepare to land.",
    detailedCue:
      "Finish the takeoff in a shape that lets you find the landing under control.",
    coachNote:
      "Use when takeoff organization is so loose that the landing already looks compromised.",
    priority: 1,
    phase: "landing",
  },
];

export const BASIC_JUMP_TAKEOFF_MOCK_PATTERNS: BasicJumpTakeoffMockFaultPattern[] =
  [
    {
      id: "clean_takeoff",
      label: "Clean takeoff",
      variant: "standard",
      faultIds: [],
      metricAdjustments: {},
    },
    {
      id: "soft_rushed_jump",
      label: "Soft rushed jump",
      variant: "standard",
      faultIds: [
        "passive_or_late_arm_swing",
        "low_takeoff_intent",
        "disconnected_takeoff_timing",
      ],
      metricAdjustments: {
        armSwingTiming: -24,
        forceDirection: -18,
        takeoffCoordination: -28,
      },
    },
    {
      id: "shallow_valgus_load",
      label: "Shallow valgus load",
      variant: "standard",
      faultIds: [
        "shallow_or_chaotic_load",
        "knees_caving_on_load",
        "asymmetrical_push",
      ],
      metricAdjustments: {
        loadingPosition: -32,
        symmetryBalance: -24,
        landingPreparation: -10,
      },
    },
    {
      id: "collapsed_drifting_takeoff",
      label: "Collapsed drifting takeoff",
      variant: "standard",
      faultIds: [
        "collapsing_chest_or_trunk",
        "drifting_directionally_on_takeoff",
        "poor_landing_prep",
      ],
      metricAdjustments: {
        trunkPosition: -30,
        forceDirection: -24,
        landingPreparation: -20,
      },
    },
    {
      id: "underfinished_push",
      label: "Underfinished push",
      variant: "standard",
      faultIds: ["poor_triple_extension", "low_takeoff_intent"],
      metricAdjustments: {
        hipKneeAnkleSequencing: -34,
        forceDirection: -18,
        takeoffCoordination: -8,
      },
    },
    {
      id: "sloppy_full_sequence",
      label: "Sloppy full sequence",
      variant: "standard",
      faultIds: [
        "asymmetrical_push",
        "disconnected_takeoff_timing",
        "poor_landing_prep",
      ],
      metricAdjustments: {
        symmetryBalance: -20,
        takeoffCoordination: -30,
        landingPreparation: -22,
      },
    },
  ];

export const BASIC_JUMP_TAKEOFF_CONFIG = {
  movementId: "basic-jump-takeoff" as const,
  goal: BASIC_JUMP_TAKEOFF_MOVEMENT_GOAL,
  variants: BASIC_JUMP_TAKEOFF_VARIANTS,
  defaultVariant: "standard" as const,
  cameraAngles: BASIC_JUMP_TAKEOFF_CAMERA_ANGLES,
  metricDefinitions: BASIC_JUMP_TAKEOFF_METRICS,
  scoringModel: BASIC_JUMP_TAKEOFF_SCORING_MODEL,
  faults: BASIC_JUMP_TAKEOFF_FAULTS,
  cues: BASIC_JUMP_TAKEOFF_CUES,
  mockPatterns: BASIC_JUMP_TAKEOFF_MOCK_PATTERNS,
};
