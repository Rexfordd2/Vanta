/**
 * Versioned V2 scoring profiles. One per measurement profile, keyed by the same id.
 *
 * Only criteria with a published basis and a measurement Vanta can take from phone video
 * are graded. Movements without such criteria (sprint, jump takeoff, lunge, turns,
 * deceleration) report their measurements without a technique grade. Tempo, rhythm and
 * consistency are scored against the athlete's own targets or a stated game rule, never
 * as a claim about correct technique.
 *
 * Tolerances: a criterion fails only when the measured fault is larger than the
 * measurement tolerance. Joint and segment tolerances follow 2D pose error reported in
 * the pose-knee-2025 and pose-angles-2024 sources (about 8–10° mean error, more for the
 * knee); they are not performance thresholds.
 *
 * These thresholds are frozen for validation. Changing one needs a new profile version.
 */

import { SCORING_PROFILE_VERSION, type Benchmark, type Criterion, type ScoringProfileV2 } from "./types";

/** Frozen game rules. Mechanics of Vanta's games, not biomechanical claims. */
export const GAME_RULES = {
  /** A rep counts as consistent when its duration is within ±15% of the athlete's own median rep. */
  CONSISTENCY_BAND_PCT: 15,
  CONSISTENCY_MIN_REPS: 3,
  /** A tempo phase meets the athlete's target when within ±20% of it (or the frame-timing limit, if larger). */
  TEMPO_TOLERANCE_PCT: 20,
  /** Beat window used by the measurement engine for "on the beat" (default, ± ms). */
  BEAT_WINDOW_MS: 100,
} as const;

const POSE_ANGLE_TOL = 10;
const SEGMENT_TOL = 5;
const POSE_SOURCES = ["pose-knee-2025", "pose-angles-2024"];
const MIN_CONF = 0.6;

// ── Criteria ─────────────────────────────────────────────────────────────────

const LANDING_CRITERIA: Criterion[] = [
  {
    id: "landing.knee_flexion_displacement",
    objective: "technique",
    label: "Knees keep bending after touchdown",
    movementObjective: "Absorb the landing by bending the knees through it rather than landing stiff.",
    metricId: "knee_flexion_displacement_deg",
    level: "attempt",
    rule: { kind: "at_least", threshold: 45, tolerance: POSE_ANGLE_TOL },
    weight: 2,
    minConfidence: MIN_CONF,
    phase: "Touchdown to deepest knee bend",
    evidence: ["less-sheet", "padua-2009", "onate-2010", ...POSE_SOURCES],
    evidenceQuality: "validated_tool",
    coaching: {
      strength: "You absorbed the landing with plenty of knee bend.",
      correction: "Your knees stopped bending soon after touchdown, so the landing looked stiff.",
      cue: "Land soft and let your knees keep sinking as you touch down.",
    },
    limitations: "LESS item 4 (> 45°), read from a side view. 2D knee angles carry roughly 10° of error.",
    contraindications: "Not applied when a coach has set a limited knee range for the athlete.",
  },
  {
    id: "landing.knee_medial",
    objective: "technique",
    label: "Knees stay in line with the hips and ankles",
    movementObjective: "Keep the knees tracking over the feet as you land.",
    metricId: "knee_medial_max_deg",
    level: "attempt",
    rule: { kind: "at_most", threshold: 0, tolerance: POSE_ANGLE_TOL },
    weight: 2,
    minConfidence: MIN_CONF,
    phase: "Touchdown to 1 s after",
    evidence: ["less-sheet", "padua-2009", ...POSE_SOURCES],
    evidenceQuality: "validated_tool",
    coaching: {
      strength: "Your knees stayed in line with your hips and feet on landing.",
      correction: "A knee drifted inward after touchdown.",
      cue: "Push your knees out over your toes as you land.",
    },
    limitations: "LESS item 15 (medial knee displacement), read from a front view. Measured as a 2D projection angle, so camera height and foot turn-out affect it.",
  },
  {
    id: "landing.knee_flexion_at_contact",
    objective: "technique",
    label: "Knees already bent at touchdown",
    movementObjective: "Arrive with soft knees.",
    metricId: "knee_flexion_at_contact_deg",
    level: "attempt",
    rule: { kind: "at_least", threshold: 30, tolerance: POSE_ANGLE_TOL },
    weight: 1,
    minConfidence: MIN_CONF,
    minSampleRateHz: 30,
    phase: "Initial contact",
    evidence: ["less-sheet", "onate-2010", ...POSE_SOURCES],
    evidenceQuality: "validated_tool",
    coaching: {
      strength: "Your knees were already bent as you touched down.",
      correction: "Your knees were nearly straight at touchdown.",
      cue: "Start bending your knees before your feet reach the floor.",
    },
    limitations: "LESS item 1 (> 30°). Onate et al. found poor agreement for this item, and the contact frame is only as precise as the frame rate, so it carries a low weight.",
  },
  {
    id: "landing.trunk_flexion_displacement",
    objective: "technique",
    label: "Chest leans further forward after touchdown",
    movementObjective: "Let the hips and trunk share the landing.",
    metricId: "trunk_flexion_displacement_deg",
    level: "attempt",
    rule: { kind: "at_least", threshold: 0, tolerance: SEGMENT_TOL },
    weight: 1,
    minConfidence: MIN_CONF,
    phase: "Touchdown to 1 s after",
    evidence: ["less-sheet", ...POSE_SOURCES],
    evidenceQuality: "validated_tool",
    coaching: {
      strength: "Your trunk folded forward to help absorb the landing.",
      correction: "Your trunk stayed upright or rocked back after touchdown.",
      cue: "Let your chest come forward a little as you sink into the landing.",
    },
    limitations: "LESS item 6 (trunk flexion displacement), side view. LESS scores direction only, so any forward lean beyond the tolerance meets it.",
  },
];

