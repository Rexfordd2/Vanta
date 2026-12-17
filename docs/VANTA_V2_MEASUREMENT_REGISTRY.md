# Vanta V2 measurement registry

<!-- Generated from src/lib/measurement by scripts/generate-measurement-registry.mjs. Do not edit by hand. -->

Schema `vanta.measurement.v2.0`, engine `2.1.6-phase3`, profiles v2.0.0. Behind the `v2MotionCapture` development flag. V1 scoring is unchanged.

## Rules every profile follows

- Numbers come from captured landmarks and their real frame timestamps by fixed formulas. No language model estimates any angle, distance, time or speed.
- Only tracked frames with the whole body in the picture are used. Partial frames are counted and left out.
- Angles and distances are computed in display pixels, so portrait clips aren't stretched. (V1 computes angles on normalized coordinates, which reads a true 45° lean as about 61° on a 9:16 clip.)
- A series is split wherever two frames are more than 2.5× the median frame interval apart. Nothing is smoothed, differentiated or interpolated across a split.
- An event between two frames is placed midway, with ± half their spacing as its timing uncertainty. Durations carry the sum of both ends.
- Without a calibration, distances are in body lengths (bl): the athlete's shoulder→hip→knee→ankle length in the same clip, median over frames. Speeds are in bl/s.
- A metric that can't be measured is recorded as abstained, with a reason, never given a value.
- Never inferred from pose: fatigue, endurance_capacity, load, weight, metabolic, calorie, vo2. No metric id may contain these words.
- Reaction time needs a verified stimulus timestamp on the video's clock. Rhythm needs beat timestamps on the video's clock; a nominal BPM doesn't establish alignment.
- Jump height and power need a validated method (force plate, jump mat or validated camera setup). Flight time is reported instead.
- Bar speed needs a validated bar tracker, and is only listed when requested. It is never inferred from wrists.

## Calibration

| Method | Result | Conditions |
| --- | --- | --- |
| none | uncalibrated | Body-length units. |
| reference_object | calibrated | In the movement plane; at least 40 px on screen. ±2 px relative error recorded. |
| distance_markers | calibrated | At least two, in the movement plane, at least 40 px apart, fitting one straight-line scale within 5%. |
| athlete_height | approximate (±20%) | Side view only. Shoulder→ankle taken as 0.78 × stature. Never a precise distance across perspective or depth. |
| camera_calibration | failed | Not supported in this build. |

## Detector thresholds

Engineering defaults, pending the labeled-clip validation in docs/VANTA_CV_VALIDATION_MATRIX.md.

- Reps: zigzag with a per-profile hysteresis on the tracked point's height; phase bands at 10% of each rep's travel.
- Onset: the hip (five-sample running median) leaves a still hold of 300 ms (at least 3 samples, up to 700 ms where sampling is coarse; still band 3× the hold's median wobble, 0.03–0.1 bl; the hold's halves within 0.03 bl), moves past 0.15 bl (or the band plus 0.05 bl) for 2 more frames, reaches 0.5 bl within 1000 ms and doesn't return within 0.25 bl in 700 ms, so a rise to "set" or a brief tracking jump isn't a start. Measured from the latest still hold before the move and placed after its last still frame. Not timed when the raw hip jumps more than 0.4 bl between frames twice in the 1000 ms around the start (tracking switching between people).
- Foot contacts (estimates): lowest foot point within 0.05 bl of that foot's ground level (90th percentile) and under 0.8 bl/s sideways, for 2+ frames. Needs 25 Hz and a fixed camera.
- Airborne: every visible foot more than 0.04 bl above standing foot level for 2+ frames; standing level taken from the lower foot within ±750 ms, so a low or tilted camera doesn't turn standing into flight; boundaries moved out while the feet are still coming down, to the last frames within 0.015 bl of the ground; halves of one flight split by a hole of up to 300 ms are joined.
- Jump or landing: an airborne span with the takeoff and the touchdown both seen at least 150 ms of flight, and the hip rising at least 0.02 bl above its takeoff and landing heights. Shorter spans count only as running flight time.
- Settled: hip speed under 0.3 bl/s for 400 ms.
- Direction change: horizontal hip speed reverses with each side above 0.5 bl/s; turn time between crossings of 50% of the approach and exit peaks.
- Stop: hip speed under 0.25 bl/s for 250 ms after the peak.
- Velocity loss: 100 × (first − last) ÷ first; rejected when the first value is missing, negative or under 0.05.

## Core movements

### First-step acceleration (`core.first-step-acceleration`)

