import type { CueDefinition } from "@/types/cues";
import type { FaultDefinition } from "@/types/faults";
import type { MetricDefinition, ScoringModel } from "@/types/scoring";

export type LandingMechanicsCameraAngleId = "front_45" | "side" | "front";

export interface LandingMechanicsCameraAngleConfig {
  id: LandingMechanicsCameraAngleId;
  label: string;
  support: "preferred" | "fallback" | "low-confidence";
  scoringSupport: "full" | "limited";
  coachNote: string;
}

export interface LandingMechanicsCueDefinition extends CueDefinition {
  shortCue: string;
  detailedCue: string;
}

interface LandingMechanicsMockFaultPattern {
  id: string;
  label: string;
  faultIds: string[];
  metricAdjustments: Record<string, number>;
}

export const LANDING_MECHANICS_MOVEMENT_GOAL =
  "Measure how well an athlete absorbs force and maintains stable positions on landing.";

export const LANDING_MECHANICS_CAMERA_ANGLES: LandingMechanicsCameraAngleConfig[] =
  [
    {
      id: "front_45",
      label: "Front 45",
      support: "preferred",
      scoringSupport: "full",
      coachNote:
        "Best overall angle for foot contact, knee tracking, hip control, pelvic stability, and stick quality on landing.",
    },
    {
      id: "side",
      label: "Side",
      support: "fallback",
      scoringSupport: "full",
      coachNote:
        "Acceptable for contact shape, trunk control, and force absorption depth, but frontal-plane symmetry needs closer review.",
    },
    {
      id: "front",
      label: "Front",
      support: "low-confidence",
      scoringSupport: "limited",
      coachNote:
        "Allowed only when lower-body tracking is clear. Best for knee tracking, symmetry, and pelvic shift, not depth-heavy absorption detail.",
    },
  ];

export const LANDING_MECHANICS_METRICS: MetricDefinition[] = [
  {
    id: "footContactPosition",
    label: "Foot Contact Position",
    description:
      "How well the athlete finds the ground with a stacked, stable foot position on landing.",
    weight: 0.1,
    dimension: "quality",
    goodCriteria:
      "Foot meets the floor under control with pressure centered through the whole foot.",
    faultCriteria:
      "Contact lands too far forward, too far back, or outside a stable base of support.",
  },
  {
    id: "kneeTracking",
    label: "Knee Tracking",
    description:
      "Whether the knees stay organized over the feet as the athlete receives force.",
    weight: 0.2,
    dimension: "quality",
    goodCriteria:
      "Knees track cleanly over the feet without obvious valgus collapse or drift.",
    faultCriteria:
      "Knees cave inward, drift off line, or lose position during absorption.",
  },
  {
    id: "hipControl",
    label: "Hip Control",
    description:
      "How well the hips load and help absorb force instead of letting the landing dump into the knees.",
    weight: 0.15,
    dimension: "quality",
    goodCriteria:
      "Hips sit back and share the load so the landing looks athletic and organized.",
    faultCriteria:
      "Hips stay passive, twist, or fail to help absorb the landing cleanly.",
  },
  {
    id: "trunkControl",
    label: "Trunk Control",
    description:
      "Whether the chest and torso stay stacked and quiet while the athlete lands.",
    weight: 0.15,
    dimension: "quality",
    goodCriteria:
      "Chest stays quiet and stacked with no obvious forward collapse or wobble.",
    faultCriteria:
      "Trunk folds forward, over-rotates, or loses stiffness on contact.",
  },
  {
    id: "pelvicStability",
    label: "Pelvic Stability",
    description:
      "How well the pelvis stays level and centered instead of dropping or shifting under load.",
    weight: 0.1,
    dimension: "quality",
    goodCriteria:
      "Pelvis stays level and centered with minimal drop or side shift on landing.",
    faultCriteria:
      "Pelvis drops, shifts, or rotates enough to leak control into the landing.",
  },
  {
    id: "symmetry",
    label: "Symmetry",
    description:
      "How evenly the athlete shares load and position between the right and left sides.",
    weight: 0.1,
    dimension: "quality",
    goodCriteria:
      "Both sides accept the landing evenly without a clear side bias or collapse.",
    faultCriteria:
      "One side takes more load, loses position first, or recovers differently than the other.",
  },
  {
    id: "softnessForceAbsorptionProxy",
    label: "Softness / Force Absorption Proxy",
    description:
      "Proxy for how quietly and efficiently the athlete absorbs landing force.",
    weight: 0.1,
    dimension: "output",
    goodCriteria:
      "Landing looks quiet, soft, and well absorbed instead of noisy or abrupt.",
    faultCriteria:
      "Landing looks loud, stiff, or too abrupt to show clean force absorption.",
  },
  {
    id: "recoveryBalance",
    label: "Recovery Balance",
    description:
      "Stability and control after initial contact while the athlete owns the finish.",
    weight: 0.1,
    dimension: "quality",
    goodCriteria:
      "Athlete holds the landing and regains posture without extra steps or panic.",
    faultCriteria:
      "Athlete wobbles, rushes the recovery, or cannot own the finish position.",
  },
];

