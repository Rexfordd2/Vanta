import { createClient } from "@supabase/supabase-js";

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

const supabase = createClient(
  requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
  requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  }
);

const DEMO_PASSWORD = process.env.DEMO_SEED_PASSWORD || "VantaDemo123!";
const bandThresholds = {
  elite: { min: 90, max: 100 },
  solid: { min: 75, max: 89 },
  developing: { min: 55, max: 74 },
  needs_work: { min: 35, max: 54 },
  critical: { min: 0, max: 34 },
};

const demoCoach = {
  email: "coach.demo@vanta.app",
  password: DEMO_PASSWORD,
  profile: {
    role: "coach",
    full_name: "Coach Marcus Reed",
    metadata: {
      seed: "demo",
    },
  },
  coachProfile: {
    organization_name: "Lincoln High Football",
    title: "Director of Speed Development",
    bio: "Demo coach account for seeded Vanta environments.",
    settings: {
      demo: true,
    },
  },
};

const demoAthletes = [
  {
    email: "athlete.jayden@vanta.app",
    password: DEMO_PASSWORD,
    profile: {
      role: "athlete",
      full_name: "Jayden Brooks",
      metadata: { seed: "demo" },
    },
    athleteProfile: {
      display_name: "Jayden Brooks",
      first_name: "Jayden",
      last_name: "Brooks",
      graduation_year: 2027,
      primary_sport: "Football",
      dominant_side: "right",
      height_cm: 177.8,
      weight_kg: 74.8,
      settings: { demo: true },
    },
  },
  {
    email: "athlete.malik@vanta.app",
    password: DEMO_PASSWORD,
    profile: {
      role: "athlete",
      full_name: "Malik Foster",
      metadata: { seed: "demo" },
    },
    athleteProfile: {
      display_name: "Malik Foster",
      first_name: "Malik",
      last_name: "Foster",
      graduation_year: 2026,
      primary_sport: "Football",
      dominant_side: "left",
      height_cm: 182.9,
      weight_kg: 82.1,
      settings: { demo: true },
    },
  },
  {
    email: "athlete.isaiah@vanta.app",
    password: DEMO_PASSWORD,
    profile: {
      role: "athlete",
      full_name: "Isaiah Cole",
      metadata: { seed: "demo" },
    },
    athleteProfile: {
      display_name: "Isaiah Cole",
      first_name: "Isaiah",
      last_name: "Cole",
      graduation_year: 2028,
      primary_sport: "Football",
      dominant_side: "right",
      height_cm: 175.3,
      weight_kg: 70.3,
      settings: { demo: true },
    },
  },
  {
    email: "athlete.darius@vanta.app",
    password: DEMO_PASSWORD,
    profile: {
      role: "athlete",
      full_name: "Darius Shaw",
      metadata: { seed: "demo" },
    },
    athleteProfile: {
      display_name: "Darius Shaw",
      first_name: "Darius",
      last_name: "Shaw",
      graduation_year: 2027,
      primary_sport: "Football",
      dominant_side: "right",
      height_cm: 180.3,
      weight_kg: 79.4,
      settings: { demo: true },
    },
  },
];

const movementProfiles = [
  {
    id: "first-step-acceleration",
    name: "First-Step Acceleration",
    categories: ["speed", "power"],
    description:
      "Measure how well an athlete creates efficient horizontal projection and explosive first-step mechanics.",
    athlete_prompt: "Stay low. Push out. Win the first step.",
    phase: 1,
    is_active: true,
    metadata: {
      seed: "demo",
      goal:
        "Measure how well an athlete creates efficient horizontal projection and explosive first-step mechanics.",
      camera_angles: [
        {
          id: "side",
          support: "preferred",
          scoring_support: "full",
        },
        {
          id: "rear_45",
          support: "fallback",
          scoring_support: "full",
        },
        {
          id: "front",
          support: "low-confidence",
          scoring_support: "limited",
        },
      ],
    },
  },
  {
    id: "sprint-mechanics",
    name: "Sprint Mechanics",
    categories: ["speed"],
    description:
      "Measures running form during full-speed sprinting — arm drive, leg recovery, forward lean, ground contact.",
    athlete_prompt: "Full speed. Arms drive. Eyes forward.",
    phase: 1,
    is_active: true,
    metadata: { seed: "demo" },
  },
  {
    id: "basic-jump-takeoff",
    name: "Basic Jump Takeoff",
    categories: ["power"],
    description:
      "Measures the takeoff mechanics of a vertical or broad jump — hip hinge, knee bend, arm swing, ground push.",
    athlete_prompt: "Load your hips, swing your arms, explode up.",
    phase: 1,
    is_active: true,
    metadata: { seed: "demo" },
  },
  {
    id: "landing-mechanics",
    name: "Landing Mechanics",
    categories: ["power", "stability"],
    description:
      "Measure how well an athlete absorbs force and maintains stable positions on landing.",
    athlete_prompt: "Stick the landing. Absorb through your hips.",
    phase: 1,
    is_active: true,
    metadata: { seed: "demo" },
  },
];