- Family: acceleration. Challenges: none (core or Arena).
- V1 movement id kept: `first-step-acceleration`. Capture profile: `first-step-acceleration`.
- Camera: sagittal, oblique (best: sagittal). Minimum rate: 24 Hz. Calibration: optional for metres.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Start: Athlete visible and still for at least 0.3 s before moving. End: Clip end, or 1 s after the first step lands.
- Segmentation: Movement onset: the hip leaving a still hold (set position included) and travelling away; first step from estimated foot contacts.
- Inputs: stimulus (optional).
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: No still start; Tracking switching between people around the start; Foot contacts below 25 Hz; Lean angles outside a side view; Distances from an angled camera; Reaction time without a verified stimulus.
- Metrics: `trunk_inclination_at_onset_deg`, `shin_angle_at_onset_deg`, `first_step_displacement`, `first_step_duration_s`, `hip_displacement_500ms`, `reaction_time_ms`.

### Sprint mechanics (`core.sprint-mechanics`)

- Family: sprint. Challenges: none (core or Arena).
- V1 movement id kept: `sprint-mechanics`. Capture profile: `sprint-mechanics`.
- Camera: sagittal (best: sagittal). Minimum rate: 25 Hz. Calibration: optional for metres.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_elbow, side_wrist, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Start: Fixed camera (no panning); whole body in frame. At least three foot contacts in view. End: Athlete leaves the frame or the clip ends.
- Segmentation: Steps from estimated foot contacts (foot low and still).
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: Below 25 Hz; Fewer than three contacts; Wrists hidden (coordination); Tracking gap between first and last contact (speed).
- Metrics: `step_count`, `cadence_steps_per_s`, `step_time_mean_s`, `step_time_cv_pct`, `contact_time_mean_s`, `flight_time_mean_s`, `stride_time_mean_s`, `arm_leg_coordination_r`, `hip_horizontal_velocity`.

### Jump takeoff (`core.jump-takeoff`)

- Family: jump. Challenges: none (core or Arena).
- V1 movement id kept: `basic-jump-takeoff`. Capture profile: `basic-jump-takeoff`.
- Camera: sagittal, oblique, frontal (best: sagittal). Minimum rate: 24 Hz. Calibration: optional for metres.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Start: Standing still with feet on the ground before the dip. End: Landing seen.
- Segmentation: Dip from hip height; takeoff and landing from all visible feet leaving and returning to standing foot level.
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: Jump height and power always (no validated method); Takeoff or landing on a gap; Angles outside a side view.
- Metrics: `jump_count`, `countermovement_depth`, `countermovement_min_knee_angle_deg`, `countermovement_duration_s`, `propulsion_duration_s`, `knee_angle_at_takeoff_deg`, `hip_angle_at_takeoff_deg`, `flight_time_s`, `jump_height`, `jump_power`.

### Landing mechanics (`core.landing-mechanics`)

- Family: landing. Challenges: none (core or Arena).
- V1 movement id kept: `landing-mechanics`. Capture profile: `landing-mechanics`.
- Camera: frontal, sagittal, oblique (best: frontal). Minimum rate: 24 Hz. Calibration: not needed.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Start: Feet visibly off the ground before touchdown. End: Settled (hip speed under 0.3 bl/s for 0.4 s) or clip end.
- Segmentation: Landing from feet returning to ground level; 1 s window after landing.
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: No airborne phase seen; Knee angle outside a side view; Knee in-out angle outside a front view; No settling before clip end.
- Metrics: `knee_flexion_at_contact_deg`, `knee_flexion_displacement_deg`, `peak_knee_flexion_deg`, `time_to_peak_knee_flexion_s`, `trunk_inclination_at_contact_deg`, `trunk_flexion_displacement_deg`, `knee_fppa_max_deg`, `knee_medial_max_deg`, `trunk_inclination_max_deg`, `stabilization_time_s`.

## Just Lift

### Squat Tempo Control (`just-lift.squat-tempo-control`)

- Family: cyclic. Challenges: `just-lift-squat-tempo-control`.
- V1 movement id kept: `landing-mechanics`. Capture profile: `exercise:squat`.
- Camera: sagittal, oblique, frontal (best: sagittal). Minimum rate: 10 Hz. Calibration: optional for metres.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Equipment: barbell, not tracked. Bar speed only when requested, and only with a validated bar tracker.
- Start: Standing tall at the top. End: Standing tall after the last rep.
- Segmentation: Hip-centre height, hysteresis 0.08 bl; phases at 10% bands.
- Tracked point: hip centre; hysteresis 0.08 bl; joint angle hip–knee–ankle.
- Inputs: bar_speed (optional).
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: Fewer than two reps (consistency, velocity loss); Joint angles outside a side view; Bar speed (no validated detector).
- Metrics: `rep_count`, `rep_displacement`, `eccentric_s`, `bottom_pause_s`, `concentric_s`, `top_pause_s`, `rep_duration_s`, `mean_concentric_velocity`, `peak_concentric_velocity`, `mean_eccentric_s`, `mean_bottom_pause_s`, `mean_concentric_s`, `rep_duration_cv_pct`, `rep_displacement_cv_pct`, `attempt_mean_concentric_velocity`, `velocity_loss_pct`, `rep_min_joint_angle`, `rep_rom_deg`, `top_joint_angle_deg`, `thigh_angle_at_bottom_deg`, `bar_mean_concentric_velocity`.