function squatDepth(): Criterion {
  return {
    id: "squat.depth",
    objective: "technique",
    label: "Squat depth reaches the target",
    movementObjective: "Reach the depth you're training for; by default, thighs at least parallel to the floor.",
    metricId: "thigh_angle_at_bottom_deg",
    level: "rep",
    rule: { kind: "at_most", threshold: 0, tolerance: SEGMENT_TOL, thresholdFromInput: "squatDepthTargetDeg" },
    weight: 2,
    minConfidence: MIN_CONF,
    phase: "Bottom of each rep",
    evidence: ["myer-2014-bsa", ...POSE_SOURCES],
    evidenceQuality: "guideline",
    coaching: {
      strength: "You reached your depth on every rep.",
      correction: "Some reps stopped above your depth target.",
      cue: "Sit down until your thighs reach the target before you stand.",
    },
    limitations: "Back Squat Assessment depth item (proposed, not validated). An athlete or coach can set a different depth target; it's measured from a side view only.",
    contraindications: "Use the athlete's own depth target when a coach has limited their range.",
  };
}

function tempo(prefix: string, metricId: string, target: "eccentric_s" | "bottom_pause_s" | "concentric_s", label: string, phase: string): Criterion {
  return {
    id: `${prefix}.tempo_${target.replace(/_s$/, "")}`,
    objective: "tempo",
    label,
    movementObjective: "Match the tempo you set for this phase.",
    metricId,
    level: "rep",
    rule: { kind: "near_target", target, tolerancePct: GAME_RULES.TEMPO_TOLERANCE_PCT },
    weight: 1,
    minConfidence: MIN_CONF,
    phase,
    evidence: ["wilk-2021-tempo"],
    evidenceQuality: "athlete_target",
    coaching: {
      strength: `You held your ${phase.toLowerCase()} tempo.`,
      correction: `Your ${phase.toLowerCase()} timing drifted from your target.`,
      cue: `Count your ${phase.toLowerCase()} out loud to match the target.`,
    },
    limitations: "No single tempo is best; the target comes from the athlete or coach. Timing is only as precise as the frame interval.",
  };
}

