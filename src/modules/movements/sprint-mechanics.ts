import type { CueDefinition } from "@/types/cues";
import type { FaultDefinition } from "@/types/faults";
import type { MetricDefinition, ScoringModel } from "@/types/scoring";

export type SprintMechanicsCameraAngleId = "side" | "rear_45" | "front";

export interface SprintMechanicsCameraAngleConfig {
  id: SprintMechanicsCameraAngleId;
  label: string;
  support: "preferred" | "fallback" | "low-confidence";
  scoringSupport: "full" | "limited";
  coachNote: string;
}

export interface SprintMechanicsCueDefinition extends CueDefinition {
  shortCue: string;
  detailedCue: string;
}

interface SprintMechanicsMockFaultPattern {
  id: string;
  label: string;
  faultIds: string[];
  metricAdjustments: Record<string, number>;
}

export const SPRINT_MECHANICS_MOVEMENT_GOAL =
  "Measure posture, rhythm, force application, and efficiency through acceleration or upright sprinting.";

export const SPRINT_MECHANICS_CAMERA_ANGLES: SprintMechanicsCameraAngleConfig[] = [
  {
    id: "side",
    label: "Side",
    support: "preferred",
    scoringSupport: "full",
    coachNote:
      "Best angle for posture, projection, strike timing, frontside action, and contact efficiency.",
  },
  {
    id: "rear_45",
    label: "Rear 45",
    support: "fallback",
    scoringSupport: "full",
    coachNote:
      "Usable when side view is not available, but strike location and trunk control should carry lower confidence.",
  },
  {
    id: "front",
    label: "Front",
    support: "low-confidence",
    scoringSupport: "limited",
    coachNote:
      "Front view can help with symmetry and arm path, but it is weak for contact location and force direction.",
  },
];

export const SPRINT_MECHANICS_METRICS: MetricDefinition[] = [
  {
    id: "postureAndProjection",
    label: "Posture And Projection",
    description:
      "How well the athlete carries posture and projects force in the intended sprint direction.",
    weight: 0.15,
    dimension: "quality",
    goodCriteria:
      "Torso angle matches the sprint phase and the body line projects force cleanly down the track.",
    faultCriteria:
      "Athlete drifts upright too early, folds, or sends force in a direction that does not move the run forward.",
  },
  {
    id: "shinAnglesAndStrikePattern",
    label: "Shin Angles And Strike Pattern",
    description:
      "Whether the stance shin direction and foot strike pattern support clean force application.",
    weight: 0.15,
    dimension: "quality",
    goodCriteria:
      "Shin direction matches the intended push and the foot strikes close to the center of mass.",
    faultCriteria:
      "Foot lands ahead, shin blocks force, or strike pattern creates braking into the next step.",
  },
  {
    id: "frontsideMechanics",
    label: "Frontside Mechanics",
    description:
      "Quality of knee lift, heel recovery, and frontside organization before the next strike.",
    weight: 0.15,
    dimension: "quality",
    goodCriteria:
      "Athlete recovers forward with clean thigh lift and prepares to attack the ground from frontside.",
    faultCriteria:
      "Frontside lift stays low, delayed, or disconnected from the next strike.",
  },
  {
    id: "backsideRecoveryEfficiency",
    label: "Backside Recovery Efficiency",
    description:
      "How efficiently the athlete recovers from backside without cycling too long behind the body.",
    weight: 0.1,
    dimension: "quality",
    goodCriteria:
      "Backside recovers quickly and returns forward without hanging behind the hips.",
    faultCriteria:
      "Leg spends too long behind the body and recovery path delays the next step.",
  },
  {
    id: "armActionRhythm",
    label: "Arm Action Rhythm",
    description:
      "Timing, direction, and relaxation of arm action relative to lower-body rhythm.",
    weight: 0.1,
    dimension: "quality",
    goodCriteria:
      "Hands stay rhythmic and direct with relaxed shoulders and no excess crossover.",
    faultCriteria:
      "Arms cross, tighten, or lose rhythm and start driving unwanted rotation.",
  },
  {
    id: "pelvisTrunkStability",
    label: "Pelvis Trunk Stability",
    description:
      "How well the pelvis and trunk stay stacked and stable while sprint forces rise.",
    weight: 0.1,
    dimension: "quality",
    goodCriteria:
      "Pelvis stays tall and trunk stays quiet enough to transfer force cleanly step to step.",
    faultCriteria:
      "Torso rotates, trunk wobbles, or hips collapse and leak force.",
  },
  {
    id: "strideTimingRhythm",
    label: "Stride Timing Rhythm",
    description:
      "Consistency of step timing and the ability to keep smooth sprint rhythm without reaching.",
    weight: 0.15,
    dimension: "quality",
    goodCriteria:
      "Stride timing looks smooth and repeatable without extra pause, reach, or rush.",
    faultCriteria:
      "Step timing varies, athlete reaches for the ground, or rhythm breaks across contacts.",
  },
  {
    id: "contactEfficiencyProxy",
    label: "Contact Efficiency Proxy",
    description:
      "Proxy for how efficiently the athlete punches the ground and exits contact.",
    weight: 0.1,
    dimension: "output",
    goodCriteria:
      "Ground contacts look quick, stacked, and forceful with clean exit back into the next step.",
    faultCriteria:
      "Contacts look long, reaching, or weak and do not return force efficiently.",
  },
];