### Push-Up Rhythm Test (`just-lift.push-up-rhythm-test`)

- Family: cyclic. Challenges: `just-lift-push-up-rhythm-test`.
- V1 movement id kept: `landing-mechanics`. Capture profile: `exercise:push_up`.
- Camera: sagittal, frontal (best: sagittal). Minimum rate: 10 Hz. Calibration: optional for metres.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_elbow, side_wrist, side_knee, side_ankle (`side_` = better-seen side).
- Start: Arms straight at the top of the push-up. End: Arms straight after the last rep.
- Segmentation: Shoulder-centre height, hysteresis 0.06 bl; phases at 10% bands. From the front: a three-frame median on the height first.
- Tracked point: shoulder centre; hysteresis 0.06 bl; joint angle shoulder–elbow–wrist.
- Inputs: beats (optional).
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: Rhythm without beat timestamps on the video clock; Fewer than two reps; Joint angles, body line, distances and speeds from the front.
- Metrics: `rep_count`, `rep_displacement`, `eccentric_s`, `bottom_pause_s`, `concentric_s`, `top_pause_s`, `rep_duration_s`, `mean_concentric_velocity`, `peak_concentric_velocity`, `mean_eccentric_s`, `mean_bottom_pause_s`, `mean_concentric_s`, `rep_duration_cv_pct`, `rep_displacement_cv_pct`, `attempt_mean_concentric_velocity`, `velocity_loss_pct`, `rep_min_joint_angle`, `rep_rom_deg`, `top_joint_angle_deg`, `body_line_min_deg`, `beat_offset_mean_abs_ms`, `beat_offset_sd_ms`, `beats_on_time_pct`.

### Lunge Flow Challenge (`just-lift.lunge-flow-challenge`)

- Family: cyclic. Challenges: `just-lift-lunge-flow-challenge`.
- V1 movement id kept: `sprint-mechanics`. Capture profile: `exercise:lunge`.
- Camera: sagittal, oblique, frontal (best: sagittal). Minimum rate: 10 Hz. Calibration: optional for metres.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Start: Standing tall. End: Standing tall after the last rep.
- Segmentation: Hip-centre height, hysteresis 0.08 bl; knee angle on the better-seen leg.
- Tracked point: hip centre; hysteresis 0.08 bl; joint angle hip–knee–ankle.
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: Fewer than two reps; Joint angles outside a side view.
- Metrics: `rep_count`, `rep_displacement`, `eccentric_s`, `bottom_pause_s`, `concentric_s`, `top_pause_s`, `rep_duration_s`, `mean_concentric_velocity`, `peak_concentric_velocity`, `mean_eccentric_s`, `mean_bottom_pause_s`, `mean_concentric_s`, `rep_duration_cv_pct`, `rep_displacement_cv_pct`, `attempt_mean_concentric_velocity`, `velocity_loss_pct`, `rep_min_joint_angle`, `rep_rom_deg`, `top_joint_angle_deg`, `thigh_angle_at_bottom_deg`.

### Explosive Jump Timing (`just-lift.explosive-jump-timing`)

- Family: jump. Challenges: `just-lift-explosive-jump-timing`.
- V1 movement id kept: `basic-jump-takeoff`. Capture profile: `exercise:jump`.
- Camera: sagittal, oblique, frontal (best: sagittal). Minimum rate: 24 Hz. Calibration: optional for metres.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Start: Standing still before the first jump. End: Landing of the last jump.
- Segmentation: Each airborne span is one jump.
- Inputs: beats (optional).
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: Jump height and power always; Rhythm without beat timestamps; Interval consistency with fewer than three jumps.
- Metrics: `jump_count`, `countermovement_depth`, `countermovement_min_knee_angle_deg`, `countermovement_duration_s`, `propulsion_duration_s`, `knee_angle_at_takeoff_deg`, `hip_angle_at_takeoff_deg`, `flight_time_s`, `jump_height`, `jump_power`, `jump_interval_cv_pct`, `beat_offset_mean_abs_ms`, `beat_offset_sd_ms`, `beats_on_time_pct`.

### Athletic Warmup Combo (`just-lift.athletic-warmup-combo`)