function consistency(prefix: string): Criterion {
  return {
    id: `${prefix}.consistency`,
    objective: "consistency",
    label: "Reps take a steady amount of time",
    movementObjective: "Keep every rep close to your own typical rep time.",
    metricId: "rep_duration_s",
    level: "rep",
    rule: { kind: "consistency_band", bandPct: GAME_RULES.CONSISTENCY_BAND_PCT, minReps: GAME_RULES.CONSISTENCY_MIN_REPS },
    weight: 1,
    minConfidence: MIN_CONF,
    phase: "Whole set",
    evidence: [],
    evidenceQuality: "game_rule",
    coaching: {
      strength: "Your reps kept a steady rhythm.",
      correction: "Some reps were much faster or slower than your usual rep.",
      cue: "Keep the same speed on every rep.",
    },
    limitations: "A Vanta game rule (±15% of your own median rep), not a technique standard.",
  };
}

function rhythmOnBeat(prefix: string): Criterion {
  return {
    id: `${prefix}.on_beat`,
    objective: "rhythm",
    label: "Reps land on the beat",
    movementObjective: "Hit the bottom of each rep on the beat.",
    metricId: "beats_on_time_pct",
    level: "attempt",
    rule: { kind: "share_percent" },
    weight: 1,
    minConfidence: MIN_CONF,
    phase: "Whole set",
    evidence: ["repp-su-2013"],
    evidenceQuality: "game_rule",
    coaching: {
      strength: "You stayed locked on the beat.",
      correction: "Some reps missed the beat window.",
      cue: "Listen for the beat and time the bottom of each rep to it.",
    },
    limitations: "Needs beat times on the video's clock. The beat window is a game rule; people naturally move slightly ahead of a beat.",
  };
}

const PUSH_UP_CRITERIA: Criterion[] = [
  {
    id: "push_up.elbow_depth",
    objective: "technique",
    label: "Elbows bend to 90° or deeper",
    movementObjective: "Lower until the elbows reach about 90°.",
    metricId: "rep_min_joint_angle",
    level: "rep",
    rule: { kind: "at_most", threshold: 90, tolerance: POSE_ANGLE_TOL },
    weight: 2,
    minConfidence: MIN_CONF,
    phase: "Bottom of each rep",
    evidence: ["fitnessgram-pushup", "csep-pushup", ...POSE_SOURCES],
    evidenceQuality: "guideline",
    coaching: {
      strength: "You lowered to full depth on every rep.",
      correction: "Some reps stopped before the elbows reached 90°.",
      cue: "Lower until your upper arms are level with your back.",
    },
    limitations: "FitnessGram 90° rule, side view. Elbow angle is read from shoulder, elbow and wrist.",
  },
  {
    id: "push_up.lockout",
    objective: "technique",
    label: "Arms straight at the top",
    movementObjective: "Press all the way up before the next rep.",
    metricId: "top_joint_angle_deg",
    level: "rep",
    rule: { kind: "at_least", threshold: 180, tolerance: 15 },
    weight: 1,
    minConfidence: MIN_CONF,
    phase: "Top of each rep",
    evidence: ["csep-pushup", "fitnessgram-pushup", ...POSE_SOURCES],
    evidenceQuality: "guideline",
    coaching: {
      strength: "You finished each rep with straight arms.",
      correction: "Some reps started the next descent before the arms straightened.",
      cue: "Press until your arms are straight before you lower again.",
    },
    limitations: "Full extension per CSEP and FitnessGram. Tolerance is 15° because elbows rarely read a full 180° in 2D.",
  },
  {
    id: "push_up.body_line",
    objective: "technique",
    label: "Body stays in a straight line",
    movementObjective: "Keep shoulders, hips and ankles in one line.",
    metricId: "body_line_min_deg",
    level: "rep",
    rule: { kind: "at_least", threshold: 180, tolerance: 15 },
    weight: 2,
    minConfidence: MIN_CONF,
    phase: "Whole rep",
    evidence: ["csep-pushup", "fitnessgram-pushup", ...POSE_SOURCES],
    evidenceQuality: "guideline",
    coaching: {
      strength: "Your body held a straight line from shoulders to ankles.",
      correction: "Your hips sagged or piked during some reps.",
      cue: "Squeeze your glutes and brace so your body moves as one plank.",
    },
    limitations: "Rigid trunk rule from CSEP and FitnessGram, side view.",
  },
];