export const LANDING_MECHANICS_SCORING_MODEL: ScoringModel = {
  id: "lm-v2",
  movementId: "landing-mechanics",
  version: "2.0.0",
  qualityWeight: 0.95,
  outputWeight: 0.05,
  consistencyWeight: 0.15,
  consistencyRepThreshold: 3,
  trialPassThreshold: 72,
};

export const LANDING_MECHANICS_FAULTS: FaultDefinition[] = [
  {
    id: "knees_caving_on_landing",
    movementId: "landing-mechanics",
    name: "Knees Caving On Landing",
    description:
      "The knees fall inward instead of staying organized over the feet when force hits the ground.",
    athleteExplanation:
      "Your knees are falling in on landing. Keep them stacked over your feet.",
    coachExplanation:
      "Frontal-plane knee collapse appears during force acceptance and is reducing joint alignment, symmetry, and landing stability.",
    severity: "critical",
    metricId: "kneeTracking",
    linkedMetrics: ["symmetry", "pelvicStability"],
    typicalScoreRange: [0, 58],
  },
  {
    id: "stiff_loud_landing",
    movementId: "landing-mechanics",
    name: "Stiff Loud Landing",
    description:
      "The athlete hits the ground too hard and too loud instead of absorbing the landing smoothly.",
    athleteExplanation:
      "The landing is too stiff and loud. Soften it and let your body absorb the force.",
    coachExplanation:
      "Impact acceptance is abrupt with limited yielding through the lower body, usually showing up as a noisy, rigid landing signature.",
    severity: "major",
    metricId: "softnessForceAbsorptionProxy",
    linkedMetrics: ["footContactPosition", "hipControl", "trunkControl"],
    typicalScoreRange: [10, 62],
  },
  {
    id: "trunk_collapse_forward",
    movementId: "landing-mechanics",
    name: "Trunk Collapse Forward",
    description:
      "The trunk folds or dumps forward instead of staying quiet and stacked through the landing.",
    athleteExplanation:
      "Your chest is dropping too much on landing. Stay taller and quieter through the trunk.",
    coachExplanation:
      "The torso loses stiffness at contact and dumps forward, limiting organized force transfer and postural control.",
    severity: "major",
    metricId: "trunkControl",
    linkedMetrics: ["hipControl", "recoveryBalance"],
    typicalScoreRange: [15, 60],
  },
  {
    id: "pelvic_drop_or_shift",
    movementId: "landing-mechanics",
    name: "Pelvic Drop Or Shift",
    description:
      "The pelvis drops or shifts off center instead of staying level under the body.",
    athleteExplanation:
      "Your hips are shifting on landing. Stay centered and level as you hit the ground.",
    coachExplanation:
      "Frontal-plane pelvic drop or lateral shift suggests poor proximal control during landing acceptance and stick stabilization.",
    severity: "critical",
    metricId: "pelvicStability",
    linkedMetrics: ["symmetry", "recoveryBalance"],
    typicalScoreRange: [0, 58],
  },
  {
    id: "asymmetrical_loading",
    movementId: "landing-mechanics",
    name: "Asymmetrical Loading",
    description:
      "One side is taking more of the landing load or arriving in a weaker position than the other.",
    athleteExplanation:
      "You are loading one side more than the other. Try to land and hold evenly.",
    coachExplanation:
      "Load acceptance shows a right-left bias, often paired with uneven knee or pelvic behavior through initial contact and recovery.",
    severity: "major",
    metricId: "symmetry",
    linkedMetrics: ["pelvicStability", "recoveryBalance"],
    typicalScoreRange: [15, 62],
  },
  {
    id: "poor_foot_contact_position",
    movementId: "landing-mechanics",
    name: "Poor Foot Contact Position",
    description:
      "The foot is not finding the floor in a centered, stable position that supports clean absorption.",
    athleteExplanation:
      "Your foot is not landing in a strong position. Find the floor under you and stay stacked.",
    coachExplanation:
      "Initial contact is poorly organized relative to base of support, usually with a reach, heel-heavy strike, or unstable foot placement.",
    severity: "major",
    metricId: "footContactPosition",
    linkedMetrics: ["softnessForceAbsorptionProxy", "recoveryBalance"],
    typicalScoreRange: [15, 64],
  },
  {
    id: "loss_of_balance_on_recovery",
    movementId: "landing-mechanics",
    name: "Loss Of Balance On Recovery",
    description:
      "The athlete cannot hold the landing cleanly and loses control after the first contact.",
    athleteExplanation:
      "You are losing the landing after contact. Own the finish before you move again.",
    coachExplanation:
      "Post-contact stabilization is insufficient, with visible wobble, step-out, or inability to maintain the stick position.",
    severity: "major",
    metricId: "recoveryBalance",
    linkedMetrics: ["trunkControl", "symmetry"],
    typicalScoreRange: [10, 60],
  },
  {
    id: "poor_force_absorption",
    movementId: "landing-mechanics",
    name: "Poor Force Absorption",
    description:
      "The athlete is not yielding well enough through the landing to absorb force smoothly.",
    athleteExplanation:
      "You are hitting the ground instead of absorbing it. Sink into the landing, then own it.",
    coachExplanation:
      "Shock attenuation is limited through the lower extremity and trunk, producing a harsh landing with poor deceleration mechanics.",
    severity: "critical",
    metricId: "softnessForceAbsorptionProxy",
    linkedMetrics: ["hipControl", "trunkControl", "recoveryBalance"],
    typicalScoreRange: [0, 56],
  },
  {
    id: "unstable_hip_control",
    movementId: "landing-mechanics",
    name: "Unstable Hip Control",
    description:
      "The hips are not controlling the landing well enough to keep the lower body organized.",
    athleteExplanation:
      "Your hips are not helping enough on the landing. Sit back and absorb through them.",
    coachExplanation:
      "Hip strategy is underdeveloped or unstable, limiting deceleration quality and raising the chance of knee-dominant absorption.",
    severity: "major",
    metricId: "hipControl",
    linkedMetrics: ["pelvicStability", "trunkControl"],
    typicalScoreRange: [15, 62],
  },
  {
    id: "rushed_or_uncontrolled_recovery",
    movementId: "landing-mechanics",
    name: "Rushed Or Uncontrolled Recovery",
    description:
      "The athlete hurries out of the landing or never truly controls the finish position.",
    athleteExplanation:
      "You are rushing the finish. Absorb first, then control the recovery.",
    coachExplanation:
      "The athlete exits the landing before establishing post-contact control, often masking weak balance or poor force acceptance.",
    severity: "major",
    metricId: "recoveryBalance",
    linkedMetrics: ["softnessForceAbsorptionProxy", "symmetry"],
    typicalScoreRange: [15, 64],
  },
];