- Family: cyclic. Challenges: `just-lift-athletic-warmup-combo`.
- V1 movement id kept: `first-step-acceleration`. Capture profile: `exercise:custom_combo`.
- Camera: sagittal, oblique, frontal (best: oblique). Minimum rate: 15 Hz. Calibration: optional for metres.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Start: Standing tall. End: Clip end.
- Segmentation: Hip-centre height cycles, hysteresis 0.08 bl. The exercise isn't specified, so cycles aren't judged as reps.
- Tracked point: hip centre; hysteresis 0.08 bl.
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: Rep-quality metrics (exercise not specified).
- The exercise isn't specified, so cycles are counted but not judged as reps.
- Metrics: `cycle_count`, `rep_displacement`, `rep_duration_s`, `top_pause_s`, `rep_duration_cv_pct`, `rep_displacement_cv_pct`.

## Apocalyptic Training

### Escape the Collapse (`apoc.escape-the-collapse`)

- Family: acceleration. Challenges: `apoc-escape-the-collapse`.
- V1 movement id kept: `first-step-acceleration`. Capture profile: `exercise:sprint`.
- Camera: sagittal, oblique (best: sagittal). Minimum rate: 24 Hz. Calibration: optional for metres.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Start: Athlete visible and still for at least 0.3 s before moving. End: Clip end.
- Segmentation: Movement onset and first step, as in First-step acceleration.
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: No still start; Foot contacts below 25 Hz.
- Never inferred: physiological fatigue, endurance capacity, load weight, metabolic expenditure.
- Metrics: `trunk_inclination_at_onset_deg`, `shin_angle_at_onset_deg`, `first_step_displacement`, `first_step_duration_s`, `hip_displacement_500ms`.

### Supply Run (`apoc.supply-run`)

- Family: gait. Challenges: `apoc-supply-run`.
- V1 movement id kept: `sprint-mechanics`. Capture profile: `exercise:carry`.
- Camera: sagittal, frontal, oblique (best: sagittal). Minimum rate: 25 Hz. Calibration: not needed.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Equipment: load, not tracked. The carried load is never estimated from pose.
- Start: Fixed camera (no panning); whole body in frame. Carry under way. End: Clip end or athlete leaves the frame.
- Segmentation: Steps from estimated foot contacts.
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: Below 25 Hz; Fewer than three contacts.
- Never inferred: physiological fatigue, endurance capacity, load weight, metabolic expenditure.
- Metrics: `carry_duration_s`, `step_count`, `cadence_steps_per_s`, `step_time_mean_s`, `step_time_cv_pct`.

### Carry the Wounded (`apoc.carry-the-wounded`)

- Family: gait. Challenges: `apoc-carry-the-wounded`.
- V1 movement id kept: `landing-mechanics`. Capture profile: `exercise:loaded_carry`.
- Camera: sagittal, frontal, oblique (best: sagittal). Minimum rate: 25 Hz. Calibration: not needed.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Equipment: load, not tracked. The carried load is never estimated from pose.
- Start: Fixed camera (no panning); whole body in frame. Carry under way. End: Clip end or athlete leaves the frame.
- Segmentation: Steps from estimated foot contacts; posture over all frames.
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: Forward lean outside a side view; Sideways lean outside a front view; Below 25 Hz (steps).
- Never inferred: physiological fatigue, endurance capacity, load weight, metabolic expenditure.
- Metrics: `step_count`, `cadence_steps_per_s`, `step_time_mean_s`, `step_time_cv_pct`, `carry_duration_s`, `trunk_inclination_median_deg`, `trunk_inclination_sd_deg`, `trunk_lateral_lean_median_deg`.

### Outrun the Horde (`apoc.outrun-the-horde`)

- Family: direction_change. Challenges: `apoc-outrun-the-horde`.
- V1 movement id kept: `sprint-mechanics`. Capture profile: `exercise:agility`.
- Camera: frontal, oblique, sagittal (best: oblique). Minimum rate: 24 Hz. Calibration: optional for metres.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Start: Fixed camera (no panning); whole body in frame. End: Clip end.
- Segmentation: Reversals of horizontal hip speed.
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: No turn seen; Fewer than two turns (consistency).
- Never inferred: physiological fatigue, endurance capacity, load weight, metabolic expenditure.
- Metrics: `direction_change_count`, `turn_time_first_s`, `turn_time_mean_s`, `turn_time_cv_pct`, `approach_speed_peak`.

### Shelter Builder (`apoc.shelter-builder`)