function firstStep(prefix: string): Criterion[] {
  return [
    {
      id: `${prefix}.trunk_lean`,
      objective: "technique",
      label: "Trunk leans toward the direction of travel at the start",
      movementObjective: "Start with the body leaning the way you're going.",
      metricId: "trunk_inclination_at_onset_deg",
      level: "attempt",
      rule: { kind: "at_least", threshold: 0, tolerance: SEGMENT_TOL },
      weight: 2,
      minConfidence: MIN_CONF,
      phase: "Movement onset",
      evidence: ["nagahara-2014", ...POSE_SOURCES],
      evidenceQuality: "research",
      coaching: {
        strength: "You started with your body leaning into the direction of travel.",
        correction: "Your trunk was upright or leaning back as you started.",
        cue: "Fall forward into your first step.",
      },
      limitations: "Direction only. Sprint studies describe a forward lean at the start but don't give a correct angle, so only leaning back past the tolerance is a fault.",
    },
    {
      id: `${prefix}.shin_angle`,
      objective: "technique",
      label: "Shin angles toward the direction of travel at the start",
      movementObjective: "Push from a forward shin angle.",
      metricId: "shin_angle_at_onset_deg",
      level: "attempt",
      rule: { kind: "at_least", threshold: 0, tolerance: SEGMENT_TOL },
      weight: 1,
      minConfidence: MIN_CONF,
      phase: "Movement onset",
      evidence: ["nagahara-2014", ...POSE_SOURCES],
      evidenceQuality: "research",
      coaching: {
        strength: "Your shin angled forward to push you out.",
        correction: "Your shin was vertical or angled back at the start.",
        cue: "Drive your knee forward over your toes as you push off.",
      },
      limitations: "Direction only, side view. No validated optimal shin angle exists.",
    },
  ];
}

const CARRY_LEAN: Criterion = {
  id: "carry.lateral_lean",
  objective: "technique",
  label: "Trunk stays upright under the load",
  movementObjective: "Carry without bending sideways.",
  metricId: "trunk_lateral_lean_median_deg",
  level: "attempt",
  rule: { kind: "at_most", threshold: 8, tolerance: 0 },
  weight: 2,
  minConfidence: MIN_CONF,
  phase: "Whole carry",
  evidence: ["nsca-carries", "holmstrup-2018", "mcgill-2009"],
  evidenceQuality: "guideline",
  coaching: {
    strength: "You stayed upright under the load.",
    correction: "You leaned to one side while carrying.",
    cue: "Stand tall and brace so the load doesn't pull you sideways.",
  },
  limitations: "Front view only. 8° is the stopping rule from a published carry test, used as a conservative limit, not a validated performance threshold.",
};

// ── Benchmarks (reported, not graded) ────────────────────────────────────────