const scoringModels = [
  {
    movement_id: "first-step-acceleration",
    version: "2.0.0",
    name: "Phase 1 First-Step Acceleration v2",
    trial_pass_threshold: 74,
    metric_definitions: {
      components: [
        {
          id: "projectionAngle",
          label: "Projection Angle",
          description:
            "How well the torso and push line project the athlete forward on launch",
          weight: 0.2,
          dimension: "output",
        },
        {
          id: "frontShinAngle",
          label: "Front Shin Angle",
          description:
            "Whether the front shin matches the intended direction of force on step one",
          weight: 0.15,
          dimension: "quality",
        },
        {
          id: "rearLegTripleExtension",
          label: "Rear Leg Triple Extension",
          description:
            "Completeness of hip, knee, and ankle extension through the back leg",
          weight: 0.15,
          dimension: "quality",
        },
        {
          id: "firstStepPlacement",
          label: "First Step Placement",
          description: "How cleanly the first step lands relative to the projection path",
          weight: 0.1,
          dimension: "quality",
        },
        {
          id: "armActionTiming",
          label: "Arm Action Timing",
          description: "Explosive arm strike and timing relative to the opening push",
          weight: 0.1,
          dimension: "quality",
        },
        {
          id: "headTorsoPelvisAlignment",
          label: "Head-Torso-Pelvis Alignment",
          description:
            "Whether the trunk stays connected in one aggressive acceleration line",
          weight: 0.1,
          dimension: "quality",
        },
        {
          id: "wastedMotionPenalty",
          label: "Wasted Motion",
          description: "How much unnecessary pre-launch movement steals from the first step",
          weight: 0.1,
          dimension: "quality",
        },
        {
          id: "launchEfficiency",
          label: "Launch Efficiency",
          description:
            "How much forward displacement the athlete creates from the first push",
          weight: 0.1,
          dimension: "output",
        },
      ],
    },
    band_thresholds: bandThresholds,
    metadata: {
      seed: "demo",
      quality_weight: 0.7,
      output_weight: 0.3,
      consistency_weight: 0.15,
      consistency_rep_threshold: 3,
    },
  },
  {
    movement_id: "sprint-mechanics",
    version: "1.0.0",
    name: "Phase 1 Sprint Mechanics",
    trial_pass_threshold: 70,
    metric_definitions: {
      components: [
        {
          id: "forward-lean",
          label: "Forward Lean",
          description: "Body lean angle during full-speed sprinting",
          weight: 0.2,
        },
        {
          id: "leg-recovery",
          label: "Leg Recovery",
          description: "Knee drive and leg cycle efficiency",
          weight: 0.3,
        },
        {
          id: "arm-mechanics",
          label: "Arm Mechanics",
          description: "Arm drive pattern and shoulder relaxation",
          weight: 0.25,
        },
        {
          id: "ground-contact",
          label: "Ground Contact",
          description: "Foot strike position and contact time",
          weight: 0.25,
        },
      ],
    },
    band_thresholds: bandThresholds,
    metadata: { seed: "demo" },
  },
  {
    movement_id: "basic-jump-takeoff",
    version: "2.0.0",
    name: "Phase 1 Basic Jump Takeoff",
    trial_pass_threshold: 70,
    metric_definitions: {
      components: [
        {
          id: "loadingPosition",
          label: "Loading Position",
          description: "Quality of the countermovement load before takeoff",
          weight: 0.15,
        },
        {
          id: "armSwingTiming",
          label: "Arm Swing Timing",
          description: "Timing and intent of the arm swing into launch",
          weight: 0.1,
        },
        {
          id: "hipKneeAnkleSequencing",
          label: "Hip Knee Ankle Sequencing",
          description: "How well the lower body finishes the push through the floor",
          weight: 0.2,
        },
        {
          id: "forceDirection",
          label: "Force Direction",
          description: "How clearly takeoff force is directed on the intended jump line",
          weight: 0.15,
        },
        {
          id: "trunkPosition",
          label: "Trunk Position",
          description: "Chest and trunk organization through load to launch",
          weight: 0.1,
        },
        {
          id: "symmetryBalance",
          label: "Symmetry Balance",
          description: "How evenly both sides contribute during the load and push",
          weight: 0.1,
        },
        {
          id: "takeoffCoordination",
          label: "Takeoff Coordination",
          description: "Timing quality of the full countermovement-to-launch sequence",
          weight: 0.1,
        },
        {
          id: "landingPreparation",
          label: "Landing Preparation",
          description: "Whether the athlete leaves the floor organized enough to receive the landing",
          weight: 0.1,
        },
      ],
    },
    band_thresholds: bandThresholds,
    metadata: { seed: "demo" },
  },
  {
    movement_id: "landing-mechanics",
    version: "2.0.0",
    name: "Phase 1 Landing Mechanics",
    trial_pass_threshold: 72,
    metric_definitions: {
      components: [
        {
          id: "footContactPosition",
          label: "Foot Contact Position",
          description: "How well the athlete finds the ground with a stacked, stable foot position on landing.",
          weight: 0.1,
        },
        {
          id: "kneeTracking",
          label: "Knee Tracking",
          description: "Whether the knees stay organized over the feet as the athlete receives force.",
          weight: 0.2,
        },
        {
          id: "hipControl",
          label: "Hip Control",
          description: "How well the hips load and help absorb force instead of letting the landing dump into the knees.",
          weight: 0.15,
        },
        {
          id: "trunkControl",
          label: "Trunk Control",
          description: "Whether the chest and torso stay stacked and quiet while the athlete lands.",
          weight: 0.15,
        },
        {
          id: "pelvicStability",
          label: "Pelvic Stability",
          description: "How well the pelvis stays level and centered instead of dropping or shifting under load.",
          weight: 0.1,
        },
        {
          id: "symmetry",
          label: "Symmetry",
          description: "How evenly the athlete shares load and position between the right and left sides.",
          weight: 0.1,
        },
        {
          id: "softnessForceAbsorptionProxy",
          label: "Softness / Force Absorption Proxy",
          description: "Proxy for how quietly and efficiently the athlete absorbs landing force.",
          weight: 0.1,
        },
        {
          id: "recoveryBalance",
          label: "Recovery Balance",
          description: "Stability and control after initial contact while the athlete owns the finish.",
          weight: 0.1,
        },
      ],
    },
    band_thresholds: bandThresholds,
    metadata: { seed: "demo" },
  },
];