- Family: cyclic. Challenges: `apoc-shelter-builder`.
- V1 movement id kept: `landing-mechanics`. Capture profile: `exercise:strength_endurance`.
- Camera: sagittal, oblique, frontal (best: sagittal). Minimum rate: 10 Hz. Calibration: optional for metres.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Start: Standing tall. End: Clip end.
- Segmentation: Hip-centre height cycles; exercise not specified.
- Tracked point: hip centre; hysteresis 0.08 bl.
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: Rep-quality metrics (exercise not specified).
- The exercise isn't specified, so cycles are counted but not judged as reps.
- Never inferred: physiological fatigue, endurance capacity, load weight, metabolic expenditure.
- Metrics: `cycle_count`, `rep_displacement`, `rep_duration_s`, `top_pause_s`, `rep_duration_cv_pct`, `rep_displacement_cv_pct`.

## Athletic Trials

### First Step Explosion (`trial.first-step-explosion`)

- Family: acceleration. Challenges: `trial-first-step-explosion`.
- V1 movement id kept: `first-step-acceleration`. Capture profile: `exercise:sprint`.
- Camera: sagittal, oblique (best: sagittal). Minimum rate: 24 Hz. Calibration: optional for metres.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Start: Athlete visible and still for at least 0.3 s before moving. End: Clip end.
- Segmentation: Movement onset and first step.
- Inputs: stimulus (optional).
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: No still start; Reaction time without a verified stimulus.
- Metrics: `trunk_inclination_at_onset_deg`, `shin_angle_at_onset_deg`, `first_step_displacement`, `first_step_duration_s`, `hip_displacement_500ms`, `reaction_time_ms`.

### Vertical Power (`trial.vertical-power`)

- Family: jump. Challenges: `trial-vertical-power`.
- V1 movement id kept: `basic-jump-takeoff`. Capture profile: `exercise:jump`.
- Camera: sagittal, oblique, frontal (best: sagittal). Minimum rate: 24 Hz. Calibration: optional for metres.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Start: Standing still before the dip. End: Landing seen.
- Segmentation: Each airborne span is one jump.
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: Jump height and power: only from a validated method (force plate, jump mat, validated camera).
- Metrics: `jump_count`, `countermovement_depth`, `countermovement_min_knee_angle_deg`, `countermovement_duration_s`, `propulsion_duration_s`, `knee_angle_at_takeoff_deg`, `hip_angle_at_takeoff_deg`, `flight_time_s`, `jump_height`, `jump_power`.

### Deceleration Control (`trial.deceleration-control`)

- Family: deceleration. Challenges: `trial-deceleration-control`.
- V1 movement id kept: `landing-mechanics`. Capture profile: `exercise:deceleration`.
- Camera: sagittal, oblique, frontal (best: sagittal). Minimum rate: 24 Hz. Calibration: optional for metres.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Start: Fixed camera (no panning); whole body in frame. Approach visible. End: Settled after the stop, or clip end.
- Segmentation: Peak horizontal hip speed, then the stop.
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: No stop seen; Angles outside a side view.
- Metrics: `approach_speed_peak`, `deceleration_time_s`, `stopping_distance`, `trunk_inclination_at_stop_deg`, `knee_angle_at_stop_deg`, `stabilization_time_s`.

### Reactive Agility (`trial.reactive-agility`)

- Family: direction_change. Challenges: `trial-reactive-agility`.
- V1 movement id kept: `sprint-mechanics`. Capture profile: `exercise:agility`.
- Camera: frontal, oblique, sagittal (best: frontal). Minimum rate: 24 Hz. Calibration: optional for metres.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Start: Athlete visible and still for at least 0.3 s before moving. A verified stimulus timestamp for reaction time. End: Clip end.
- Segmentation: Onset and reversals of horizontal hip speed.
- Inputs: stimulus (needed).
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: Reaction time without a verified stimulus timestamp; turn times are still reported, never called reaction time.
- Metrics: `direction_change_count`, `turn_time_first_s`, `turn_time_mean_s`, `turn_time_cv_pct`, `approach_speed_peak`, `reaction_time_ms`.

### Strength-Endurance (`trial.strength-endurance`)

- Family: cyclic. Challenges: `trial-strength-endurance`.
- V1 movement id kept: `landing-mechanics`. Capture profile: `exercise:strength_endurance`.
- Camera: sagittal, oblique, frontal (best: sagittal). Minimum rate: 10 Hz. Calibration: optional for metres.
- Landmarks: left_shoulder, right_shoulder, left_hip, right_hip, side_hip, side_knee, side_ankle, side_heel, side_foot_index (`side_` = better-seen side).
- Start: Standing tall. End: Clip end.
- Segmentation: Hip-centre height cycles; exercise not specified.
- Tracked point: hip centre; hysteresis 0.08 bl.
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: Rep-quality metrics (exercise not specified).
- The exercise isn't specified, so cycles are counted but not judged as reps.
- Never inferred: physiological fatigue, endurance capacity, load weight, metabolic expenditure.
- Metrics: `cycle_count`, `rep_displacement`, `rep_duration_s`, `top_pause_s`, `rep_duration_cv_pct`, `rep_displacement_cv_pct`.