const B = (metricId: string, label: string, extra: Partial<Benchmark> = {}): Benchmark => ({ metricId, label, ...extra });
const CONTACT_NOTE = "From estimated foot contacts; frame rates below 120 Hz make contact times rough.";
const SPRINT_BENCH = [
  B("step_count", "Steps"),
  B("cadence_steps_per_s", "Cadence", { minSampleRateHz: 120, note: CONTACT_NOTE }),
  B("step_time_mean_s", "Average step time", { minSampleRateHz: 120, note: CONTACT_NOTE }),
  B("contact_time_mean_s", "Average ground contact", { minSampleRateHz: 120, note: CONTACT_NOTE }),
  B("flight_time_mean_s", "Average time between contacts", { minSampleRateHz: 120, note: CONTACT_NOTE }),
  B("hip_horizontal_velocity", "Average hip speed"),
];
const FIRST_STEP_BENCH = [
  B("first_step_duration_s", "First step time", { minSampleRateHz: 120, note: CONTACT_NOTE }),
  B("first_step_displacement", "First step length", { note: "In body lengths unless calibrated." }),
  B("hip_displacement_500ms", "Hip travel in the first 0.5 s"),
  B("reaction_time_ms", "Reaction time", { note: "Only with a verified stimulus time on the video's clock." }),
];
const FIRST_STEP_BENCH_NO_STIMULUS = FIRST_STEP_BENCH.filter((b) => b.metricId !== "reaction_time_ms");
const JUMP_BENCH = [
  B("jump_count", "Jumps"),
  B("flight_time_s", "Time in the air", { minSampleRateHz: 240, note: "Pueo et al.: flight-time jump height needs about 240 Hz video." }),
  B("countermovement_depth", "Dip depth"),
  B("knee_angle_at_takeoff_deg", "Knee extension at takeoff"),
  B("hip_angle_at_takeoff_deg", "Hip extension at takeoff"),
  B("jump_height", "Jump height", { note: "Only from a validated method such as a jump mat or force plate." }),
];
const CYCLE_BENCH = [B("rep_count", "Repetitions"), B("mean_eccentric_s", "Average lowering time"), B("mean_concentric_s", "Average rising time"), B("rep_duration_cv_pct", "Rep timing consistency (CV)")];
const CYCLES_BENCH = [B("cycle_count", "Movement cycles"), B("rep_duration_cv_pct", "Cycle timing consistency (CV)")];
const TURN_BENCH = [B("direction_change_count", "Direction changes"), B("turn_time_first_s", "First turn time", { note: "Estimate from video; gate timing is needed for a change-of-direction deficit." }), B("turn_time_mean_s", "Average turn time"), B("approach_speed_peak", "Top approach speed")];
const DECEL_BENCH = [B("approach_speed_peak", "Top approach speed"), B("deceleration_time_s", "Stopping time"), B("stopping_distance", "Stopping distance"), B("trunk_inclination_at_stop_deg", "Trunk lean at the stop"), B("knee_angle_at_stop_deg", "Knee angle at the stop")];
const GAIT_BENCH = [B("carry_duration_s", "Carry time"), B("step_count", "Steps"), B("cadence_steps_per_s", "Cadence", { minSampleRateHz: 120, note: CONTACT_NOTE })];

const NO_SPRINT_GRADE = "Sprint technique: published sprint studies describe elite athletes at 200+ Hz without pass/fail values, so Vanta reports the measurements without a grade.";
const NO_JUMP_GRADE = "Jump takeoff technique: no validated takeoff criteria from phone video; jump height needs a validated method.";
const NO_TURN_GRADE = "Turning and deceleration technique: the relevant evidence relies on force plates and timing gates; video turn times are estimates.";
const NO_LUNGE_GRADE = "Lunge technique: lunge mechanics change with step length and direction, and no published thresholds fit phone video.";
const NO_UNSPECIFIED = "Rep quality: the exercise isn't specified, so only cycle counts and timing are reported.";
const NO_VELOCITY = "Velocity: needs a validated bar tracker; the body's rising speed isn't bar speed.";

// ── Profiles ─────────────────────────────────────────────────────────────────

function p(x: Omit<ScoringProfileV2, "version" | "evidence"> & { evidence?: string[] }): ScoringProfileV2 {
  const evidence = x.evidence ?? [...new Set(x.criteria.flatMap((c) => c.evidence))];
  return { version: SCORING_PROFILE_VERSION, ...x, evidence };
}