const faultDefinitions = [
  {
    id: "standing_tall_early",
    movement_id: "first-step-acceleration",
    name: "Standing Tall Early",
    description: "Athlete rises out of the launch too early and loses the low drive angle.",
    severity: "major",
    component: "projectionAngle",
    typical_score_range: [20, 58],
  },
  {
    id: "vertical_push_bias",
    movement_id: "first-step-acceleration",
    name: "Vertical Push Bias",
    description: "Push direction is too vertical, so force goes up instead of out.",
    severity: "critical",
    component: "projectionAngle",
    typical_score_range: [0, 52],
  },
  {
    id: "front_shin_too_vertical",
    movement_id: "first-step-acceleration",
    name: "Front Shin Too Vertical",
    description: "Front shin does not match the forward projection path on step one.",
    severity: "critical",
    component: "frontShinAngle",
    typical_score_range: [0, 58],
  },
  {
    id: "incomplete_rear_extension",
    movement_id: "first-step-acceleration",
    name: "Incomplete Rear Extension",
    description: "Rear leg cuts off the push before triple extension is finished.",
    severity: "major",
    component: "rearLegTripleExtension",
    typical_score_range: [10, 60],
  },
  {
    id: "overreaching_first_step",
    movement_id: "first-step-acceleration",
    name: "Overreaching First Step",
    description: "First step reaches too far and lands ahead of the push line.",
    severity: "major",
    component: "firstStepPlacement",
    typical_score_range: [20, 60],
  },
  {
    id: "choppy_first_step",
    movement_id: "first-step-acceleration",
    name: "Choppy First Step",
    description: "First step is too short and quick to convert push into ground coverage.",
    severity: "major",
    component: "firstStepPlacement",
    typical_score_range: [20, 64],
  },
  {
    id: "passive_arm_action",
    movement_id: "first-step-acceleration",
    name: "Passive Arm Action",
    description: "Arms are too quiet to help create violence into the first step.",
    severity: "major",
    component: "armActionTiming",
    typical_score_range: [20, 62],
  },
  {
    id: "arm_leg_timing_off",
    movement_id: "first-step-acceleration",
    name: "Arm-Leg Timing Off",
    description: "Arm strike and lower-body push are out of sync at launch.",
    severity: "major",
    component: "armActionTiming",
    typical_score_range: [20, 62],
  },
  {
    id: "broken_posture_line",
    movement_id: "first-step-acceleration",
    name: "Broken Posture Line",
    description: "Head, torso, and pelvis do not stay connected through the drive line.",
    severity: "major",
    component: "headTorsoPelvisAlignment",
    typical_score_range: [15, 58],
  },
  {
    id: "false_step",
    movement_id: "first-step-acceleration",
    name: "False Step",
    description: "Athlete takes a reset step or motion before committing to the launch.",
    severity: "critical",
    component: "wastedMotionPenalty",
    typical_score_range: [0, 50],
  },
  {
    id: "rock_back_before_launch",
    movement_id: "first-step-acceleration",
    name: "Rock Back Before Launch",
    description: "Athlete rocks backward before pushing, adding wasted motion.",
    severity: "major",
    component: "wastedMotionPenalty",
    typical_score_range: [10, 56],
  },
  {
    id: "low_launch_displacement",
    movement_id: "first-step-acceleration",
    name: "Low Launch Displacement",
    description: "First push does not create enough forward distance off the line.",
    severity: "major",
    component: "launchEfficiency",
    typical_score_range: [10, 58],
  },
  {
    id: "collapsed_torso",
    movement_id: "first-step-acceleration",
    name: "Collapsed Torso",
    description: "Torso folds and loses stiffness instead of staying long through the push.",
    severity: "major",
    component: "headTorsoPelvisAlignment",
    typical_score_range: [10, 56],
  },
  {
    id: "overextended_spine",
    movement_id: "first-step-acceleration",
    name: "Overextended Spine",
    description: "Athlete arches out of the line and loses stacked projection.",
    severity: "minor",
    component: "headTorsoPelvisAlignment",
    typical_score_range: [25, 66],
  },
  {
    id: "hesitant_start",
    movement_id: "first-step-acceleration",
    name: "Hesitant Start",
    description: "Athlete delays commitment and leaks intent before the first step.",
    severity: "major",
    component: "launchEfficiency",
    typical_score_range: [15, 60],
  },
  {
    id: "sm:backward-lean",
    movement_id: "sprint-mechanics",
    name: "Backward Lean",
    description: "Athlete is upright or leaning back, creating braking force",
    severity: "major",
    component: "forward-lean",
    typical_score_range: [20, 60],
  },
  {
    id: "sm:low-knee",
    movement_id: "sprint-mechanics",
    name: "Low Knee Drive",
    description: "Thigh barely rises above horizontal, slow cycle",
    severity: "critical",
    component: "leg-recovery",
    typical_score_range: [0, 55],
  },
  {
    id: "sm:arm-crossing",
    movement_id: "sprint-mechanics",
    name: "Arms Crossing Centerline",
    description: "Arms swing across the body producing rotation",
    severity: "major",
    component: "arm-mechanics",
    typical_score_range: [30, 65],
  },
  {
    id: "sm:heel-strike",
    movement_id: "sprint-mechanics",
    name: "Heel Strike Out Front",
    description: "Foot lands in front of the hips on heel, braking each step",
    severity: "critical",
    component: "ground-contact",
    typical_score_range: [0, 50],
  },
  {
    id: "shallow_or_chaotic_load",
    movement_id: "basic-jump-takeoff",
    name: "Shallow Or Chaotic Load",
    description: "The athlete never settles into a clean, tension-filled load before trying to jump.",
    severity: "major",
    component: "loadingPosition",
    typical_score_range: [15, 60],
  },
  {
    id: "passive_or_late_arm_swing",
    movement_id: "basic-jump-takeoff",
    name: "Passive Or Late Arm Swing",
    description: "Arm action is too passive or too late to contribute to the takeoff rhythm.",
    severity: "major",
    component: "armSwingTiming",
    typical_score_range: [20, 62],
  },
  {
    id: "poor_triple_extension",
    movement_id: "basic-jump-takeoff",
    name: "Poor Triple Extension",
    description: "The lower body does not finish a clean hip-knee-ankle push through the floor.",
    severity: "critical",
    component: "hipKneeAnkleSequencing",
    typical_score_range: [0, 58],
  },
  {
    id: "collapsing_chest_or_trunk",
    movement_id: "basic-jump-takeoff",
    name: "Collapsing Chest Or Trunk",
    description: "The trunk loses shape and stiffness during the load or launch.",
    severity: "major",
    component: "trunkPosition",
    typical_score_range: [10, 60],
  },
  {
    id: "asymmetrical_push",
    movement_id: "basic-jump-takeoff",
    name: "Asymmetrical Push",
    description: "One side is doing more of the push and the athlete leaves the floor unevenly.",
    severity: "major",
    component: "symmetryBalance",
    typical_score_range: [15, 62],
  },
  {
    id: "knees_caving_on_load",
    movement_id: "basic-jump-takeoff",
    name: "Knees Caving On Load",
    description: "The knees collapse inward as the athlete loads instead of staying organized over the feet.",
    severity: "critical",
    component: "loadingPosition",
    typical_score_range: [0, 55],
  },
  {
    id: "drifting_directionally_on_takeoff",
    movement_id: "basic-jump-takeoff",
    name: "Drifting Directionally On Takeoff",
    description: "The body leaves the floor with sideways or off-line drift instead of a clean takeoff path.",
    severity: "major",
    component: "forceDirection",
    typical_score_range: [10, 62],
  },
  {
    id: "low_takeoff_intent",
    movement_id: "basic-jump-takeoff",
    name: "Low Takeoff Intent",
    description: "The athlete is organized enough to jump but does not drive through the floor with enough conviction.",
    severity: "major",
    component: "forceDirection",
    typical_score_range: [15, 66],
  },
  {
    id: "disconnected_takeoff_timing",
    movement_id: "basic-jump-takeoff",
    name: "Disconnected Takeoff Timing",
    description: "Load, arm swing, and push do not connect into one coordinated jump action.",
    severity: "critical",
    component: "takeoffCoordination",
    typical_score_range: [0, 58],
  },
  {
    id: "poor_landing_prep",
    movement_id: "basic-jump-takeoff",
    name: "Poor Landing Prep",
    description: "The athlete leaves the floor without enough organization to receive the landing well.",
    severity: "major",
    component: "landingPreparation",
    typical_score_range: [15, 64],
  },
  {
    id: "knees_caving_on_landing",
    movement_id: "landing-mechanics",
    name: "Knees Caving On Landing",
    description: "The knees fall inward instead of staying organized over the feet when force hits the ground.",
    severity: "critical",
    component: "kneeTracking",
    typical_score_range: [0, 58],
  },
  {
    id: "stiff_loud_landing",
    movement_id: "landing-mechanics",
    name: "Stiff Loud Landing",
    description: "The athlete hits the ground too hard and too loud instead of absorbing the landing smoothly.",
    severity: "major",
    component: "softnessForceAbsorptionProxy",
    typical_score_range: [10, 62],
  },
  {
    id: "trunk_collapse_forward",
    movement_id: "landing-mechanics",
    name: "Trunk Collapse Forward",
    description: "The trunk folds or dumps forward instead of staying quiet and stacked through the landing.",
    severity: "major",
    component: "trunkControl",
    typical_score_range: [20, 60],
  },
  {
    id: "pelvic_drop_or_shift",
    movement_id: "landing-mechanics",
    name: "Pelvic Drop Or Shift",
    description: "The pelvis drops or shifts off center instead of staying level under the body.",
    severity: "critical",
    component: "pelvicStability",
    typical_score_range: [0, 58],
  },
  {
    id: "asymmetrical_loading",
    movement_id: "landing-mechanics",
    name: "Asymmetrical Loading",
    description: "One side is taking more of the landing load or arriving in a weaker position than the other.",
    severity: "major",
    component: "symmetry",
    typical_score_range: [15, 62],
  },
  {
    id: "poor_foot_contact_position",
    movement_id: "landing-mechanics",
    name: "Poor Foot Contact Position",
    description: "The foot is not finding the floor in a centered, stable position that supports clean absorption.",
    severity: "major",
    component: "footContactPosition",
    typical_score_range: [15, 64],
  },
  {
    id: "loss_of_balance_on_recovery",
    movement_id: "landing-mechanics",
    name: "Loss Of Balance On Recovery",
    description: "The athlete cannot hold the landing cleanly and loses control after the first contact.",
    severity: "major",
    component: "recoveryBalance",
    typical_score_range: [10, 60],
  },
  {
    id: "poor_force_absorption",
    movement_id: "landing-mechanics",
    name: "Poor Force Absorption",
    description: "The athlete is not yielding well enough through the landing to absorb force smoothly.",
    severity: "critical",
    component: "softnessForceAbsorptionProxy",
    typical_score_range: [0, 56],
  },
  {
    id: "unstable_hip_control",
    movement_id: "landing-mechanics",
    name: "Unstable Hip Control",
    description: "The hips are not controlling the landing well enough to keep the lower body organized.",
    severity: "major",
    component: "hipControl",
    typical_score_range: [15, 62],
  },
  {
    id: "rushed_or_uncontrolled_recovery",
    movement_id: "landing-mechanics",
    name: "Rushed Or Uncontrolled Recovery",
    description: "The athlete hurries out of the landing or never truly controls the finish position.",
    severity: "major",
    component: "recoveryBalance",
    typical_score_range: [15, 64],
  },
].map((item) => ({
  ...item,
  detection_hints: { seed: "demo" },
  metadata: { seed: "demo" },
}));