## Arena

### React (device clock) (`arena.react`)

- Family: device_clock. Challenges: none (core or Arena).
- V1 movement id kept: none. Capture profile: `arena:react`.
- Camera: not camera-based. Minimum rate: 0 Hz. Calibration: not needed.
- Start: Timed by the device clock in the React game. End: Median of valid rounds, by the device clock.
- Segmentation: None: React keeps its device-clock timing. Video is never used to time it.
- Confidence: at least 10 whole-body frames; per-metric confidence is the share of needed observations present and visible.
- Abstains when: All camera metrics (not camera-based).
- Metrics: none from video.

## Arena mapping

| Game option | Profile | Notes |
| --- | --- | --- |
| `perfect-rep:landing-mechanics` | `core.landing-mechanics` |  |
| `perfect-rep:basic-jump-takeoff` | `core.jump-takeoff` |  |
| `perfect-rep:first-step-acceleration` | `core.first-step-acceleration` |  |
| `perfect-rep:sprint-mechanics` | `core.sprint-mechanics` |  |
| `perfect-rep:squat` | `just-lift.squat-tempo-control` |  |
| `flight:takeoff` | `core.jump-takeoff` |  |
| `flight:landing` | `core.landing-mechanics` |  |
| `launch:first-step` | `core.first-step-acceleration` |  |
| `launch:sprint` | `core.sprint-mechanics` |  |
| `react:*` | `arena.react` | Device clock kept; video never times React. |
| `beat-drop:squat` | `just-lift.squat-tempo-control` | Rhythm needs beat timestamps synced to the video. |
| `beat-drop:push_up` | `just-lift.push-up-rhythm-test` | Rhythm needs beat timestamps synced to the video. |
| `beat-drop:lunge` | `just-lift.lunge-flow-challenge` | Rhythm needs beat timestamps synced to the video. |
| `beat-drop:jump` | `just-lift.explosive-jump-timing` | Rhythm needs beat timestamps synced to the video. |
| `just-lift:*` | per challenge | Each Just Lift challenge uses its own profile. |

## Metric catalog