export const LANDING_MECHANICS_CUES: LandingMechanicsCueDefinition[] = [
  {
    id: "knees_over_toes",
    movementId: "landing-mechanics",
    faultId: "knees_caving_on_landing",
    athleteCue: "Knees over toes.",
    shortCue: "Knees over toes.",
    detailedCue: "Keep the knees stacked over the feet as you land and absorb.",
    coachNote:
      "Use when valgus collapse shows up early in landing and the athlete needs a simple frontal-plane alignment cue.",
    priority: 1,
    phase: "landing",
  },
  {
    id: "land_soft",
    movementId: "landing-mechanics",
    faultId: "stiff_loud_landing",
    athleteCue: "Land soft.",
    shortCue: "Land soft.",
    detailedCue: "Hit the ground quietly instead of crashing into it.",
    coachNote:
      "Primary external cue for harsh, noisy landings when the athlete needs to feel softer ground contact.",
    priority: 1,
    phase: "landing",
  },
  {
    id: "chest_quiet",
    movementId: "landing-mechanics",
    faultId: "trunk_collapse_forward",
    athleteCue: "Chest quiet.",
    shortCue: "Chest quiet.",
    detailedCue: "Keep the chest stacked and calm while the legs absorb the landing.",
    coachNote:
      "Best when trunk dump forward is the clearest leak and the athlete responds well to posture language.",
    priority: 1,
    phase: "landing",
  },
  {
    id: "hips_level_and_centered",
    movementId: "landing-mechanics",
    faultId: "pelvic_drop_or_shift",
    athleteCue: "Hips level.",
    shortCue: "Hips level.",
    detailedCue: "Stay centered so the hips do not drop or slide off to one side.",
    coachNote:
      "Useful when pelvic drop or lateral shift is the main sign of poor frontal-plane control.",
    priority: 1,
    phase: "landing",
  },
  {
    id: "load_evenly",
    movementId: "landing-mechanics",
    faultId: "asymmetrical_loading",
    athleteCue: "Load evenly.",
    shortCue: "Load evenly.",
    detailedCue: "Share the landing between both sides instead of dumping into one leg.",
    coachNote:
      "Use when the athlete clearly favors one side on contact or in the stick position.",
    priority: 1,
    phase: "landing",
  },
  {
    id: "find_the_floor_under_you",
    movementId: "landing-mechanics",
    faultId: "poor_foot_contact_position",
    athleteCue: "Find the floor under you.",
    shortCue: "Find the floor.",
    detailedCue: "Land with the foot centered under you instead of reaching for the ground.",
    coachNote:
      "Good for unstable or poorly placed foot strikes that start the whole landing from a weak base.",
    priority: 1,
    phase: "landing",
  },
  {
    id: "own_the_stick",
    movementId: "landing-mechanics",
    faultId: "loss_of_balance_on_recovery",
    athleteCue: "Own the stick.",
    shortCue: "Own the stick.",
    detailedCue: "Hold the landing before you move again.",
    coachNote:
      "Simple confidence-building cue when the athlete can find the landing but cannot keep it.",
    priority: 1,
    phase: "landing",
  },
  {
    id: "absorb_then_hold",
    movementId: "landing-mechanics",
    faultId: "poor_force_absorption",
    athleteCue: "Absorb then hold.",
    shortCue: "Absorb then hold.",
    detailedCue: "Soak up the landing first, then show control at the finish.",
    coachNote:
      "Best single cue when the athlete is not decelerating well enough before trying to stabilize.",
    priority: 1,
    phase: "landing",
  },
  {
    id: "hips_back_absorb",
    movementId: "landing-mechanics",
    faultId: "unstable_hip_control",
    athleteCue: "Hips back, absorb.",
    shortCue: "Hips back.",
    detailedCue: "Let the hips sit back and help share the landing load.",
    coachNote:
      "Use when the athlete stays too knee-dominant or never loads the hips well enough to organize the landing.",
    priority: 1,
    phase: "landing",
  },
  {
    id: "control_the_recovery",
    movementId: "landing-mechanics",
    faultId: "rushed_or_uncontrolled_recovery",
    athleteCue: "Control the recovery.",
    shortCue: "Control the recovery.",
    detailedCue: "Do not rush out of the landing. Finish the position first.",
    coachNote:
      "Helpful when the athlete escapes the landing early and hides unstable control by moving too soon.",
    priority: 1,
    phase: "transition",
  },
];