const cueDefinitions = [
  {
    id: "stay_low_drive_out",
    movement_id: "first-step-acceleration",
    fault_id: "standing_tall_early",
    athlete_cue: "Stay low. Drive out.",
    coach_note:
      "Use when the athlete rises too soon and loses the low acceleration line.",
    priority: 1,
    phase: "execution",
    metadata: {
      short_cue: "Stay low. Drive out.",
      detailed_cue: "Stay low and drive out on the first push.",
      seed: "demo",
    },
  },
  {
    id: "push_out_not_up",
    movement_id: "first-step-acceleration",
    fault_id: "vertical_push_bias",
    athlete_cue: "Push out, not up.",
    coach_note:
      "Redirect force horizontally. The athlete should feel the first push sending them forward.",
    priority: 1,
    phase: "execution",
    metadata: {
      short_cue: "Push out, not up.",
      detailed_cue: "Drive the ground back so the body goes out, not up.",
      seed: "demo",
    },
  },
  {
    id: "match_shin_to_direction",
    movement_id: "first-step-acceleration",
    fault_id: "front_shin_too_vertical",
    athlete_cue: "Match shin to direction.",
    coach_note:
      "Good for vertical front shins that block force into the first step.",
    priority: 1,
    phase: "execution",
    metadata: {
      short_cue: "Match shin to direction.",
      detailed_cue: "Set the front shin on the same line as the drive direction.",
      seed: "demo",
    },
  },
  {
    id: "finish_the_push",
    movement_id: "first-step-acceleration",
    fault_id: "incomplete_rear_extension",
    athlete_cue: "Finish the push.",
    coach_note:
      "Cue full hip-knee-ankle extension before the rear foot leaves the ground.",
    priority: 1,
    phase: "execution",
    metadata: {
      short_cue: "Finish the push.",
      detailed_cue: "Stay on the ground long enough to finish the back-side extension.",
      seed: "demo",
    },
  },
  {
    id: "drive_through_ground",
    movement_id: "first-step-acceleration",
    fault_id: "low_launch_displacement",
    athlete_cue: "Drive through the ground.",
    coach_note: "Useful when launch looks weak even without obvious extra motion.",
    priority: 1,
    phase: "execution",
    metadata: {
      short_cue: "Drive through the ground.",
      detailed_cue: "Push long through the ground to earn more forward distance.",
      seed: "demo",
    },
  },
  {
    id: "step_down_and_back",
    movement_id: "first-step-acceleration",
    fault_id: "overreaching_first_step",
    athlete_cue: "Step down and back.",
    coach_note:
      "Helps athletes place the first step under the drive line instead of overstriding.",
    priority: 1,
    phase: "execution",
    metadata: {
      short_cue: "Step down and back.",
      detailed_cue: "Attack the ground down and back instead of reaching in front.",
      seed: "demo",
    },
  },
  {
    id: "attack_not_reach",
    movement_id: "first-step-acceleration",
    fault_id: "overreaching_first_step",
    athlete_cue: "Attack. Don't reach.",
    coach_note: "Secondary option when the athlete needs a more aggressive rhythm cue.",
    priority: 2,
    phase: "execution",
    metadata: {
      short_cue: "Attack. Don't reach.",
      detailed_cue: "Attack the first step aggressively instead of reaching for space.",
      seed: "demo",
    },
  },
  {
    id: "push_then_step",
    movement_id: "first-step-acceleration",
    fault_id: "choppy_first_step",
    athlete_cue: "Push, then step.",
    coach_note:
      "Useful when the athlete rushes the foot strike before force is finished.",
    priority: 1,
    phase: "execution",
    metadata: {
      short_cue: "Push, then step.",
      detailed_cue: "Let the push create the step instead of tapping quick with the front foot.",
      seed: "demo",
    },
  },
  {
    id: "cover_ground_clean",
    movement_id: "first-step-acceleration",
    fault_id: "choppy_first_step",
    athlete_cue: "Cover ground clean.",
    coach_note: "Secondary cue when the athlete needs distance without getting sloppy.",
    priority: 2,
    phase: "execution",
    metadata: {
      short_cue: "Cover ground clean.",
      detailed_cue: "Own more ground on the first step without adding extra reach.",
      seed: "demo",
    },
  },
  {
    id: "violent_arm_strike",
    movement_id: "first-step-acceleration",
    fault_id: "passive_arm_action",
    athlete_cue: "Violent arm strike.",
    coach_note: "Good for athletes whose arms stay quiet and fail to add intent.",
    priority: 1,
    phase: "execution",
    metadata: {
      short_cue: "Violent arm strike.",
      detailed_cue: "Rip the arms with violence so they help launch the first step.",
      seed: "demo",
    },
  },
  {
    id: "rip_elbow_back",
    movement_id: "first-step-acceleration",
    fault_id: "passive_arm_action",
    athlete_cue: "Rip the elbow back.",
    coach_note:
      "Secondary arm cue that sharpens backside action without overcoaching the hands.",
    priority: 2,
    phase: "execution",
    metadata: {
      short_cue: "Rip the elbow back.",
      detailed_cue: "Drive the back elbow hard to set the launch rhythm.",
      seed: "demo",
    },
  },
  {
    id: "sync_arms_with_push",
    movement_id: "first-step-acceleration",
    fault_id: "arm_leg_timing_off",
    athlete_cue: "Sync arms with push.",
    coach_note:
      "Use when the arms and legs are individually active but poorly timed together.",
    priority: 1,
    phase: "execution",
    metadata: {
      short_cue: "Sync arms with push.",
      detailed_cue: "Make the arm strike hit at the same time as the opening push.",
      seed: "demo",
    },
  },
  {
    id: "keep_one_line",
    movement_id: "first-step-acceleration",
    fault_id: "broken_posture_line",
    athlete_cue: "Keep one line.",
    coach_note: "Best primary posture cue when the whole shape breaks apart on launch.",
    priority: 1,
    phase: "execution",
    metadata: {
      short_cue: "Keep one line.",
      detailed_cue: "Keep head, torso, and hips in one long acceleration line.",
      seed: "demo",
    },
  },
  {
    id: "eyes_down_body_long",
    movement_id: "first-step-acceleration",
    fault_id: "collapsed_torso",
    athlete_cue: "Eyes down. Body long.",
    coach_note:
      "Useful when the torso folds and the athlete loses stiffness through the trunk.",
    priority: 1,
    phase: "execution",
    metadata: {
      short_cue: "Eyes down. Body long.",
      detailed_cue: "Keep the eyes down and the body long through the first push.",
      seed: "demo",
    },
  },
  {
    id: "clean_first_move",
    movement_id: "first-step-acceleration",
    fault_id: "false_step",
    athlete_cue: "Clean first move.",
    coach_note: "Primary cue for false-step behavior or any wasted first movement.",
    priority: 1,
    phase: "setup",
    metadata: {
      short_cue: "Clean first move.",
      detailed_cue: "Make the very first move direct with no reset step.",
      seed: "demo",
    },
  },
  {
    id: "go_on_first_intent",
    movement_id: "first-step-acceleration",
    fault_id: "hesitant_start",
    athlete_cue: "Go on first intent.",
    coach_note:
      "Good for athletes who look careful or delayed even with decent positions.",
    priority: 1,
    phase: "setup",
    metadata: {
      short_cue: "Go on first intent.",
      detailed_cue: "Commit on the first intent instead of hesitating into the launch.",
      seed: "demo",
    },
  },
  {
    id: "move_forward_first",
    movement_id: "first-step-acceleration",
    fault_id: "rock_back_before_launch",
    athlete_cue: "Move forward first.",
    coach_note: "Use when the athlete resets backward before committing to force.",
    priority: 1,
    phase: "setup",
    metadata: {
      short_cue: "Move forward first.",
      detailed_cue: "Let the first move go forward instead of rocking back to start.",
      seed: "demo",
    },
  },
  {
    id: "punch_the_ground",
    movement_id: "first-step-acceleration",
    fault_id: "vertical_push_bias",
    athlete_cue: "Punch the ground.",
    coach_note:
      "Secondary projection cue when the athlete needs more violence into the push.",
    priority: 2,
    phase: "execution",
    metadata: {
      short_cue: "Punch the ground.",
      detailed_cue: "Punch the ground back with force to create forward projection.",
      seed: "demo",
    },
  },
  {
    id: "brace_and_drive",
    movement_id: "first-step-acceleration",
    fault_id: "collapsed_torso",
    athlete_cue: "Brace and drive.",
    coach_note: "Pairs trunk stiffness with forward intent when the torso collapses.",
    priority: 2,
    phase: "execution",
    metadata: {
      short_cue: "Brace and drive.",
      detailed_cue: "Brace the trunk first, then drive out through the first step.",
      seed: "demo",
    },
  },
  {
    id: "stack_and_push",
    movement_id: "first-step-acceleration",
    fault_id: "overextended_spine",
    athlete_cue: "Stack and push.",
    coach_note:
      "Useful for athletes who arch and disconnect the torso from the pelvis.",
    priority: 1,
    phase: "execution",
    metadata: {
      short_cue: "Stack and push.",
      detailed_cue: "Stack the ribs over the hips, then push forward.",
      seed: "demo",
    },
  },
  {
    id: "commit_to_the_first_step",
    movement_id: "first-step-acceleration",
    fault_id: "hesitant_start",
    athlete_cue: "Commit to the first step.",
    coach_note:
      "Secondary intent cue when the athlete needs a simpler commitment reminder.",
    priority: 2,
    phase: "setup",
    metadata: {
      short_cue: "Commit to the first step.",
      detailed_cue: "Trust the first push and fully commit to the first step.",
      seed: "demo",
    },
  },
  {
    id: "sm-cue:fall-forward",
    movement_id: "sprint-mechanics",
    fault_id: "sm:backward-lean",
    athlete_cue: "Lean forward from your ankles.",
    coach_note:
      "The athlete should lean from the ankles, not fold at the waist.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "sm-cue:knee-up",
    movement_id: "sprint-mechanics",
    fault_id: "sm:low-knee",
    athlete_cue: "Knee up to your chest, fast.",
    coach_note:
      "High knee drive is the primary lever here. Pair with A-run or A-skip drills.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "sm-cue:cheek-to-cheek",
    movement_id: "sprint-mechanics",
    fault_id: "sm:arm-crossing",
    athlete_cue: "Hands from cheek to cheek, never cross.",
    coach_note:
      "Use cheek-to-cheek to clean up the arm path and remove rotation.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "sm-cue:land-under",
    movement_id: "sprint-mechanics",
    fault_id: "sm:heel-strike",
    athlete_cue: "Land under your hips, not out front.",
    coach_note:
      "Reinforce ball-of-foot contact under the center of mass.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "load_with_tension",
    movement_id: "basic-jump-takeoff",
    fault_id: "shallow_or_chaotic_load",
    athlete_cue: "Load with tension.",
    coach_note:
      "Own the countermovement before reversing so the jump starts from a strong loaded position.",
    priority: 1,
    phase: "setup",
  },
  {
    id: "sweep_then_punch",
    movement_id: "basic-jump-takeoff",
    fault_id: "passive_or_late_arm_swing",
    athlete_cue: "Sweep then punch.",
    coach_note:
      "Time the arm swing with the load so the arms arrive with the jump instead of trailing it.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "extend_hips_knees_ankles",
    movement_id: "basic-jump-takeoff",
    fault_id: "poor_triple_extension",
    athlete_cue: "Extend hips, knees, ankles.",
    coach_note:
      "Finish the whole lower-body push through the floor instead of leaking force before takeoff.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "stay_tall_through_takeoff",
    movement_id: "basic-jump-takeoff",
    fault_id: "collapsing_chest_or_trunk",
    athlete_cue: "Stay tall through takeoff.",
    coach_note:
      "Keep the chest organized so the trunk can transfer force instead of collapsing during launch.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "push_even_off_both_sides",
    movement_id: "basic-jump-takeoff",
    fault_id: "asymmetrical_push",
    athlete_cue: "Push even off both sides.",
    coach_note:
      "Reinforce equal contribution off both legs when the athlete leaves the floor with a side bias.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "own_the_load",
    movement_id: "basic-jump-takeoff",
    fault_id: "knees_caving_on_load",
    athlete_cue: "Own the load.",
    coach_note:
      "Build tension through the load and keep the knees organized over the feet before the reversal.",
    priority: 1,
    phase: "setup",
  },
  {
    id: "leave_the_floor_straight",
    movement_id: "basic-jump-takeoff",
    fault_id: "drifting_directionally_on_takeoff",
    athlete_cue: "Leave the floor straight.",
    coach_note:
      "Keep takeoff centered on the intended jump line instead of drifting sideways or rotating away from it.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "drive_through_the_floor",
    movement_id: "basic-jump-takeoff",
    fault_id: "low_takeoff_intent",
    athlete_cue: "Drive through the floor.",
    coach_note:
      "Use when the athlete has the pattern but needs more conviction and pop into the jump.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "jump_clean_not_sloppy",
    movement_id: "basic-jump-takeoff",
    fault_id: "disconnected_takeoff_timing",
    athlete_cue: "Jump clean, not sloppy.",
    coach_note:
      "Connect the load, arms, and push into one clean jump action instead of separate pieces.",
    priority: 1,
    phase: "execution",
  },
  {
    id: "prepare_to_land",
    movement_id: "basic-jump-takeoff",
    fault_id: "poor_landing_prep",
    athlete_cue: "Prepare to land.",
    coach_note:
      "Finish takeoff in control so the athlete is already organized for the landing shape.",
    priority: 1,
    phase: "landing",
  },
  {
    id: "knees_over_toes",
    movement_id: "landing-mechanics",
    fault_id: "knees_caving_on_landing",
    athlete_cue: "Knees over toes.",
    coach_note:
      "Use when valgus collapse shows up early in landing and the athlete needs a simple frontal-plane alignment cue.",
    priority: 1,
    phase: "landing",
    metadata: {
      short_cue: "Knees over toes.",
      detailed_cue: "Keep the knees stacked over the feet as you land and absorb.",
      seed: "demo",
    },
  },
  {
    id: "land_soft",
    movement_id: "landing-mechanics",
    fault_id: "stiff_loud_landing",
    athlete_cue: "Land soft.",
    coach_note:
      "Primary external cue for harsh, noisy landings when the athlete needs to feel softer ground contact.",
    priority: 1,
    phase: "landing",
    metadata: {
      short_cue: "Land soft.",
      detailed_cue: "Hit the ground quietly instead of crashing into it.",
      seed: "demo",
    },
  },
  {
    id: "chest_quiet",
    movement_id: "landing-mechanics",
    fault_id: "trunk_collapse_forward",
    athlete_cue: "Chest quiet.",
    coach_note:
      "Best when trunk dump forward is the clearest leak and the athlete responds well to posture language.",
    priority: 1,
    phase: "landing",
    metadata: {
      short_cue: "Chest quiet.",
      detailed_cue: "Keep the chest stacked and calm while the legs absorb the landing.",
      seed: "demo",
    },
  },
  {
    id: "hips_level_and_centered",
    movement_id: "landing-mechanics",
    fault_id: "pelvic_drop_or_shift",
    athlete_cue: "Hips level.",
    coach_note:
      "Useful when pelvic drop or lateral shift is the main sign of poor frontal-plane control.",
    priority: 1,
    phase: "landing",
    metadata: {
      short_cue: "Hips level.",
      detailed_cue: "Stay centered so the hips do not drop or slide off to one side.",
      seed: "demo",
    },
  },
  {
    id: "load_evenly",
    movement_id: "landing-mechanics",
    fault_id: "asymmetrical_loading",
    athlete_cue: "Load evenly.",
    coach_note:
      "Use when the athlete clearly favors one side on contact or in the stick position.",
    priority: 1,
    phase: "landing",
    metadata: {
      short_cue: "Load evenly.",
      detailed_cue: "Share the landing between both sides instead of dumping into one leg.",
      seed: "demo",
    },
  },
  {
    id: "find_the_floor_under_you",
    movement_id: "landing-mechanics",
    fault_id: "poor_foot_contact_position",
    athlete_cue: "Find the floor under you.",
    coach_note:
      "Good for unstable or poorly placed foot strikes that start the whole landing from a weak base.",
    priority: 1,
    phase: "landing",
    metadata: {
      short_cue: "Find the floor.",
      detailed_cue: "Land with the foot centered under you instead of reaching for the ground.",
      seed: "demo",
    },
  },
  {
    id: "own_the_stick",
    movement_id: "landing-mechanics",
    fault_id: "loss_of_balance_on_recovery",
    athlete_cue: "Own the stick.",
    coach_note:
      "Simple confidence-building cue when the athlete can find the landing but cannot keep it.",
    priority: 1,
    phase: "landing",
    metadata: {
      short_cue: "Own the stick.",
      detailed_cue: "Hold the landing before you move again.",
      seed: "demo",
    },
  },
  {
    id: "absorb_then_hold",
    movement_id: "landing-mechanics",
    fault_id: "poor_force_absorption",
    athlete_cue: "Absorb then hold.",
    coach_note:
      "Best single cue when the athlete is not decelerating well enough before trying to stabilize.",
    priority: 1,
    phase: "landing",
    metadata: {
      short_cue: "Absorb then hold.",
      detailed_cue: "Soak up the landing first, then show control at the finish.",
      seed: "demo",
    },
  },
  {
    id: "hips_back_absorb",
    movement_id: "landing-mechanics",
    fault_id: "unstable_hip_control",
    athlete_cue: "Hips back, absorb.",
    coach_note:
      "Use when the athlete stays too knee-dominant or never loads the hips well enough to organize the landing.",
    priority: 1,
    phase: "landing",
    metadata: {
      short_cue: "Hips back.",
      detailed_cue: "Let the hips sit back and help share the landing load.",
      seed: "demo",
    },
  },
  {
    id: "control_the_recovery",
    movement_id: "landing-mechanics",
    fault_id: "rushed_or_uncontrolled_recovery",
    athlete_cue: "Control the recovery.",
    coach_note:
      "Helpful when the athlete escapes the landing early and hides unstable control by moving too soon.",
    priority: 1,
    phase: "transition",
    metadata: {
      short_cue: "Control the recovery.",
      detailed_cue: "Do not rush out of the landing. Finish the position first.",
      seed: "demo",
    },
  },
].map((item) => ({
  ...item,
  metadata: item.metadata ?? { seed: "demo" },
}));