| Id | Label | Base unit | Level | Formula | Notes |
| --- | --- | --- | --- | --- | --- |
| `rep_count` | Repetitions | count | attempt | Zigzag with hysteresis on the tracked point's height; a rep is top→bottom→top inside one gap-free run. |  |
| `rep_displacement` | Vertical travel of the tracked point | bl | rep | Bottom height minus top height of the tracked point (hip or shoulder centre). | metres when calibrated |
| `rep_min_joint_angle` | Smallest joint angle at the bottom | deg | rep | Interior angle at the profile's joint (e.g. hip–knee–ankle) in display pixels, minimum over the bottom phase. | sagittal view |
| `thigh_angle_at_bottom_deg` | Thigh angle at the bottom | deg | rep | Hip→knee segment angle from horizontal at the deepest joint frame; positive = hip above knee, 0 = thigh parallel to the floor. Uses the thigh closest to horizontal (the front leg in a lunge). | sagittal view |
| `top_joint_angle_deg` | Joint angle at the top | deg | rep | Interior angle at the profile's joint on the frame where the rep starts (the top). | sagittal view |
| `body_line_min_deg` | Straightest-to-most-bent body line | deg | rep | Smallest shoulder–hip–ankle angle during the rep on the better-seen side; 180° is a straight line, smaller means the hips sagged or piked. | sagittal view |
| `rep_rom_deg` | Joint range of motion | deg | rep | Joint angle at the starting top minus the smallest angle at the bottom. | sagittal view |
| `eccentric_s` | Lowering time | s | rep | From leaving the top band to entering the bottom band (bands = 10% of the rep's travel). |  |
| `bottom_pause_s` | Pause at the bottom | s | rep | Time inside the bottom band (within 10% of travel from the lowest point). |  |
| `concentric_s` | Rising time | s | rep | From leaving the bottom band to reaching the top band. |  |
| `top_pause_s` | Pause at the top before this rep | s | rep | From the previous rep reaching the top band to this rep leaving it. |  |
| `rep_duration_s` | Rep duration | s | rep | Leaving the top band to returning to it. |  |
| `mean_concentric_velocity` | Mean rising speed of the body | bl_per_s | rep | Vertical travel of the tracked body point during the rising phase ÷ rising time. Body point, not the bar. | metres when calibrated |
| `peak_concentric_velocity` | Peak rising speed of the body | bl_per_s | rep | Largest upward central-difference speed of the smoothed body point during the rising phase. | metres when calibrated |
| `mean_eccentric_s` | Average lowering time | s | attempt | Mean of per-rep lowering times. |  |
| `mean_bottom_pause_s` | Average pause at the bottom | s | attempt | Mean of per-rep bottom pauses. |  |
| `mean_concentric_s` | Average rising time | s | attempt | Mean of per-rep rising times. |  |
| `rep_duration_cv_pct` | Rep timing consistency (CV) | percent | attempt | Coefficient of variation of rep durations; lower is steadier. |  |
| `rep_displacement_cv_pct` | Depth consistency (CV) | percent | attempt | Coefficient of variation of per-rep vertical travel. |  |
| `attempt_mean_concentric_velocity` | Average rising speed of the body | bl_per_s | attempt | Mean of per-rep mean rising speeds. | metres when calibrated |
| `velocity_loss_pct` | Speed change, first to last rep | percent | attempt | 100 × (first − last) ÷ first on mean rising speed; rejected when the first value is missing or near zero. |  |
| `bar_mean_concentric_velocity` | Mean bar speed | m_per_s | attempt | Needs a validated bar tracker; never inferred from wrists. | needs bar detector |
| `cycle_count` | Movement cycles | count | attempt | Same as rep_count, for movements whose exercise isn't specified; not a rep-quality judgement. |  |
| `beat_offset_mean_abs_ms` | Average distance from the beat | ms | attempt | Mean \|rep bottom time − nearest beat time\| using beat timestamps on the video's clock. | needs beats |
| `beat_offset_sd_ms` | Beat offset spread | ms | attempt | Standard deviation of signed offsets to the nearest beat. | needs beats |
| `beats_on_time_pct` | Reps on the beat | percent | attempt | Share of reps whose bottom is within the tolerance of a beat. | needs beats |
| `trunk_inclination_at_onset_deg` | Trunk lean at the start | deg | attempt | Hip→shoulder angle from vertical at movement onset, positive toward the direction of travel. | sagittal view |
| `shin_angle_at_onset_deg` | Shin angle at the start | deg | attempt | Ankle→knee angle from vertical at onset on the better-seen leg, positive toward travel. | sagittal view |
| `first_step_displacement` | First step length | bl | attempt | Horizontal travel of the first foot to move, from lift-off to its next contact; negative means a step backward. | metres when calibrated; estimate |
| `first_step_duration_s` | First step time | s | attempt | From the first foot leaving its start position to its next estimated contact. | estimate |
| `hip_displacement_500ms` | Hip travel in the first 0.5 s | bl | attempt | Horizontal hip-centre travel between onset and the frame nearest onset + 500 ms. | metres when calibrated |
| `reaction_time_ms` | Reaction time | ms | attempt | Movement onset minus a verified stimulus timestamp on the video's clock. | needs stimulus |
| `step_count` | Steps | count | attempt | Estimated foot contacts: foot low and horizontally still for at least two frames. | estimate |
| `cadence_steps_per_s` | Cadence | steps_per_s | attempt | (contacts − 1) ÷ time from first to last contact start. | estimate |
| `step_time_mean_s` | Average step time | s | attempt | Mean interval between consecutive contact starts. | estimate |
| `step_time_cv_pct` | Step timing consistency (CV) | percent | attempt | Coefficient of variation of step times. | estimate |
| `contact_time_mean_s` | Average ground contact | s | attempt | Mean estimated contact duration. | estimate |
| `flight_time_mean_s` | Average time between contacts | s | attempt | Mean gap from one contact's end to the next contact's start. | estimate |
| `stride_time_mean_s` | Average stride time | s | attempt | Mean interval between contacts of the same foot. | estimate |
| `arm_leg_coordination_r` | Arm–opposite leg coordination | ratio | attempt | Pearson correlation of wrist-ahead-of-shoulder with opposite ankle-ahead-of-hip (−1 to 1; 1 = in step). | sagittal view |
| `hip_horizontal_velocity` | Average hip speed | bl_per_s | attempt | Horizontal hip-centre travel ÷ time between first and last contact start. Fixed camera only. | metres when calibrated |
| `carry_duration_s` | Carry time | s | attempt | First to last estimated contact. | estimate |
| `trunk_inclination_median_deg` | Typical trunk lean | deg | attempt | Median hip→shoulder angle from vertical over the attempt (absolute). | sagittal view |
| `trunk_inclination_sd_deg` | Trunk lean variability | deg | attempt | Standard deviation of trunk lean over the attempt. | sagittal view |
| `trunk_lateral_lean_median_deg` | Typical sideways lean | deg | attempt | Median hip-centre→shoulder-centre angle from vertical in a front view (absolute). | frontal view |
| `jump_count` | Jumps | count | attempt | Airborne spans: every visible foot above the standing foot level for at least two frames. |  |
| `countermovement_depth` | Dip depth | bl | rep | Lowest hip height before takeoff minus the standing hip height. | metres when calibrated |
| `countermovement_min_knee_angle_deg` | Knee angle at the bottom of the dip | deg | rep | Hip–knee–ankle angle at the dip's lowest hip frame. | sagittal view |
| `countermovement_duration_s` | Dip time | s | rep | From the hip starting to drop to its lowest point. |  |
| `propulsion_duration_s` | Push-off time | s | rep | From the lowest hip point to takeoff. |  |
| `knee_angle_at_takeoff_deg` | Knee extension at takeoff | deg | rep | Hip–knee–ankle angle on the last ground frame. | sagittal view |
| `hip_angle_at_takeoff_deg` | Hip extension at takeoff | deg | rep | Shoulder–hip–knee angle on the last ground frame. | sagittal view |
| `flight_time_s` | Time in the air | s | rep | Landing minus takeoff, each placed midway between the last ground and first air frame (± frame interval). |  |
| `jump_height` | Jump height | m | attempt | Only from a validated method (force plate, jump mat or validated camera setup). Not estimated from pose. | needs validated jump method |
| `jump_power` | Jump power | ratio | attempt | Only from a validated method. Not estimated from pose. | needs validated jump method |
| `jump_interval_cv_pct` | Jump timing consistency (CV) | percent | attempt | Coefficient of variation of takeoff-to-takeoff intervals. |  |
| `peak_knee_flexion_deg` | Deepest knee bend after landing | deg | attempt | Smallest hip–knee–ankle angle within 1 s after landing. | sagittal view |
| `time_to_peak_knee_flexion_s` | Time to deepest knee bend | s | attempt | Landing to the frame of the smallest knee angle. | sagittal view |
| `knee_flexion_at_contact_deg` | Knee bend at touchdown | deg | attempt | 180° − hip–knee–ankle angle on the first ground frame after landing. | sagittal view |
| `knee_flexion_displacement_deg` | Extra knee bend after touchdown | deg | attempt | Deepest knee flexion within 1 s after landing minus knee flexion at touchdown. | sagittal view |
| `trunk_inclination_at_contact_deg` | Trunk lean at touchdown | deg | attempt | Absolute hip→shoulder angle from vertical on the first ground frame after landing. | sagittal view |
| `trunk_flexion_displacement_deg` | Extra trunk lean after touchdown | deg | attempt | Most trunk lean within 1 s after landing minus trunk lean at touchdown. | sagittal view |
| `knee_medial_max_deg` | Knee drift inward after landing | deg | attempt | Signed frontal-plane projection angle: 180° − hip–knee–ankle angle, positive when the knee sits inside the hip–ankle line (toward the body's midline), largest within 1 s after landing, either leg. | frontal view |
| `knee_fppa_max_deg` | Knee in-out angle after landing | deg | attempt | Frontal-plane projection angle: 180° − hip–knee–ankle angle, largest within 1 s after landing, either leg. | frontal view |
| `trunk_inclination_max_deg` | Most trunk lean after landing | deg | attempt | Largest absolute hip→shoulder angle from vertical within 1 s after landing. | sagittal view |
| `stabilization_time_s` | Time to settle | s | attempt | From landing or stopping until hip speed stays under 0.3 bl/s for 0.4 s. |  |
| `direction_change_count` | Direction changes | count | attempt | Reversals of horizontal hip speed, each side exceeding 0.5 bl/s. |  |
| `turn_time_first_s` | First turn time | s | attempt | From hip speed falling below half its approach peak to rising past half its exit peak. |  |
| `turn_time_mean_s` | Average turn time | s | attempt | Mean of turn times. |  |
| `turn_time_cv_pct` | Turn consistency (CV) | percent | attempt | Coefficient of variation of turn times. |  |
| `approach_speed_peak` | Top approach speed | bl_per_s | attempt | Largest smoothed hip speed before the first turn or stop. | metres when calibrated |
| `deceleration_time_s` | Stopping time | s | attempt | From peak hip speed to the stop (hip speed under 0.25 bl/s for 0.25 s). |  |
| `stopping_distance` | Stopping distance | bl | attempt | Horizontal hip travel from peak speed to the stop. | metres when calibrated |
| `trunk_inclination_at_stop_deg` | Trunk lean at the stop | deg | attempt | Hip→shoulder angle from vertical at the stop, positive toward the approach direction. | sagittal view |
| `knee_angle_at_stop_deg` | Knee angle at the stop | deg | attempt | Hip–knee–ankle angle on the better-seen leg at the stop. | sagittal view |