export const LANDING_MECHANICS_MOCK_PATTERNS: LandingMechanicsMockFaultPattern[] =
  [
    {
      id: "clean_stick",
      label: "Clean controlled landing",
      faultIds: [],
      metricAdjustments: {},
    },
    {
      id: "valgus_shift",
      label: "Knees in with pelvic shift",
      faultIds: [
        "knees_caving_on_landing",
        "pelvic_drop_or_shift",
        "asymmetrical_loading",
      ],
      metricAdjustments: {
        kneeTracking: -32,
        pelvicStability: -26,
        symmetry: -22,
        recoveryBalance: -8,
      },
    },
    {
      id: "stiff_forward_dump",
      label: "Stiff landing with trunk dump",
      faultIds: [
        "stiff_loud_landing",
        "trunk_collapse_forward",
        "poor_force_absorption",
      ],
      metricAdjustments: {
        trunkControl: -24,
        hipControl: -12,
        softnessForceAbsorptionProxy: -30,
        recoveryBalance: -8,
      },
    },
    {
      id: "unstable_hips",
      label: "Unstable hips on contact",
      faultIds: [
        "unstable_hip_control",
        "pelvic_drop_or_shift",
        "poor_force_absorption",
      ],
      metricAdjustments: {
        hipControl: -30,
        pelvicStability: -20,
        softnessForceAbsorptionProxy: -18,
        trunkControl: -10,
      },
    },
    {
      id: "poor_contact_to_stick",
      label: "Poor foot contact into balance loss",
      faultIds: [
        "poor_foot_contact_position",
        "loss_of_balance_on_recovery",
        "rushed_or_uncontrolled_recovery",
      ],
      metricAdjustments: {
        footContactPosition: -28,
        recoveryBalance: -30,
        softnessForceAbsorptionProxy: -10,
        symmetry: -8,
      },
    },
    {
      id: "asymmetrical_rushed_finish",
      label: "Asymmetrical landing with rushed finish",
      faultIds: [
        "asymmetrical_loading",
        "loss_of_balance_on_recovery",
        "rushed_or_uncontrolled_recovery",
      ],
      metricAdjustments: {
        symmetry: -30,
        recoveryBalance: -24,
        pelvicStability: -12,
      },
    },
  ];

export const LANDING_MECHANICS_CONFIG = {
  movementId: "landing-mechanics" as const,
  goal: LANDING_MECHANICS_MOVEMENT_GOAL,
  cameraAngles: LANDING_MECHANICS_CAMERA_ANGLES,
  metricDefinitions: LANDING_MECHANICS_METRICS,
  scoringModel: LANDING_MECHANICS_SCORING_MODEL,
  faults: LANDING_MECHANICS_FAULTS,
  cues: LANDING_MECHANICS_CUES,
  mockPatterns: LANDING_MECHANICS_MOCK_PATTERNS,
};