async function listAllUsers() {
  const users = [];
  let page = 1;

  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: 200,
    });

    if (error) {
      throw error;
    }

    users.push(...data.users);

    if (data.users.length < 200) {
      break;
    }

    page += 1;
  }

  return users;
}

async function ensureAuthUser(email, password, metadata) {
  const users = await listAllUsers();
  const existing = users.find(
    (candidate) => candidate.email?.toLowerCase() === email.toLowerCase()
  );
  const role = metadata.role;
  if (role !== "athlete" && role !== "coach") {
    throw new Error("Demo seed only stamps a reviewed athlete or coach role");
  }
  const userMetadata = { ...metadata, demo: true };
  delete userMetadata.role;

  if (existing) {
    await supabase.auth.admin.updateUserById(existing.id, {
      email,
      password,
      email_confirm: true,
      app_metadata: { ...(existing.app_metadata ?? {}), role },
      user_metadata: userMetadata,
    });

    return existing;
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role },
    user_metadata: userMetadata,
  });

  if (error) {
    throw error;
  }

  return data.user;
}

async function seedProfiles() {
  const coachUser = await ensureAuthUser(demoCoach.email, demoCoach.password, {
    full_name: demoCoach.profile.full_name,
    role: demoCoach.profile.role,
    demo: true,
  });

  const athleteUsers = [];
  for (const athlete of demoAthletes) {
    athleteUsers.push(
      await ensureAuthUser(athlete.email, athlete.password, {
        full_name: athlete.profile.full_name,
        role: athlete.profile.role,
        demo: true,
      })
    );
  }

  const coachProfileRow = {
    id: coachUser.id,
    email: demoCoach.email,
    ...demoCoach.profile,
  };
  const athleteProfileRows = athleteUsers.map((user, index) => ({
    id: user.id,
    email: demoAthletes[index].email,
    ...demoAthletes[index].profile,
  }));

  const { error: profilesError } = await supabase
    .from("profiles")
    .upsert([coachProfileRow, ...athleteProfileRows]);

  if (profilesError) {
    throw profilesError;
  }

  const { error: coachProfileError } = await supabase
    .from("coach_profiles")
    .upsert({
      id: coachUser.id,
      ...demoCoach.coachProfile,
    });

  if (coachProfileError) {
    throw coachProfileError;
  }

  const { error: athleteProfileError } = await supabase
    .from("athlete_profiles")
    .upsert(
      athleteUsers.map((user, index) => ({
        id: user.id,
        ...demoAthletes[index].athleteProfile,
      }))
    );

  if (athleteProfileError) {
    throw athleteProfileError;
  }

  return {
    coachUser,
    athleteUsers,
  };
}

