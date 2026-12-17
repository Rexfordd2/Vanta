/**
 * The movement-profile registry (Vanta V2 Phase 2).
 *
 * Each challenge gets a dedicated profile keyed by its challenge id, because several
 * challenges share an exercise type (sprint, agility, jump, strength_endurance) while
 * measuring different things. V1 movement ids are kept on each profile for history; V1
 * scoring is unchanged until Phase 3.
 *
 * Thresholds are engineering defaults pending the labeled-clip validation in
 * docs/VANTA_CV_VALIDATION_MATRIX.md.
 */

import type { MetricId } from "./catalog";
import type { MeasurementProfile, ProfileInput } from "./profile-types";

export const PROFILE_VERSION = "2.0.0";

const LOWER = ["side_hip", "side_knee", "side_ankle", "side_heel", "side_foot_index"];
const TRUNK = ["left_shoulder", "right_shoulder", "left_hip", "right_hip"];
const POSE_ONLY = ["Physiological fatigue", "Endurance capacity", "Load weight", "Metabolic expenditure"];
const CONF = { minFramesUsed: 10, minLandmarkShare: 0.6 };

const CYCLIC_TIMING: MetricId[] = [
  "rep_count",
  "rep_displacement",
  "eccentric_s",
  "bottom_pause_s",
  "concentric_s",
  "top_pause_s",
  "rep_duration_s",
  "mean_concentric_velocity",
  "peak_concentric_velocity",
  "mean_eccentric_s",
  "mean_bottom_pause_s",
  "mean_concentric_s",
  "rep_duration_cv_pct",
  "rep_displacement_cv_pct",
  "attempt_mean_concentric_velocity",
  "velocity_loss_pct",
];
const JOINT: MetricId[] = ["rep_min_joint_angle", "rep_rom_deg", "top_joint_angle_deg"];
const THIGH: MetricId[] = ["thigh_angle_at_bottom_deg"];
const BODYLINE: MetricId[] = ["body_line_min_deg"];
const RHYTHM: MetricId[] = ["beat_offset_mean_abs_ms", "beat_offset_sd_ms", "beats_on_time_pct"];
const CYCLES: MetricId[] = ["cycle_count", "rep_displacement", "rep_duration_s", "top_pause_s", "rep_duration_cv_pct", "rep_displacement_cv_pct"];
const ACCEL: MetricId[] = ["trunk_inclination_at_onset_deg", "shin_angle_at_onset_deg", "first_step_displacement", "first_step_duration_s", "hip_displacement_500ms"];
const SPRINT: MetricId[] = ["step_count", "cadence_steps_per_s", "step_time_mean_s", "step_time_cv_pct", "contact_time_mean_s", "flight_time_mean_s", "stride_time_mean_s", "arm_leg_coordination_r", "hip_horizontal_velocity"];
const JUMP: MetricId[] = ["jump_count", "countermovement_depth", "countermovement_min_knee_angle_deg", "countermovement_duration_s", "propulsion_duration_s", "knee_angle_at_takeoff_deg", "hip_angle_at_takeoff_deg", "flight_time_s", "jump_height", "jump_power"];
const LANDING: MetricId[] = ["knee_flexion_at_contact_deg", "knee_flexion_displacement_deg", "peak_knee_flexion_deg", "time_to_peak_knee_flexion_s", "trunk_inclination_at_contact_deg", "trunk_flexion_displacement_deg", "knee_fppa_max_deg", "knee_medial_max_deg", "trunk_inclination_max_deg", "stabilization_time_s"];
const GAIT: MetricId[] = ["step_count", "cadence_steps_per_s", "step_time_mean_s", "step_time_cv_pct", "carry_duration_s", "trunk_inclination_median_deg", "trunk_inclination_sd_deg", "trunk_lateral_lean_median_deg"];
const TURNS: MetricId[] = ["direction_change_count", "turn_time_first_s", "turn_time_mean_s", "turn_time_cv_pct", "approach_speed_peak"];
const DECEL: MetricId[] = ["approach_speed_peak", "deceleration_time_s", "stopping_distance", "trunk_inclination_at_stop_deg", "knee_angle_at_stop_deg", "stabilization_time_s"];

