/**
 * Every metric the measurement engine can produce: id, label, base unit and the formula
 * it uses. Profiles list which of these they support; the registry document is built
 * from this catalog. Base units are body lengths (bl) for distance; values switch to
 * metres only when the clip is calibrated.
 */

import type { MeasurementUnit } from "./types";

export interface MetricSpec {
  id: string;
  label: string;
  unit: MeasurementUnit;
  level: "rep" | "attempt";
  method: string;
  /** Views the metric is valid in; omitted = any view. */
  views?: Array<"sagittal" | "frontal" | "oblique">;
  /** Needs an input the clip can't supply (stimulus or beat timestamps, bar tracking). */
  needs?: "stimulus" | "beats" | "bar_detector" | "validated_jump_method";
  /** Changes to metres / m·s⁻¹ when calibrated. */
  scalable?: boolean;
  /** Derived from estimated foot contacts. */
  estimate?: boolean;
}

const s = (spec: MetricSpec) => spec;

export const METRICS = {
  // ── Repetitions (cyclic movements) ──────────────────────────────────────────
  rep_count: s({ id: "rep_count", label: "Repetitions", unit: "count", level: "attempt", method: "Zigzag with hysteresis on the tracked point's height; a rep is top→bottom→top inside one gap-free run." }),
  rep_displacement: s({ id: "rep_displacement", label: "Vertical travel of the tracked point", unit: "bl", level: "rep", scalable: true, method: "Bottom height minus top height of the tracked point (hip or shoulder centre)." }),
  rep_min_joint_angle: s({ id: "rep_min_joint_angle", label: "Smallest joint angle at the bottom", unit: "deg", level: "rep", views: ["sagittal"], method: "Interior angle at the profile's joint (e.g. hip–knee–ankle) in display pixels, minimum over the bottom phase." }),
  thigh_angle_at_bottom_deg: s({ id: "thigh_angle_at_bottom_deg", label: "Thigh angle at the bottom", unit: "deg", level: "rep", views: ["sagittal"], method: "Hip→knee segment angle from horizontal at the deepest joint frame; positive = hip above knee, 0 = thigh parallel to the floor. Uses the thigh closest to horizontal (the front leg in a lunge)." }),
  top_joint_angle_deg: s({ id: "top_joint_angle_deg", label: "Joint angle at the top", unit: "deg", level: "rep", views: ["sagittal"], method: "Interior angle at the profile's joint on the frame where the rep starts (the top)." }),
  body_line_min_deg: s({ id: "body_line_min_deg", label: "Straightest-to-most-bent body line", unit: "deg", level: "rep", views: ["sagittal"], method: "Smallest shoulder–hip–ankle angle during the rep on the better-seen side; 180° is a straight line, smaller means the hips sagged or piked." }),
  rep_rom_deg: s({ id: "rep_rom_deg", label: "Joint range of motion", unit: "deg", level: "rep", views: ["sagittal"], method: "Joint angle at the starting top minus the smallest angle at the bottom." }),
  eccentric_s: s({ id: "eccentric_s", label: "Lowering time", unit: "s", level: "rep", method: "From leaving the top band to entering the bottom band (bands = 10% of the rep's travel)." }),
  bottom_pause_s: s({ id: "bottom_pause_s", label: "Pause at the bottom", unit: "s", level: "rep", method: "Time inside the bottom band (within 10% of travel from the lowest point)." }),
  concentric_s: s({ id: "concentric_s", label: "Rising time", unit: "s", level: "rep", method: "From leaving the bottom band to reaching the top band." }),
  top_pause_s: s({ id: "top_pause_s", label: "Pause at the top before this rep", unit: "s", level: "rep", method: "From the previous rep reaching the top band to this rep leaving it." }),
  rep_duration_s: s({ id: "rep_duration_s", label: "Rep duration", unit: "s", level: "rep", method: "Leaving the top band to returning to it." }),
  mean_concentric_velocity: s({ id: "mean_concentric_velocity", label: "Mean rising speed of the body", unit: "bl_per_s", level: "rep", scalable: true, method: "Vertical travel of the tracked body point during the rising phase ÷ rising time. Body point, not the bar." }),
  peak_concentric_velocity: s({ id: "peak_concentric_velocity", label: "Peak rising speed of the body", unit: "bl_per_s", level: "rep", scalable: true, method: "Largest upward central-difference speed of the smoothed body point during the rising phase." }),
  mean_eccentric_s: s({ id: "mean_eccentric_s", label: "Average lowering time", unit: "s", level: "attempt", method: "Mean of per-rep lowering times." }),
  mean_bottom_pause_s: s({ id: "mean_bottom_pause_s", label: "Average pause at the bottom", unit: "s", level: "attempt", method: "Mean of per-rep bottom pauses." }),
  mean_concentric_s: s({ id: "mean_concentric_s", label: "Average rising time", unit: "s", level: "attempt", method: "Mean of per-rep rising times." }),
  rep_duration_cv_pct: s({ id: "rep_duration_cv_pct", label: "Rep timing consistency (CV)", unit: "percent", level: "attempt", method: "Coefficient of variation of rep durations; lower is steadier." }),
  rep_displacement_cv_pct: s({ id: "rep_displacement_cv_pct", label: "Depth consistency (CV)", unit: "percent", level: "attempt", method: "Coefficient of variation of per-rep vertical travel." }),
  attempt_mean_concentric_velocity: s({ id: "attempt_mean_concentric_velocity", label: "Average rising speed of the body", unit: "bl_per_s", level: "attempt", scalable: true, method: "Mean of per-rep mean rising speeds." }),
  velocity_loss_pct: s({ id: "velocity_loss_pct", label: "Speed change, first to last rep", unit: "percent", level: "attempt", method: "100 × (first − last) ÷ first on mean rising speed; rejected when the first value is missing or near zero." }),
  bar_mean_concentric_velocity: s({ id: "bar_mean_concentric_velocity", label: "Mean bar speed", unit: "m_per_s", level: "attempt", needs: "bar_detector", method: "Needs a validated bar tracker; never inferred from wrists." }),
  cycle_count: s({ id: "cycle_count", label: "Movement cycles", unit: "count", level: "attempt", method: "Same as rep_count, for movements whose exercise isn't specified; not a rep-quality judgement." }),

  // ── Rhythm (needs beat timestamps synced to the video) ───────────────────────
  beat_offset_mean_abs_ms: s({ id: "beat_offset_mean_abs_ms", label: "Average distance from the beat", unit: "ms", level: "attempt", needs: "beats", method: "Mean |rep bottom time − nearest beat time| using beat timestamps on the video's clock." }),
  beat_offset_sd_ms: s({ id: "beat_offset_sd_ms", label: "Beat offset spread", unit: "ms", level: "attempt", needs: "beats", method: "Standard deviation of signed offsets to the nearest beat." }),
  beats_on_time_pct: s({ id: "beats_on_time_pct", label: "Reps on the beat", unit: "percent", level: "attempt", needs: "beats", method: "Share of reps whose bottom is within the tolerance of a beat." }),

  // ── Start and first step ────────────────────────────────────────────────────
  trunk_inclination_at_onset_deg: s({ id: "trunk_inclination_at_onset_deg", label: "Trunk lean at the start", unit: "deg", level: "attempt", views: ["sagittal"], method: "Hip→shoulder angle from vertical at movement onset, positive toward the direction of travel." }),
  shin_angle_at_onset_deg: s({ id: "shin_angle_at_onset_deg", label: "Shin angle at the start", unit: "deg", level: "attempt", views: ["sagittal"], method: "Ankle→knee angle from vertical at onset on the better-seen leg, positive toward travel." }),
  first_step_displacement: s({ id: "first_step_displacement", label: "First step length", unit: "bl", level: "attempt", scalable: true, estimate: true, method: "Horizontal travel of the first foot to move, from lift-off to its next contact; negative means a step backward." }),
  first_step_duration_s: s({ id: "first_step_duration_s", label: "First step time", unit: "s", level: "attempt", estimate: true, method: "From the first foot leaving its start position to its next estimated contact." }),
  hip_displacement_500ms: s({ id: "hip_displacement_500ms", label: "Hip travel in the first 0.5 s", unit: "bl", level: "attempt", scalable: true, method: "Horizontal hip-centre travel between onset and the frame nearest onset + 500 ms." }),
  reaction_time_ms: s({ id: "reaction_time_ms", label: "Reaction time", unit: "ms", level: "attempt", needs: "stimulus", method: "Movement onset minus a verified stimulus timestamp on the video's clock." }),

  // ── Running and walking ─────────────────────────────────────────────────────
  step_count: s({ id: "step_count", label: "Steps", unit: "count", level: "attempt", estimate: true, method: "Estimated foot contacts: foot low and horizontally still for at least two frames." }),
  cadence_steps_per_s: s({ id: "cadence_steps_per_s", label: "Cadence", unit: "steps_per_s", level: "attempt", estimate: true, method: "(contacts − 1) ÷ time from first to last contact start." }),
  step_time_mean_s: s({ id: "step_time_mean_s", label: "Average step time", unit: "s", level: "attempt", estimate: true, method: "Mean interval between consecutive contact starts." }),
  step_time_cv_pct: s({ id: "step_time_cv_pct", label: "Step timing consistency (CV)", unit: "percent", level: "attempt", estimate: true, method: "Coefficient of variation of step times." }),
  contact_time_mean_s: s({ id: "contact_time_mean_s", label: "Average ground contact", unit: "s", level: "attempt", estimate: true, method: "Mean estimated contact duration." }),
  flight_time_mean_s: s({ id: "flight_time_mean_s", label: "Average time between contacts", unit: "s", level: "attempt", estimate: true, method: "Mean gap from one contact's end to the next contact's start." }),
  stride_time_mean_s: s({ id: "stride_time_mean_s", label: "Average stride time", unit: "s", level: "attempt", estimate: true, method: "Mean interval between contacts of the same foot." }),
  arm_leg_coordination_r: s({ id: "arm_leg_coordination_r", label: "Arm–opposite leg coordination", unit: "ratio", level: "attempt", views: ["sagittal"], method: "Pearson correlation of wrist-ahead-of-shoulder with opposite ankle-ahead-of-hip (−1 to 1; 1 = in step)." }),
  hip_horizontal_velocity: s({ id: "hip_horizontal_velocity", label: "Average hip speed", unit: "bl_per_s", level: "attempt", scalable: true, method: "Horizontal hip-centre travel ÷ time between first and last contact start. Fixed camera only." }),
  carry_duration_s: s({ id: "carry_duration_s", label: "Carry time", unit: "s", level: "attempt", estimate: true, method: "First to last estimated contact." }),
  trunk_inclination_median_deg: s({ id: "trunk_inclination_median_deg", label: "Typical trunk lean", unit: "deg", level: "attempt", views: ["sagittal"], method: "Median hip→shoulder angle from vertical over the attempt (absolute)." }),
  trunk_inclination_sd_deg: s({ id: "trunk_inclination_sd_deg", label: "Trunk lean variability", unit: "deg", level: "attempt", views: ["sagittal"], method: "Standard deviation of trunk lean over the attempt." }),
  trunk_lateral_lean_median_deg: s({ id: "trunk_lateral_lean_median_deg", label: "Typical sideways lean", unit: "deg", level: "attempt", views: ["frontal"], method: "Median hip-centre→shoulder-centre angle from vertical in a front view (absolute)." }),

  // ── Jumping and landing ─────────────────────────────────────────────────────
  jump_count: s({ id: "jump_count", label: "Jumps", unit: "count", level: "attempt", method: "Airborne spans: every visible foot above the standing foot level for at least two frames." }),
  countermovement_depth: s({ id: "countermovement_depth", label: "Dip depth", unit: "bl", level: "rep", scalable: true, method: "Lowest hip height before takeoff minus the standing hip height." }),
  countermovement_min_knee_angle_deg: s({ id: "countermovement_min_knee_angle_deg", label: "Knee angle at the bottom of the dip", unit: "deg", level: "rep", views: ["sagittal"], method: "Hip–knee–ankle angle at the dip's lowest hip frame." }),
  countermovement_duration_s: s({ id: "countermovement_duration_s", label: "Dip time", unit: "s", level: "rep", method: "From the hip starting to drop to its lowest point." }),
  propulsion_duration_s: s({ id: "propulsion_duration_s", label: "Push-off time", unit: "s", level: "rep", method: "From the lowest hip point to takeoff." }),
  knee_angle_at_takeoff_deg: s({ id: "knee_angle_at_takeoff_deg", label: "Knee extension at takeoff", unit: "deg", level: "rep", views: ["sagittal"], method: "Hip–knee–ankle angle on the last ground frame." }),
  hip_angle_at_takeoff_deg: s({ id: "hip_angle_at_takeoff_deg", label: "Hip extension at takeoff", unit: "deg", level: "rep", views: ["sagittal"], method: "Shoulder–hip–knee angle on the last ground frame." }),
  flight_time_s: s({ id: "flight_time_s", label: "Time in the air", unit: "s", level: "rep", method: "Landing minus takeoff, each placed midway between the last ground and first air frame (± frame interval)." }),
  jump_height: s({ id: "jump_height", label: "Jump height", unit: "m", level: "attempt", needs: "validated_jump_method", method: "Only from a validated method (force plate, jump mat or validated camera setup). Not estimated from pose." }),
  jump_power: s({ id: "jump_power", label: "Jump power", unit: "ratio", level: "attempt", needs: "validated_jump_method", method: "Only from a validated method. Not estimated from pose." }),
  jump_interval_cv_pct: s({ id: "jump_interval_cv_pct", label: "Jump timing consistency (CV)", unit: "percent", level: "attempt", method: "Coefficient of variation of takeoff-to-takeoff intervals." }),
  peak_knee_flexion_deg: s({ id: "peak_knee_flexion_deg", label: "Deepest knee bend after landing", unit: "deg", level: "attempt", views: ["sagittal"], method: "Smallest hip–knee–ankle angle within 1 s after landing." }),
  time_to_peak_knee_flexion_s: s({ id: "time_to_peak_knee_flexion_s", label: "Time to deepest knee bend", unit: "s", level: "attempt", views: ["sagittal"], method: "Landing to the frame of the smallest knee angle." }),
  knee_flexion_at_contact_deg: s({ id: "knee_flexion_at_contact_deg", label: "Knee bend at touchdown", unit: "deg", level: "attempt", views: ["sagittal"], method: "180° − hip–knee–ankle angle on the first ground frame after landing." }),
  knee_flexion_displacement_deg: s({ id: "knee_flexion_displacement_deg", label: "Extra knee bend after touchdown", unit: "deg", level: "attempt", views: ["sagittal"], method: "Deepest knee flexion within 1 s after landing minus knee flexion at touchdown." }),
  trunk_inclination_at_contact_deg: s({ id: "trunk_inclination_at_contact_deg", label: "Trunk lean at touchdown", unit: "deg", level: "attempt", views: ["sagittal"], method: "Absolute hip→shoulder angle from vertical on the first ground frame after landing." }),
  trunk_flexion_displacement_deg: s({ id: "trunk_flexion_displacement_deg", label: "Extra trunk lean after touchdown", unit: "deg", level: "attempt", views: ["sagittal"], method: "Most trunk lean within 1 s after landing minus trunk lean at touchdown." }),
  knee_medial_max_deg: s({ id: "knee_medial_max_deg", label: "Knee drift inward after landing", unit: "deg", level: "attempt", views: ["frontal"], method: "Signed frontal-plane projection angle: 180° − hip–knee–ankle angle, positive when the knee sits inside the hip–ankle line (toward the body's midline), largest within 1 s after landing, either leg." }),
  knee_fppa_max_deg: s({ id: "knee_fppa_max_deg", label: "Knee in-out angle after landing", unit: "deg", level: "attempt", views: ["frontal"], method: "Frontal-plane projection angle: 180° − hip–knee–ankle angle, largest within 1 s after landing, either leg." }),
  trunk_inclination_max_deg: s({ id: "trunk_inclination_max_deg", label: "Most trunk lean after landing", unit: "deg", level: "attempt", views: ["sagittal"], method: "Largest absolute hip→shoulder angle from vertical within 1 s after landing." }),
  stabilization_time_s: s({ id: "stabilization_time_s", label: "Time to settle", unit: "s", level: "attempt", method: "From landing or stopping until hip speed stays under 0.3 bl/s for 0.4 s." }),

  // ── Direction changes and stopping ──────────────────────────────────────────
  direction_change_count: s({ id: "direction_change_count", label: "Direction changes", unit: "count", level: "attempt", method: "Reversals of horizontal hip speed, each side exceeding 0.5 bl/s." }),
  turn_time_first_s: s({ id: "turn_time_first_s", label: "First turn time", unit: "s", level: "attempt", method: "From hip speed falling below half its approach peak to rising past half its exit peak." }),
  turn_time_mean_s: s({ id: "turn_time_mean_s", label: "Average turn time", unit: "s", level: "attempt", method: "Mean of turn times." }),
  turn_time_cv_pct: s({ id: "turn_time_cv_pct", label: "Turn consistency (CV)", unit: "percent", level: "attempt", method: "Coefficient of variation of turn times." }),
  approach_speed_peak: s({ id: "approach_speed_peak", label: "Top approach speed", unit: "bl_per_s", level: "attempt", scalable: true, method: "Largest smoothed hip speed before the first turn or stop." }),
  deceleration_time_s: s({ id: "deceleration_time_s", label: "Stopping time", unit: "s", level: "attempt", method: "From peak hip speed to the stop (hip speed under 0.25 bl/s for 0.25 s)." }),
  stopping_distance: s({ id: "stopping_distance", label: "Stopping distance", unit: "bl", level: "attempt", scalable: true, method: "Horizontal hip travel from peak speed to the stop." }),
  trunk_inclination_at_stop_deg: s({ id: "trunk_inclination_at_stop_deg", label: "Trunk lean at the stop", unit: "deg", level: "attempt", views: ["sagittal"], method: "Hip→shoulder angle from vertical at the stop, positive toward the approach direction." }),
  knee_angle_at_stop_deg: s({ id: "knee_angle_at_stop_deg", label: "Knee angle at the stop", unit: "deg", level: "attempt", views: ["sagittal"], method: "Hip–knee–ankle angle on the better-seen leg at the stop." }),
} as const satisfies Record<string, MetricSpec>;

export type MetricId = keyof typeof METRICS;

/** Words that must never appear in a metric id: these aren't measurable from pose alone. */
export const NEVER_INFERRED = ["fatigue", "endurance_capacity", "load", "weight", "metabolic", "calorie", "vo2"] as const;