export const SPRINT_MECHANICS_SCORING_MODEL: ScoringModel = {
  id: "sm-v2",
  movementId: "sprint-mechanics",
  version: "2.0.0",
  qualityWeight: 0.9,
  outputWeight: 0.1,
  consistencyWeight: 0.15,
  consistencyRepThreshold: 3,
  trialPassThreshold: 72,
};

export const SPRINT_MECHANICS_FAULTS: FaultDefinition[] = [
  {
    id: "overstriding",
    movementId: "sprint-mechanics",
    name: "Overstriding",
    description:
      "The foot is striking too far ahead of the hips and creating a visible brake on contact.",
    athleteExplanation:
      "Your foot is landing too far in front, so each step has to stop you before it can move you.",
    coachExplanation:
      "Contact is occurring ahead of the center of mass, usually with a blocking shin and longer braking time into stance.",
    severity: "critical",
    metricId: "shinAnglesAndStrikePattern",
    linkedMetrics: [
      "shinAnglesAndStrikePattern",
      "strideTimingRhythm",
      "contactEfficiencyProxy",
    ],
    typicalScoreRange: [0, 62],
  },
  {
    id: "low_frontside_mechanics",
    movementId: "sprint-mechanics",
    name: "Low Frontside Mechanics",
    description:
      "The athlete is not organizing the swing leg well on the frontside before the next strike.",
    athleteExplanation:
      "The knee and foot are not coming through cleanly in front, so the next step arrives late and flat.",
    coachExplanation:
      "Reduced thigh separation and weak frontside organization are limiting step timing and attack into the next contact.",
    severity: "major",
    metricId: "frontsideMechanics",
    linkedMetrics: ["frontsideMechanics", "strideTimingRhythm"],
    typicalScoreRange: [10, 60],
  },
  {
    id: "excessive_backside_cycling",
    movementId: "sprint-mechanics",
    name: "Excessive Backside Cycling",
    description:
      "The recovery leg is spending too much time behind the body before returning forward.",
    athleteExplanation:
      "Your leg is hanging behind you too long, which slows how quickly you can get back to the next step.",
    coachExplanation:
      "Backside swing duration is excessive, delaying frontside repositioning and usually showing up as a long rear-side cycle.",
    severity: "major",
    metricId: "backsideRecoveryEfficiency",
    linkedMetrics: ["backsideRecoveryEfficiency", "frontsideMechanics"],
    typicalScoreRange: [10, 62],
  },
  {
    id: "poor_shin_direction",
    movementId: "sprint-mechanics",
    name: "Poor Shin Direction",
    description:
      "The stance shin is not aligned with the intended direction of force into the ground.",
    athleteExplanation:
      "Your shin angle is not pointed where you want to drive, so force is leaking instead of pushing you through the step.",
    coachExplanation:
      "Shin orientation is not matching the projection line, which is reducing directional force and strike quality.",
    severity: "critical",
    metricId: "shinAnglesAndStrikePattern",
    linkedMetrics: ["shinAnglesAndStrikePattern", "postureAndProjection"],
    typicalScoreRange: [0, 58],
  },
  {
    id: "arm_crossover_or_poor_arm_rhythm",
    movementId: "sprint-mechanics",
    name: "Arm Crossover Or Poor Arm Rhythm",
    description:
      "Arm action is crossing or mistimed enough to disrupt sprint rhythm and trunk organization.",
    athleteExplanation:
      "Your arms are crossing or losing rhythm, which makes the run feel tight and less coordinated.",
    coachExplanation:
      "Upper-limb timing is adding transverse rotation and disrupting clean sagittal rhythm through the stride cycle.",
    severity: "major",
    metricId: "armActionRhythm",
    linkedMetrics: ["armActionRhythm", "pelvisTrunkStability"],
    typicalScoreRange: [15, 62],
  },
  {
    id: "torso_rotation_or_instability",
    movementId: "sprint-mechanics",
    name: "Torso Rotation Or Instability",
    description:
      "The trunk is rotating or wobbling enough to leak force and disturb efficient sprint shape.",
    athleteExplanation:
      "Your trunk is moving too much side to side or rotating, so the force you make is not staying pointed where you want it.",
    coachExplanation:
      "Excess transverse or frontal-plane trunk motion is reducing stiffness and impairing force transfer between contacts.",
    severity: "major",
    metricId: "pelvisTrunkStability",
    linkedMetrics: ["pelvisTrunkStability", "armActionRhythm"],
    typicalScoreRange: [15, 60],
  },
  {
    id: "collapsing_hips_or_pelvis_drop",
    movementId: "sprint-mechanics",
    name: "Collapsing Hips Or Pelvis Drop",
    description:
      "The hips are dropping or losing vertical stiffness during support instead of staying tall through contact.",
    athleteExplanation:
      "Your hips are dropping on the step, which makes you sink instead of moving cleanly forward.",
    coachExplanation:
      "Pelvic height is not being maintained at support, often with visible drop or collapse that lengthens contact and leaks force.",
    severity: "critical",
    metricId: "pelvisTrunkStability",
    linkedMetrics: ["pelvisTrunkStability", "contactEfficiencyProxy"],
    typicalScoreRange: [0, 56],
  },
  {
    id: "inconsistent_stride_rhythm",
    movementId: "sprint-mechanics",
    name: "Inconsistent Stride Rhythm",
    description:
      "Step timing is changing too much from stride to stride and the run loses smooth rhythm.",
    athleteExplanation:
      "Your rhythm is inconsistent, so the run looks rushed on some steps and stretched on others.",
    coachExplanation:
      "Temporal rhythm is unstable across the stride cycle, usually with alternating reach, rush, or delayed contacts.",
    severity: "major",
    metricId: "strideTimingRhythm",
    linkedMetrics: ["strideTimingRhythm", "contactEfficiencyProxy"],
    typicalScoreRange: [10, 60],
  },
  {
    id: "reaching_for_ground",
    movementId: "sprint-mechanics",
    name: "Reaching For Ground",
    description:
      "The athlete is searching forward for the ground instead of punching down into the next contact.",
    athleteExplanation:
      "You are reaching out for the ground instead of striking down underneath yourself.",
    coachExplanation:
      "The athlete is casting the foot forward before stance rather than attacking down from frontside, often increasing contact time.",
    severity: "critical",
    metricId: "contactEfficiencyProxy",
    linkedMetrics: [
      "contactEfficiencyProxy",
      "frontsideMechanics",
      "strideTimingRhythm",
    ],
    typicalScoreRange: [0, 55],
  },
  {
    id: "weak_force_direction",
    movementId: "sprint-mechanics",
    name: "Weak Force Direction",
    description:
      "Force is being applied without a clean directional push that carries the body efficiently through the sprint step.",
    athleteExplanation:
      "You are making effort, but the push is not directed well enough to keep the run moving efficiently.",
    coachExplanation:
      "Projection line and strike direction are not coordinated, so force is present but poorly oriented into useful sprint motion.",
    severity: "critical",
    metricId: "postureAndProjection",
    linkedMetrics: [
      "postureAndProjection",
      "shinAnglesAndStrikePattern",
      "contactEfficiencyProxy",
    ],
    typicalScoreRange: [0, 58],
  },
];