type Base = Omit<MeasurementProfile, "version" | "optionalInputs" | "requiredInputs" | "confidence" | "exerciseUnspecified" | "notInferred" | "equipment" | "calibration"> &
  Partial<Pick<MeasurementProfile, "optionalInputs" | "requiredInputs" | "confidence" | "exerciseUnspecified" | "notInferred" | "equipment" | "calibration">>;

function profile(b: Base): MeasurementProfile {
  const optionalInputs: ProfileInput[] = b.optionalInputs ?? [];
  return {
    version: PROFILE_VERSION,
    requiredInputs: [],
    confidence: CONF,
    exerciseUnspecified: false,
    notInferred: [],
    equipment: [],
    calibration: b.metrics.some((m) => ["rep_displacement", "mean_concentric_velocity", "first_step_displacement", "hip_displacement_500ms", "hip_horizontal_velocity", "countermovement_depth", "approach_speed_peak", "stopping_distance"].includes(m)) ? "optional_for_metres" : "not_needed",
    ...b,
    optionalInputs,
  };
}

const STILL_START = "Athlete visible and still for at least 0.3 s before moving.";
const FIXED = "Fixed camera (no panning); whole body in frame.";

export const MEASUREMENT_PROFILES: readonly MeasurementProfile[] = [
  // ── Core movements ────────────────────────────────────────────────────────
  profile({
    id: "core.first-step-acceleration",
    label: "First-step acceleration",
    group: "core",
    family: "acceleration",
    challengeIds: [],
    legacyMovementId: "first-step-acceleration",
    captureProfileId: "first-step-acceleration",
    supportedViews: ["sagittal", "oblique"],
    preferredView: "sagittal",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 24,
    startCondition: STILL_START,
    endCondition: "Clip end, or 1 s after the first step lands.",
    segmentation: "Movement onset: the hip leaving a still hold (set position included) and travelling away; first step from estimated foot contacts.",
    metrics: [...ACCEL, "reaction_time_ms"],
    optionalInputs: ["stimulus"],
    abstainWhen: ["No still start", "Tracking switching between people around the start", "Foot contacts below 25 Hz", "Lean angles outside a side view", "Distances from an angled camera", "Reaction time without a verified stimulus"],
  }),
  profile({
    id: "core.sprint-mechanics",
    label: "Sprint mechanics",
    group: "core",
    family: "sprint",
    challengeIds: [],
    legacyMovementId: "sprint-mechanics",
    captureProfileId: "sprint-mechanics",
    supportedViews: ["sagittal"],
    preferredView: "sagittal",
    requiredLandmarks: [...TRUNK, "side_elbow", "side_wrist", ...LOWER],
    minSampleRateHz: 25,
    startCondition: `${FIXED} At least three foot contacts in view.`,
    endCondition: "Athlete leaves the frame or the clip ends.",
    segmentation: "Steps from estimated foot contacts (foot low and still).",
    metrics: SPRINT,
    abstainWhen: ["Below 25 Hz", "Fewer than three contacts", "Wrists hidden (coordination)", "Tracking gap between first and last contact (speed)"],
  }),
  profile({
    id: "core.jump-takeoff",
    label: "Jump takeoff",
    group: "core",
    family: "jump",
    challengeIds: [],
    legacyMovementId: "basic-jump-takeoff",
    captureProfileId: "basic-jump-takeoff",
    supportedViews: ["sagittal", "oblique", "frontal"],
    preferredView: "sagittal",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 24,
    startCondition: "Standing still with feet on the ground before the dip.",
    endCondition: "Landing seen.",
    segmentation: "Dip from hip height; takeoff and landing from all visible feet leaving and returning to standing foot level.",
    metrics: JUMP,
    abstainWhen: ["Jump height and power always (no validated method)", "Takeoff or landing on a gap", "Angles outside a side view"],
  }),
  profile({
    id: "core.landing-mechanics",
    label: "Landing mechanics",
    group: "core",
    family: "landing",
    challengeIds: [],
    legacyMovementId: "landing-mechanics",
    captureProfileId: "landing-mechanics",
    supportedViews: ["frontal", "sagittal", "oblique"],
    preferredView: "frontal",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 24,
    startCondition: "Feet visibly off the ground before touchdown.",
    endCondition: "Settled (hip speed under 0.3 bl/s for 0.4 s) or clip end.",
    segmentation: "Landing from feet returning to ground level; 1 s window after landing.",
    metrics: LANDING,
    abstainWhen: ["No airborne phase seen", "Knee angle outside a side view", "Knee in-out angle outside a front view", "No settling before clip end"],
  }),

  // ── Just Lift ─────────────────────────────────────────────────────────────
  profile({
    id: "just-lift.squat-tempo-control",
    label: "Squat Tempo Control",
    group: "just_lift",
    family: "cyclic",
    challengeIds: ["just-lift-squat-tempo-control"],
    legacyMovementId: "landing-mechanics",
    captureProfileId: "exercise:squat",
    supportedViews: ["sagittal", "oblique", "frontal"],
    preferredView: "sagittal",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 10,
    startCondition: "Standing tall at the top.",
    endCondition: "Standing tall after the last rep.",
    segmentation: "Hip-centre height, hysteresis 0.08 bl; phases at 10% bands.",
    cyclic: { point: "hip", joint: ["hip", "knee", "ankle"], hysteresisBl: 0.08 },
    metrics: [...CYCLIC_TIMING, ...JOINT, ...THIGH, "bar_mean_concentric_velocity"],
    optionalInputs: ["bar_speed"],
    equipment: [{ kind: "barbell", tracked: false, note: "Bar speed only when requested, and only with a validated bar tracker." }],
    abstainWhen: ["Fewer than two reps (consistency, velocity loss)", "Joint angles outside a side view", "Bar speed (no validated detector)"],
  }),
  profile({
    id: "just-lift.push-up-rhythm-test",
    label: "Push-Up Rhythm Test",
    group: "just_lift",
    family: "cyclic",
    challengeIds: ["just-lift-push-up-rhythm-test"],
    legacyMovementId: "landing-mechanics",
    captureProfileId: "exercise:push_up",
    supportedViews: ["sagittal", "frontal"],
    preferredView: "sagittal",
    requiredLandmarks: [...TRUNK, "side_elbow", "side_wrist", "side_knee", "side_ankle"],
    minSampleRateHz: 10,
    startCondition: "Arms straight at the top of the push-up.",
    endCondition: "Arms straight after the last rep.",
    segmentation: "Shoulder-centre height, hysteresis 0.06 bl; phases at 10% bands. From the front: a three-frame median on the height first.",
    cyclic: { point: "shoulder", joint: ["shoulder", "elbow", "wrist"], hysteresisBl: 0.06 },
    metrics: [...CYCLIC_TIMING, ...JOINT, ...BODYLINE, ...RHYTHM],
    optionalInputs: ["beats"],
    abstainWhen: ["Rhythm without beat timestamps on the video clock", "Fewer than two reps", "Joint angles, body line, distances and speeds from the front"],
  }),
  profile({
    id: "just-lift.lunge-flow-challenge",
    label: "Lunge Flow Challenge",
    group: "just_lift",
    family: "cyclic",
    challengeIds: ["just-lift-lunge-flow-challenge"],
    legacyMovementId: "sprint-mechanics",
    captureProfileId: "exercise:lunge",
    supportedViews: ["sagittal", "oblique", "frontal"],
    preferredView: "sagittal",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 10,
    startCondition: "Standing tall.",
    endCondition: "Standing tall after the last rep.",
    segmentation: "Hip-centre height, hysteresis 0.08 bl; knee angle on the better-seen leg.",
    cyclic: { point: "hip", joint: ["hip", "knee", "ankle"], hysteresisBl: 0.08 },
    metrics: [...CYCLIC_TIMING, ...JOINT, ...THIGH],
    abstainWhen: ["Fewer than two reps", "Joint angles outside a side view"],
  }),
  profile({
    id: "just-lift.explosive-jump-timing",
    label: "Explosive Jump Timing",
    group: "just_lift",
    family: "jump",
    challengeIds: ["just-lift-explosive-jump-timing"],
    legacyMovementId: "basic-jump-takeoff",
    captureProfileId: "exercise:jump",
    supportedViews: ["sagittal", "oblique", "frontal"],
    preferredView: "sagittal",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 24,
    startCondition: "Standing still before the first jump.",
    endCondition: "Landing of the last jump.",
    segmentation: "Each airborne span is one jump.",
    metrics: [...JUMP, "jump_interval_cv_pct", ...RHYTHM],
    optionalInputs: ["beats"],
    abstainWhen: ["Jump height and power always", "Rhythm without beat timestamps", "Interval consistency with fewer than three jumps"],
  }),
  profile({
    id: "just-lift.athletic-warmup-combo",
    label: "Athletic Warmup Combo",
    group: "just_lift",
    family: "cyclic",
    challengeIds: ["just-lift-athletic-warmup-combo"],
    legacyMovementId: "first-step-acceleration",
    captureProfileId: "exercise:custom_combo",
    supportedViews: ["sagittal", "oblique", "frontal"],
    preferredView: "oblique",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 15,
    startCondition: "Standing tall.",
    endCondition: "Clip end.",
    segmentation: "Hip-centre height cycles, hysteresis 0.08 bl. The exercise isn't specified, so cycles aren't judged as reps.",
    cyclic: { point: "hip", hysteresisBl: 0.08 },
    metrics: CYCLES,
    exerciseUnspecified: true,
    abstainWhen: ["Rep-quality metrics (exercise not specified)"],
  }),

  // ── Apocalyptic Training ──────────────────────────────────────────────────
  profile({
    id: "apoc.escape-the-collapse",
    label: "Escape the Collapse",
    group: "apocalyptic",
    family: "acceleration",
    challengeIds: ["apoc-escape-the-collapse"],
    legacyMovementId: "first-step-acceleration",
    captureProfileId: "exercise:sprint",
    supportedViews: ["sagittal", "oblique"],
    preferredView: "sagittal",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 24,
    startCondition: STILL_START,
    endCondition: "Clip end.",
    segmentation: "Movement onset and first step, as in First-step acceleration.",
    metrics: ACCEL,
    notInferred: POSE_ONLY,
    abstainWhen: ["No still start", "Foot contacts below 25 Hz"],
  }),
  profile({
    id: "apoc.supply-run",
    label: "Supply Run",
    group: "apocalyptic",
    family: "gait",
    challengeIds: ["apoc-supply-run"],
    legacyMovementId: "sprint-mechanics",
    captureProfileId: "exercise:carry",
    supportedViews: ["sagittal", "frontal", "oblique"],
    preferredView: "sagittal",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 25,
    startCondition: `${FIXED} Carry under way.`,
    endCondition: "Clip end or athlete leaves the frame.",
    segmentation: "Steps from estimated foot contacts.",
    metrics: ["carry_duration_s", "step_count", "cadence_steps_per_s", "step_time_mean_s", "step_time_cv_pct"],
    equipment: [{ kind: "load", tracked: false, note: "The carried load is never estimated from pose." }],
    notInferred: POSE_ONLY,
    abstainWhen: ["Below 25 Hz", "Fewer than three contacts"],
  }),
  profile({
    id: "apoc.carry-the-wounded",
    label: "Carry the Wounded",
    group: "apocalyptic",
    family: "gait",
    challengeIds: ["apoc-carry-the-wounded"],
    legacyMovementId: "landing-mechanics",
    captureProfileId: "exercise:loaded_carry",
    supportedViews: ["sagittal", "frontal", "oblique"],
    preferredView: "sagittal",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 25,
    startCondition: `${FIXED} Carry under way.`,
    endCondition: "Clip end or athlete leaves the frame.",
    segmentation: "Steps from estimated foot contacts; posture over all frames.",
    metrics: GAIT,
    equipment: [{ kind: "load", tracked: false, note: "The carried load is never estimated from pose." }],
    notInferred: POSE_ONLY,
    abstainWhen: ["Forward lean outside a side view", "Sideways lean outside a front view", "Below 25 Hz (steps)"],
  }),
  profile({
    id: "apoc.outrun-the-horde",
    label: "Outrun the Horde",
    group: "apocalyptic",
    family: "direction_change",
    challengeIds: ["apoc-outrun-the-horde"],
    legacyMovementId: "sprint-mechanics",
    captureProfileId: "exercise:agility",
    supportedViews: ["frontal", "oblique", "sagittal"],
    preferredView: "oblique",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 24,
    startCondition: FIXED,
    endCondition: "Clip end.",
    segmentation: "Reversals of horizontal hip speed.",
    metrics: TURNS,
    notInferred: POSE_ONLY,
    abstainWhen: ["No turn seen", "Fewer than two turns (consistency)"],
  }),
  profile({
    id: "apoc.shelter-builder",
    label: "Shelter Builder",
    group: "apocalyptic",
    family: "cyclic",
    challengeIds: ["apoc-shelter-builder"],
    legacyMovementId: "landing-mechanics",
    captureProfileId: "exercise:strength_endurance",
    supportedViews: ["sagittal", "oblique", "frontal"],
    preferredView: "sagittal",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 10,
    startCondition: "Standing tall.",
    endCondition: "Clip end.",
    segmentation: "Hip-centre height cycles; exercise not specified.",
    cyclic: { point: "hip", hysteresisBl: 0.08 },
    metrics: CYCLES,
    exerciseUnspecified: true,
    notInferred: POSE_ONLY,
    abstainWhen: ["Rep-quality metrics (exercise not specified)"],
  }),

  // ── Athletic Trials ───────────────────────────────────────────────────────
  profile({
    id: "trial.first-step-explosion",
    label: "First Step Explosion",
    group: "trials",
    family: "acceleration",
    challengeIds: ["trial-first-step-explosion"],
    legacyMovementId: "first-step-acceleration",
    captureProfileId: "exercise:sprint",
    supportedViews: ["sagittal", "oblique"],
    preferredView: "sagittal",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 24,
    startCondition: STILL_START,
    endCondition: "Clip end.",
    segmentation: "Movement onset and first step.",
    metrics: [...ACCEL, "reaction_time_ms"],
    optionalInputs: ["stimulus"],
    abstainWhen: ["No still start", "Reaction time without a verified stimulus"],
  }),
  profile({
    id: "trial.vertical-power",
    label: "Vertical Power",
    group: "trials",
    family: "jump",
    challengeIds: ["trial-vertical-power"],
    legacyMovementId: "basic-jump-takeoff",
    captureProfileId: "exercise:jump",
    supportedViews: ["sagittal", "oblique", "frontal"],
    preferredView: "sagittal",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 24,
    startCondition: "Standing still before the dip.",
    endCondition: "Landing seen.",
    segmentation: "Each airborne span is one jump.",
    metrics: JUMP,
    abstainWhen: ["Jump height and power: only from a validated method (force plate, jump mat, validated camera)"],
  }),
  profile({
    id: "trial.deceleration-control",
    label: "Deceleration Control",
    group: "trials",
    family: "deceleration",
    challengeIds: ["trial-deceleration-control"],
    legacyMovementId: "landing-mechanics",
    captureProfileId: "exercise:deceleration",
    supportedViews: ["sagittal", "oblique", "frontal"],
    preferredView: "sagittal",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 24,
    startCondition: `${FIXED} Approach visible.`,
    endCondition: "Settled after the stop, or clip end.",
    segmentation: "Peak horizontal hip speed, then the stop.",
    metrics: DECEL,
    abstainWhen: ["No stop seen", "Angles outside a side view"],
  }),
  profile({
    id: "trial.reactive-agility",
    label: "Reactive Agility",
    group: "trials",
    family: "direction_change",
    challengeIds: ["trial-reactive-agility"],
    legacyMovementId: "sprint-mechanics",
    captureProfileId: "exercise:agility",
    supportedViews: ["frontal", "oblique", "sagittal"],
    preferredView: "frontal",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 24,
    startCondition: `${STILL_START} A verified stimulus timestamp for reaction time.`,
    endCondition: "Clip end.",
    segmentation: "Onset and reversals of horizontal hip speed.",
    metrics: [...TURNS, "reaction_time_ms"],
    requiredInputs: ["stimulus"],
    abstainWhen: ["Reaction time without a verified stimulus timestamp; turn times are still reported, never called reaction time"],
  }),
  profile({
    id: "trial.strength-endurance",
    label: "Strength-Endurance",
    group: "trials",
    family: "cyclic",
    challengeIds: ["trial-strength-endurance"],
    legacyMovementId: "landing-mechanics",
    captureProfileId: "exercise:strength_endurance",
    supportedViews: ["sagittal", "oblique", "frontal"],
    preferredView: "sagittal",
    requiredLandmarks: [...TRUNK, ...LOWER],
    minSampleRateHz: 10,
    startCondition: "Standing tall.",
    endCondition: "Clip end.",
    segmentation: "Hip-centre height cycles; exercise not specified.",
    cyclic: { point: "hip", hysteresisBl: 0.08 },
    metrics: CYCLES,
    exerciseUnspecified: true,
    notInferred: POSE_ONLY,
    abstainWhen: ["Rep-quality metrics (exercise not specified)"],
  }),

  // ── Arena ─────────────────────────────────────────────────────────────────
  profile({
    id: "arena.react",
    label: "React (device clock)",
    group: "arena",
    family: "device_clock",
    challengeIds: [],
    legacyMovementId: null,
    captureProfileId: "arena:react",
    supportedViews: [],
    preferredView: "unknown",
    requiredLandmarks: [],
    minSampleRateHz: 0,
    startCondition: "Timed by the device clock in the React game.",
    endCondition: "Median of valid rounds, by the device clock.",
    segmentation: "None: React keeps its device-clock timing. Video is never used to time it.",
    metrics: [],
    abstainWhen: ["All camera metrics (not camera-based)"],
  }),
];