async function seedCatalog() {
  const { error: movementError } = await supabase
    .from("movement_profiles")
    .upsert(movementProfiles);

  if (movementError) {
    throw movementError;
  }

  const { data: seededScoringModels, error: scoringModelError } = await supabase
    .from("scoring_models")
    .upsert(scoringModels, { onConflict: "movement_id,version" })
    .select("*");

  if (scoringModelError) {
    throw scoringModelError;
  }

  const scoringModelIdByMovement = new Map(
    seededScoringModels.map((item) => [item.movement_id, item.id])
  );
  const { error: faultError } = await supabase.from("fault_definitions").upsert(
    faultDefinitions.map((fault) => ({
      ...fault,
      scoring_model_id: scoringModelIdByMovement.get(fault.movement_id) || null,
    }))
  );

  if (faultError) {
    throw faultError;
  }

  const { error: cueError } = await supabase
    .from("cue_definitions")
    .upsert(cueDefinitions);

  if (cueError) {
    throw cueError;
  }
}

async function seedTeam(coachId, athleteIds) {
  const { data: seededTeam, error: teamError } = await supabase
    .from("teams")
    .upsert(
      {
        name: "Vanta Demo Speed Squad",
        slug: "vanta-demo-speed-squad",
        sport: "Football",
        season: "Spring 2026",
        age_group: "Varsity",
        owner_coach_id: coachId,
        settings: { demo: true },
      },
      { onConflict: "slug" }
    )
    .select("*")
    .single();

  if (teamError) {
    throw teamError;
  }

  const { error: teamCoachError } = await supabase.from("team_coaches").upsert(
    {
      team_id: seededTeam.id,
      coach_id: coachId,
      role: "head",
      is_active: true,
      metadata: { demo: true },
    },
    { onConflict: "team_id,coach_id" }
  );

  if (teamCoachError) {
    throw teamCoachError;
  }

  const { error: teamAthleteError } = await supabase
    .from("team_athletes")
    .upsert(
      athleteIds.map((athleteId, index) => ({
        team_id: seededTeam.id,
        athlete_id: athleteId,
        jersey_number: String(index + 1),
        is_active: true,
        metadata: { demo: true },
      })),
      { onConflict: "team_id,athlete_id" }
    );

  if (teamAthleteError) {
    throw teamAthleteError;
  }

  const { error: billingError } = await supabase
    .from("billing_customers")
    .upsert(
      {
        profile_id: coachId,
        provider: "stripe",
        subscription_status: "trialing",
        plan_key: "demo-coach-plan",
        billing_email: demoCoach.email,
        metadata: { seeded: true, placeholder: true },
      },
      { onConflict: "profile_id" }
    );

  if (billingError) {
    throw billingError;
  }

  return seededTeam;
}

async function main() {
  console.log("Seeding Vanta demo environment...");
  const { coachUser, athleteUsers } = await seedProfiles();
  await seedCatalog();
  const team = await seedTeam(
    coachUser.id,
    athleteUsers.map((user) => user.id)
  );

  console.log("Seed complete.");
  console.log(
    JSON.stringify(
      {
        coachEmail: demoCoach.email,
        athleteEmails: demoAthletes.map((athlete) => athlete.email),
        teamSlug: team.slug,
        movementCount: movementProfiles.length,
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