export const SPRINT_MECHANICS_CUES: SprintMechanicsCueDefinition[] = [
  {
    id: "strike_under_hips",
    movementId: "sprint-mechanics",
    faultId: "overstriding",
    athleteCue: "Strike under hips.",
    shortCue: "Strike under hips.",
    detailedCue: "Bring the strike back under the hips instead of landing out in front.",
    coachNote:
      "Use when the athlete is clearly braking at contact and needs a cleaner under-hip strike pattern.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "step_over_drive_down",
    movementId: "sprint-mechanics",
    faultId: "low_frontside_mechanics",
    athleteCue: "Step over, drive down.",
    shortCue: "Step over, drive down.",
    detailedCue: "Bring the leg through on the frontside, then drive the step down under the body.",
    coachNote:
      "Good for low knee lift and poor frontside organization without adding extra reach.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "recover_forward_not_behind",
    movementId: "sprint-mechanics",
    faultId: "excessive_backside_cycling",
    athleteCue: "Recover forward, not behind.",
    shortCue: "Recover forward.",
    detailedCue: "Snap the recovery forward sooner instead of letting the leg hang behind.",
    coachNote:
      "Use when backside swing lingers and delays the frontside step pattern.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "point_shin_where_you_push",
    movementId: "sprint-mechanics",
    faultId: "poor_shin_direction",
    athleteCue: "Point shin where you push.",
    shortCue: "Point shin where you push.",
    detailedCue: "Set the shin on the same line as the direction you want to drive.",
    coachNote:
      "Useful when shin angle blocks the force line and the athlete needs a cleaner directional cue.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "fast_hands_relaxed_shoulders",
    movementId: "sprint-mechanics",
    faultId: "arm_crossover_or_poor_arm_rhythm",
    athleteCue: "Fast hands, relaxed shoulders.",
    shortCue: "Fast hands, relaxed shoulders.",
    detailedCue: "Keep the hands moving fast while the shoulders stay quiet and relaxed.",
    coachNote:
      "Helps clean up crossover and tension without overloading the athlete with arm mechanics detail.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "stay_stable_through_trunk",
    movementId: "sprint-mechanics",
    faultId: "torso_rotation_or_instability",
    athleteCue: "Stay stable through trunk.",
    shortCue: "Stay stable through trunk.",
    detailedCue: "Keep the trunk quiet and stable so the stride can stay direct.",
    coachNote:
      "Best when excess trunk motion is stealing rhythm and force transfer step to step.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "keep_hips_tall",
    movementId: "sprint-mechanics",
    faultId: "collapsing_hips_or_pelvis_drop",
    athleteCue: "Keep hips tall.",
    shortCue: "Keep hips tall.",
    detailedCue: "Stay tall through the hips on contact instead of sinking into the step.",
    coachNote:
      "Use when pelvic drop or loss of vertical stiffness is obvious during stance.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "smooth_rhythm_not_reach",
    movementId: "sprint-mechanics",
    faultId: "inconsistent_stride_rhythm",
    athleteCue: "Smooth rhythm, not reach.",
    shortCue: "Smooth rhythm, not reach.",
    detailedCue: "Keep the stride rhythm smooth and repeatable instead of searching for the next step.",
    coachNote:
      "Useful when the athlete alternates between rushing and reaching rather than holding clean sprint timing.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "punch_down_not_reach",
    movementId: "sprint-mechanics",
    faultId: "reaching_for_ground",
    athleteCue: "Punch down, not reach.",
    shortCue: "Punch down, not reach.",
    detailedCue: "Attack the ground down from frontside instead of reaching forward for it.",
    coachNote:
      "Good for athletes casting the foot forward before contact and creating long, inefficient ground contact.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "run_through_the_ground",
    movementId: "sprint-mechanics",
    faultId: "weak_force_direction",
    athleteCue: "Run through the ground.",
    shortCue: "Run through the ground.",
    detailedCue: "Drive force through the ground in the direction the sprint is going.",
    coachNote:
      "Use when posture and strike direction are present, but the athlete is not organizing force cleanly into the run.",
    priority: 1,
    phase: "execution",
  },
];