export const PROFILES_BY_ID: ReadonlyMap<string, MeasurementProfile> = new Map(MEASUREMENT_PROFILES.map((p) => [p.id, p]));

export const PROFILE_BY_CHALLENGE: ReadonlyMap<string, MeasurementProfile> = new Map(
  MEASUREMENT_PROFILES.flatMap((p) => p.challengeIds.map((c) => [c, p] as const))
);

/**
 * Arena game options → measurement profile. Beat Drop options need beat timestamps for
 * rhythm; React stays on its device clock.
 */
export const ARENA_PROFILE_MAP: Readonly<Record<string, { profileId: string; rhythm?: boolean }>> = {
  "perfect-rep:landing-mechanics": { profileId: "core.landing-mechanics" },
  "perfect-rep:basic-jump-takeoff": { profileId: "core.jump-takeoff" },
  "perfect-rep:first-step-acceleration": { profileId: "core.first-step-acceleration" },
  "perfect-rep:sprint-mechanics": { profileId: "core.sprint-mechanics" },
  "perfect-rep:squat": { profileId: "just-lift.squat-tempo-control" },
  "flight:takeoff": { profileId: "core.jump-takeoff" },
  "flight:landing": { profileId: "core.landing-mechanics" },
  "launch:first-step": { profileId: "core.first-step-acceleration" },
  "launch:sprint": { profileId: "core.sprint-mechanics" },
  "react:*": { profileId: "arena.react" },
  "beat-drop:squat": { profileId: "just-lift.squat-tempo-control", rhythm: true },
  "beat-drop:push_up": { profileId: "just-lift.push-up-rhythm-test", rhythm: true },
  "beat-drop:lunge": { profileId: "just-lift.lunge-flow-challenge", rhythm: true },
  "beat-drop:jump": { profileId: "just-lift.explosive-jump-timing", rhythm: true },
  "just-lift:*": { profileId: "by_challenge" },
};

/** Resolve the V2 measurement profile for a challenge id, an Arena option, or a V1 movement id. */
export function resolveMeasurementProfile(input: {
  challengeId?: string | null;
  arenaGame?: string | null;
  arenaOption?: string | null;
  movementId?: string | null;
}): MeasurementProfile | null {
  if (input.challengeId) {
    const p = PROFILE_BY_CHALLENGE.get(input.challengeId);
    if (p) return p;
  }
  if (input.arenaGame) {
    const key = `${input.arenaGame}:${input.arenaOption ?? "*"}`;
    const hit = ARENA_PROFILE_MAP[key] ?? ARENA_PROFILE_MAP[`${input.arenaGame}:*`];
    if (hit && hit.profileId !== "by_challenge") return PROFILES_BY_ID.get(hit.profileId) ?? null;
  }
  if (input.movementId) {
    return MEASUREMENT_PROFILES.find((p) => p.group === "core" && p.legacyMovementId === input.movementId) ?? null;
  }
  return null;
}