export const SCORING_PROFILES: readonly ScoringProfileV2[] = [
  p({ id: "core.first-step-acceleration", mode: "core", label: "First-Step Acceleration", criteria: firstStep("first_step"), essential: [["first_step.trunk_lean"]], overallObjectives: ["technique"], benchmarks: FIRST_STEP_BENCH, notGraded: ["First-step speed: reported as measurements, not graded."] }),
  p({ id: "core.sprint-mechanics", mode: "core", label: "Sprint Mechanics", criteria: [], essential: [], overallObjectives: [], benchmarks: SPRINT_BENCH, notGraded: [NO_SPRINT_GRADE], evidence: ["nagahara-2014"] }),
  p({ id: "core.jump-takeoff", mode: "core", label: "Jump Takeoff", criteria: [], essential: [], overallObjectives: [], benchmarks: JUMP_BENCH, notGraded: [NO_JUMP_GRADE], evidence: ["pueo-2022"] }),
  p({ id: "core.landing-mechanics", mode: "core", label: "Landing Mechanics", criteria: LANDING_CRITERIA, essential: [["landing.knee_flexion_displacement", "landing.knee_medial"]], overallObjectives: ["technique"], benchmarks: [B("peak_knee_flexion_deg", "Deepest knee bend"), B("stabilization_time_s", "Time to settle", { note: "Not graded: time to stabilization is unreliable (Flanagan et al.)." })], notGraded: ["Injury risk: LESS did not predict ACL injury (Smith et al.), so no risk is inferred.", "Time to settle: reported only."], evidence: ["less-sheet", "padua-2009", "onate-2010", "smith-2012", "flanagan-2008", ...POSE_SOURCES] }),

  p({ id: "just-lift.squat-tempo-control", mode: "just-lift", label: "Squat Tempo Control", criteria: [squatDepth(), tempo("squat", "eccentric_s", "eccentric_s", "Lowering time matches the target", "Lowering"), tempo("squat", "bottom_pause_s", "bottom_pause_s", "Bottom pause matches the target", "Bottom pause"), tempo("squat", "concentric_s", "concentric_s", "Rising time matches the target", "Rising"), rhythmOnBeat("squat"), consistency("squat")], essential: [["squat.depth"]], overallObjectives: ["technique"], benchmarks: CYCLE_BENCH, notGraded: [NO_VELOCITY] }),
  p({ id: "just-lift.push-up-rhythm-test", mode: "just-lift", label: "Push-Up Rhythm Test", criteria: [...PUSH_UP_CRITERIA, rhythmOnBeat("push_up"), consistency("push_up")], essential: [["push_up.elbow_depth"]], overallObjectives: ["technique"], benchmarks: CYCLE_BENCH, notGraded: [NO_VELOCITY] }),
  p({ id: "just-lift.lunge-flow-challenge", mode: "just-lift", label: "Lunge Flow Challenge", criteria: [rhythmOnBeat("lunge"), consistency("lunge")], essential: [], overallObjectives: [], benchmarks: [...CYCLE_BENCH, B("thigh_angle_at_bottom_deg", "Front thigh angle at the bottom")], notGraded: [NO_LUNGE_GRADE], evidence: ["lunge-2013"] }),
  p({ id: "just-lift.explosive-jump-timing", mode: "just-lift", label: "Explosive Jump Timing", criteria: [rhythmOnBeat("jump")], essential: [], overallObjectives: [], benchmarks: [...JUMP_BENCH, B("jump_interval_cv_pct", "Jump timing consistency (CV)")], notGraded: [NO_JUMP_GRADE], evidence: ["pueo-2022", "repp-su-2013"] }),
  p({ id: "just-lift.athletic-warmup-combo", mode: "just-lift", label: "Athletic Warm-Up Combo", criteria: [consistency("warmup")], essential: [], overallObjectives: [], benchmarks: CYCLES_BENCH, notGraded: [NO_UNSPECIFIED] }),

  p({ id: "apoc.escape-the-collapse", mode: "apocalyptic-training", label: "Escape the Collapse", criteria: firstStep("escape"), essential: [["escape.trunk_lean"]], overallObjectives: ["technique"], benchmarks: FIRST_STEP_BENCH_NO_STIMULUS, notGraded: ["Survival or physiology: mission results are game mechanics only."] }),
  p({ id: "apoc.supply-run", mode: "apocalyptic-training", label: "Supply Run", criteria: [], essential: [], overallObjectives: [], benchmarks: GAIT_BENCH, notGraded: [NO_SPRINT_GRADE, "Load carried: not inferred from pose."], evidence: ["nagahara-2014"] }),
  p({ id: "apoc.carry-the-wounded", mode: "apocalyptic-training", label: "Carry the Wounded", criteria: [CARRY_LEAN], essential: [["carry.lateral_lean"]], overallObjectives: ["technique"], benchmarks: [...GAIT_BENCH, B("trunk_inclination_median_deg", "Typical forward trunk lean")], notGraded: ["Load carried: not inferred from pose."] }),
  p({ id: "apoc.outrun-the-horde", mode: "apocalyptic-training", label: "Outrun the Horde", criteria: [], essential: [], overallObjectives: [], benchmarks: TURN_BENCH, notGraded: [NO_TURN_GRADE], evidence: ["nimphius-2016", "dossantos-2019"] }),
  p({ id: "apoc.shelter-builder", mode: "apocalyptic-training", label: "Shelter Builder", criteria: [consistency("shelter")], essential: [], overallObjectives: [], benchmarks: CYCLES_BENCH, notGraded: [NO_UNSPECIFIED] }),

  p({ id: "trial.first-step-explosion", mode: "athletic-trials", label: "First-Step Explosion", criteria: firstStep("trial_first_step"), essential: [["trial_first_step.trunk_lean"]], overallObjectives: ["technique"], benchmarks: FIRST_STEP_BENCH, notGraded: ["Speed and power values: reported as protocol measurements only."] }),
  p({ id: "trial.vertical-power", mode: "athletic-trials", label: "Vertical Power", criteria: [], essential: [], overallObjectives: [], benchmarks: JUMP_BENCH, notGraded: [NO_JUMP_GRADE, "Power: needs a validated method."], evidence: ["pueo-2022"] }),
  p({ id: "trial.deceleration-control", mode: "athletic-trials", label: "Deceleration Control", criteria: [], essential: [], overallObjectives: [], benchmarks: DECEL_BENCH, notGraded: [NO_TURN_GRADE], evidence: ["dossantos-2019"] }),
  p({ id: "trial.reactive-agility", mode: "athletic-trials", label: "Reactive Agility", criteria: [], essential: [], overallObjectives: [], benchmarks: [...TURN_BENCH, B("reaction_time_ms", "Reaction time", { note: "Only with a verified stimulus time on the video's clock." })], notGraded: [NO_TURN_GRADE], evidence: ["nimphius-2016", "dossantos-2019"] }),
  p({ id: "trial.strength-endurance", mode: "athletic-trials", label: "Strength Endurance", criteria: [consistency("strength_endurance")], essential: [], overallObjectives: [], benchmarks: CYCLES_BENCH, notGraded: [NO_UNSPECIFIED, "Strength or endurance capacity: not inferred from pose."] }),

  p({ id: "arena.react", mode: "arena", label: "React (device clock)", criteria: [], essential: [], overallObjectives: [], benchmarks: [], notGraded: ["React keeps its device-clock timing and false-start rule; video doesn't score it."], evidence: ["sprint-start-2021"] }),
];

export const SCORING_PROFILES_BY_ID: ReadonlyMap<string, ScoringProfileV2> = new Map(SCORING_PROFILES.map((x) => [x.id, x]));