export const SPRINT_MECHANICS_MOCK_PATTERNS: SprintMechanicsMockFaultPattern[] = [
  {
    id: "clean_rhythm",
    label: "Clean sprint rhythm",
    faultIds: [],
    metricAdjustments: {},
  },
  {
    id: "reach_and_brake",
    label: "Reach and brake pattern",
    faultIds: ["overstriding", "reaching_for_ground", "weak_force_direction"],
    metricAdjustments: {
      postureAndProjection: -18,
      shinAnglesAndStrikePattern: -24,
      strideTimingRhythm: -10,
      contactEfficiencyProxy: -30,
    },
  },
  {
    id: "low_frontside_cycle",
    label: "Low frontside cycle",
    faultIds: ["low_frontside_mechanics", "excessive_backside_cycling"],
    metricAdjustments: {
      frontsideMechanics: -28,
      backsideRecoveryEfficiency: -24,
      strideTimingRhythm: -8,
    },
  },
  {
    id: "unstable_trunk_pattern",
    label: "Unstable trunk pattern",
    faultIds: [
      "arm_crossover_or_poor_arm_rhythm",
      "torso_rotation_or_instability",
      "collapsing_hips_or_pelvis_drop",
    ],
    metricAdjustments: {
      postureAndProjection: -10,
      armActionRhythm: -26,
      pelvisTrunkStability: -30,
      contactEfficiencyProxy: -12,
    },
  },
  {
    id: "poor_shin_force_line",
    label: "Poor shin force line",
    faultIds: ["poor_shin_direction", "weak_force_direction"],
    metricAdjustments: {
      postureAndProjection: -24,
      shinAnglesAndStrikePattern: -30,
      contactEfficiencyProxy: -14,
    },
  },
  {
    id: "broken_stride_rhythm",
    label: "Broken stride rhythm",
    faultIds: ["inconsistent_stride_rhythm", "overstriding"],
    metricAdjustments: {
      shinAnglesAndStrikePattern: -12,
      strideTimingRhythm: -32,
      contactEfficiencyProxy: -14,
    },
  },
];

export const SPRINT_MECHANICS_CONFIG = {
  movementId: "sprint-mechanics" as const,
  goal: SPRINT_MECHANICS_MOVEMENT_GOAL,
  cameraAngles: SPRINT_MECHANICS_CAMERA_ANGLES,
  metricDefinitions: SPRINT_MECHANICS_METRICS,
  scoringModel: SPRINT_MECHANICS_SCORING_MODEL,
  faults: SPRINT_MECHANICS_FAULTS,
  cues: SPRINT_MECHANICS_CUES,
  mockPatterns: SPRINT_MECHANICS_MOCK_PATTERNS,
};
