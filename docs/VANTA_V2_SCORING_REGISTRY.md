# Vanta V2 scoring registry

_Generated from `src/lib/scoring-v2` by `scripts/generate-scoring-registry.mjs`. Don't edit by hand._

Scoring version `vanta.scoring.v2.0`, profile version `2.0.0`. Every V2 score records both, plus the measurement schema, engine and profile it was computed from. Arena keeps V2 results in their own comparable group because the scoring version is part of the comparable key.

## Rules

- A criterion is scored only when its measurement exists at the required confidence, view and frame rate. An unavailable measurement is excluded, never counted as a failed criterion.
- A criterion fails only when the measured fault is larger than its tolerance. The tolerance is the larger of the criterion's stated tolerance and the measurement's own ± limit. Values inside the tolerance are flagged as within measurement error and aren't called strengths.
- Rep-level criteria score the percentage of reps that meet the rule; attempt-level criteria score 0 or 100.
- Objective and overall scores (0–100) are weighted means of the criteria that could be measured.
- If every criterion in an essential group is unavailable, the grade is withheld and the athlete is told what to record differently.
- Confidence (0–100) is reported separately: mean landmark confidence of the scored criteria × (0.5 + 0.5 × share of graded weight measured), × 0.9 when the camera view is unknown. For a movement with measurements only, the same formula uses the reported measurements. High ≥ 75, medium ≥ 50, low below. A low-confidence grade goes to coach review and isn't ranked in Arena until reviewed.
- Coaching: up to 2 strengths, 1 primary correction (highest evidence quality, then weight, then lowest score), 1 next action. When the footage can't support a correction, the next action says what to record.
- Movements without published, video-measurable criteria report measurements and benchmarks with no technique grade (`measurements_only`).
- No injury-risk, medical or physiological claims, and no speed, strength, power, reaction or endurance values unless a validated method measured them.

## Frozen game rules

These are mechanics of Vanta's games, not claims about technique.

- Consistency: share of reps within ±15% of the athlete's own median rep duration; needs 3 reps.
- Tempo: a phase meets the athlete's target within ±20% (or the frame-timing limit if larger). No target, no tempo score.
- Rhythm: share of reps whose bottom is within ±100 ms of a beat. Needs beat times on the video's clock.
- Velocity: unavailable until a validated bar tracker exists.

## Mode results

| Mode | What the result shows |
| --- | --- |
| Core | Score, confidence, biggest mechanical leak, primary cue, next action |
| Just Lift | Technique, tempo, rhythm and consistency as separate scores; velocity shown as not measured |
| Apocalyptic Training | Mission completion and difficulty objectives from the game, movement quality, consistency; labelled as game mechanics |
| Athletic Trials | Protocol benchmarks (estimates flagged by frame rate) and a technique score only where one exists |
| Vanta Trials | Improvement on the assigned correction: improved, no change within measurement error, regressed, or not measured |
| Arena: Perfect Rep | Ranked on the V2 technique score; low-confidence results wait for coach review |
| Arena: Flight | Ranked only on jump height from a connected jump mat or force plate; takeoff and landing technique shown separately |
| Arena: Launch | Ranked only on official time from connected timing gates; acceleration mechanics shown separately |
| Arena: React | Device-clock timing and false-start rule passed through unchanged |
| Arena: Beat Drop | Ranked on rhythm only |
| Arena: Just Lift | Ranked on the objective the player chose |

## Core movements

### First-Step Acceleration (`core.first-step-acceleration` v2.0.0)

| Criterion | What it checks | Measurement | Rule | Weight | Needs | Evidence | Sources |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `first_step.trunk_lean` | Trunk leans toward the direction of travel at the start | `trunk_inclination_at_onset_deg` (attempt) | ≥ 0° (fault only below -5°) | 2 | 60% | research | [nagahara-2014](VANTA_V2_EVIDENCE_INDEX.md#nagahara-2014), [pose-knee-2025](VANTA_V2_EVIDENCE_INDEX.md#pose-knee-2025), [pose-angles-2024](VANTA_V2_EVIDENCE_INDEX.md#pose-angles-2024) |
| `first_step.shin_angle` | Shin angles toward the direction of travel at the start | `shin_angle_at_onset_deg` (attempt) | ≥ 0° (fault only below -5°) | 1 | 60% | research | [nagahara-2014](VANTA_V2_EVIDENCE_INDEX.md#nagahara-2014), [pose-knee-2025](VANTA_V2_EVIDENCE_INDEX.md#pose-knee-2025), [pose-angles-2024](VANTA_V2_EVIDENCE_INDEX.md#pose-angles-2024) |

- Graded on: technique.
- Grade withheld unless one of these is measured: `first_step.trunk_lean`.
- Reported without a grade: First step time (estimate below 120 Hz), First step length, Hip travel in the first 0.5 s, Reaction time.
- Not graded: First-step speed: reported as measurements, not graded.
- `first_step.trunk_lean`: Direction only. Sprint studies describe a forward lean at the start but don't give a correct angle, so only leaning back past the tolerance is a fault.
- `first_step.shin_angle`: Direction only, side view. No validated optimal shin angle exists.

### Sprint Mechanics (`core.sprint-mechanics` v2.0.0)

- Graded on: nothing (measurements only).
- Reported without a grade: Steps, Cadence (estimate below 120 Hz), Average step time (estimate below 120 Hz), Average ground contact (estimate below 120 Hz), Average time between contacts (estimate below 120 Hz), Average hip speed.
- Not graded: Sprint technique: published sprint studies describe elite athletes at 200+ Hz without pass/fail values, so Vanta reports the measurements without a grade.

### Jump Takeoff (`core.jump-takeoff` v2.0.0)

- Graded on: nothing (measurements only).
- Reported without a grade: Jumps, Time in the air (estimate below 240 Hz), Dip depth, Knee extension at takeoff, Hip extension at takeoff, Jump height.
- Not graded: Jump takeoff technique: no validated takeoff criteria from phone video; jump height needs a validated method.

### Landing Mechanics (`core.landing-mechanics` v2.0.0)

| Criterion | What it checks | Measurement | Rule | Weight | Needs | Evidence | Sources |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `landing.knee_flexion_displacement` | Knees keep bending after touchdown | `knee_flexion_displacement_deg` (attempt) | ≥ 45° (fault only below 35°) | 2 | 60% | validated tool | [less-sheet](VANTA_V2_EVIDENCE_INDEX.md#less-sheet), [padua-2009](VANTA_V2_EVIDENCE_INDEX.md#padua-2009), [onate-2010](VANTA_V2_EVIDENCE_INDEX.md#onate-2010), [pose-knee-2025](VANTA_V2_EVIDENCE_INDEX.md#pose-knee-2025), [pose-angles-2024](VANTA_V2_EVIDENCE_INDEX.md#pose-angles-2024) |
| `landing.knee_medial` | Knees stay in line with the hips and ankles | `knee_medial_max_deg` (attempt) | ≤ 0° (fault only above 10°) | 2 | 60% | validated tool | [less-sheet](VANTA_V2_EVIDENCE_INDEX.md#less-sheet), [padua-2009](VANTA_V2_EVIDENCE_INDEX.md#padua-2009), [pose-knee-2025](VANTA_V2_EVIDENCE_INDEX.md#pose-knee-2025), [pose-angles-2024](VANTA_V2_EVIDENCE_INDEX.md#pose-angles-2024) |
| `landing.knee_flexion_at_contact` | Knees already bent at touchdown | `knee_flexion_at_contact_deg` (attempt) | ≥ 30° (fault only below 20°) | 1 | 60%, ≥ 30 Hz | validated tool | [less-sheet](VANTA_V2_EVIDENCE_INDEX.md#less-sheet), [onate-2010](VANTA_V2_EVIDENCE_INDEX.md#onate-2010), [pose-knee-2025](VANTA_V2_EVIDENCE_INDEX.md#pose-knee-2025), [pose-angles-2024](VANTA_V2_EVIDENCE_INDEX.md#pose-angles-2024) |
| `landing.trunk_flexion_displacement` | Chest leans further forward after touchdown | `trunk_flexion_displacement_deg` (attempt) | ≥ 0° (fault only below -5°) | 1 | 60% | validated tool | [less-sheet](VANTA_V2_EVIDENCE_INDEX.md#less-sheet), [pose-knee-2025](VANTA_V2_EVIDENCE_INDEX.md#pose-knee-2025), [pose-angles-2024](VANTA_V2_EVIDENCE_INDEX.md#pose-angles-2024) |

- Graded on: technique.
- Grade withheld unless one of these is measured: `landing.knee_flexion_displacement` or `landing.knee_medial`.
- Reported without a grade: Deepest knee bend, Time to settle.
- Not graded: Injury risk: LESS did not predict ACL injury (Smith et al.), so no risk is inferred.
- Not graded: Time to settle: reported only.
- `landing.knee_flexion_displacement`: LESS item 4 (> 45°), read from a side view. 2D knee angles carry roughly 10° of error. Not applied when a coach has set a limited knee range for the athlete.
- `landing.knee_medial`: LESS item 15 (medial knee displacement), read from a front view. Measured as a 2D projection angle, so camera height and foot turn-out affect it.
- `landing.knee_flexion_at_contact`: LESS item 1 (> 30°). Onate et al. found poor agreement for this item, and the contact frame is only as precise as the frame rate, so it carries a low weight.
- `landing.trunk_flexion_displacement`: LESS item 6 (trunk flexion displacement), side view. LESS scores direction only, so any forward lean beyond the tolerance meets it.

## Just Lift

### Squat Tempo Control (`just-lift.squat-tempo-control` v2.0.0)

| Criterion | What it checks | Measurement | Rule | Weight | Needs | Evidence | Sources |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `squat.depth` | Squat depth reaches the target | `thigh_angle_at_bottom_deg` (rep) | ≤ 0° or the athlete's target (fault only above 5°) | 2 | 60% | guideline | [myer-2014-bsa](VANTA_V2_EVIDENCE_INDEX.md#myer-2014-bsa), [pose-knee-2025](VANTA_V2_EVIDENCE_INDEX.md#pose-knee-2025), [pose-angles-2024](VANTA_V2_EVIDENCE_INDEX.md#pose-angles-2024) |
| `squat.tempo_eccentric` | Lowering time matches the target | `eccentric_s` (rep) | within ±20% of the athlete's `eccentric_s` target | 1 | 60% | athlete target | [wilk-2021-tempo](VANTA_V2_EVIDENCE_INDEX.md#wilk-2021-tempo) |
| `squat.tempo_bottom_pause` | Bottom pause matches the target | `bottom_pause_s` (rep) | within ±20% of the athlete's `bottom_pause_s` target | 1 | 60% | athlete target | [wilk-2021-tempo](VANTA_V2_EVIDENCE_INDEX.md#wilk-2021-tempo) |
| `squat.tempo_concentric` | Rising time matches the target | `concentric_s` (rep) | within ±20% of the athlete's `concentric_s` target | 1 | 60% | athlete target | [wilk-2021-tempo](VANTA_V2_EVIDENCE_INDEX.md#wilk-2021-tempo) |
| `squat.on_beat` | Reps land on the beat | `beats_on_time_pct` (attempt) | score = % of reps on the beat | 1 | 60% | game rule | [repp-su-2013](VANTA_V2_EVIDENCE_INDEX.md#repp-su-2013) |
| `squat.consistency` | Reps take a steady amount of time | `rep_duration_s` (rep) | % of reps within ±15% of own median (≥ 3 reps) | 1 | 60% | game rule | game rule |

- Graded on: technique.
- Grade withheld unless one of these is measured: `squat.depth`.
- Reported without a grade: Repetitions, Average lowering time, Average rising time, Rep timing consistency (CV).
- Not graded: Velocity: needs a validated bar tracker; the body's rising speed isn't bar speed.
- `squat.depth`: Back Squat Assessment depth item (proposed, not validated). An athlete or coach can set a different depth target; it's measured from a side view only. Use the athlete's own depth target when a coach has limited their range.
- `squat.tempo_eccentric`: No single tempo is best; the target comes from the athlete or coach. Timing is only as precise as the frame interval.
- `squat.tempo_bottom_pause`: No single tempo is best; the target comes from the athlete or coach. Timing is only as precise as the frame interval.
- `squat.tempo_concentric`: No single tempo is best; the target comes from the athlete or coach. Timing is only as precise as the frame interval.
- `squat.on_beat`: Needs beat times on the video's clock. The beat window is a game rule; people naturally move slightly ahead of a beat.
- `squat.consistency`: A Vanta game rule (±15% of your own median rep), not a technique standard.

### Push-Up Rhythm Test (`just-lift.push-up-rhythm-test` v2.0.0)

| Criterion | What it checks | Measurement | Rule | Weight | Needs | Evidence | Sources |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `push_up.elbow_depth` | Elbows bend to 90° or deeper | `rep_min_joint_angle` (rep) | ≤ 90° (fault only above 100°) | 2 | 60% | guideline | [fitnessgram-pushup](VANTA_V2_EVIDENCE_INDEX.md#fitnessgram-pushup), [csep-pushup](VANTA_V2_EVIDENCE_INDEX.md#csep-pushup), [pose-knee-2025](VANTA_V2_EVIDENCE_INDEX.md#pose-knee-2025), [pose-angles-2024](VANTA_V2_EVIDENCE_INDEX.md#pose-angles-2024) |
| `push_up.lockout` | Arms straight at the top | `top_joint_angle_deg` (rep) | ≥ 180° (fault only below 165°) | 1 | 60% | guideline | [csep-pushup](VANTA_V2_EVIDENCE_INDEX.md#csep-pushup), [fitnessgram-pushup](VANTA_V2_EVIDENCE_INDEX.md#fitnessgram-pushup), [pose-knee-2025](VANTA_V2_EVIDENCE_INDEX.md#pose-knee-2025), [pose-angles-2024](VANTA_V2_EVIDENCE_INDEX.md#pose-angles-2024) |
| `push_up.body_line` | Body stays in a straight line | `body_line_min_deg` (rep) | ≥ 180° (fault only below 165°) | 2 | 60% | guideline | [csep-pushup](VANTA_V2_EVIDENCE_INDEX.md#csep-pushup), [fitnessgram-pushup](VANTA_V2_EVIDENCE_INDEX.md#fitnessgram-pushup), [pose-knee-2025](VANTA_V2_EVIDENCE_INDEX.md#pose-knee-2025), [pose-angles-2024](VANTA_V2_EVIDENCE_INDEX.md#pose-angles-2024) |
| `push_up.on_beat` | Reps land on the beat | `beats_on_time_pct` (attempt) | score = % of reps on the beat | 1 | 60% | game rule | [repp-su-2013](VANTA_V2_EVIDENCE_INDEX.md#repp-su-2013) |
| `push_up.consistency` | Reps take a steady amount of time | `rep_duration_s` (rep) | % of reps within ±15% of own median (≥ 3 reps) | 1 | 60% | game rule | game rule |

- Graded on: technique.
- Grade withheld unless one of these is measured: `push_up.elbow_depth`.
- Reported without a grade: Repetitions, Average lowering time, Average rising time, Rep timing consistency (CV).
- Not graded: Velocity: needs a validated bar tracker; the body's rising speed isn't bar speed.
- `push_up.elbow_depth`: FitnessGram 90° rule, side view. Elbow angle is read from shoulder, elbow and wrist.
- `push_up.lockout`: Full extension per CSEP and FitnessGram. Tolerance is 15° because elbows rarely read a full 180° in 2D.
- `push_up.body_line`: Rigid trunk rule from CSEP and FitnessGram, side view.
- `push_up.on_beat`: Needs beat times on the video's clock. The beat window is a game rule; people naturally move slightly ahead of a beat.
- `push_up.consistency`: A Vanta game rule (±15% of your own median rep), not a technique standard.

### Lunge Flow Challenge (`just-lift.lunge-flow-challenge` v2.0.0)

| Criterion | What it checks | Measurement | Rule | Weight | Needs | Evidence | Sources |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `lunge.on_beat` | Reps land on the beat | `beats_on_time_pct` (attempt) | score = % of reps on the beat | 1 | 60% | game rule | [repp-su-2013](VANTA_V2_EVIDENCE_INDEX.md#repp-su-2013) |
| `lunge.consistency` | Reps take a steady amount of time | `rep_duration_s` (rep) | % of reps within ±15% of own median (≥ 3 reps) | 1 | 60% | game rule | game rule |

- Graded on: nothing (measurements only).
- Reported without a grade: Repetitions, Average lowering time, Average rising time, Rep timing consistency (CV), Front thigh angle at the bottom.
- Not graded: Lunge technique: lunge mechanics change with step length and direction, and no published thresholds fit phone video.
- `lunge.on_beat`: Needs beat times on the video's clock. The beat window is a game rule; people naturally move slightly ahead of a beat.
- `lunge.consistency`: A Vanta game rule (±15% of your own median rep), not a technique standard.

### Explosive Jump Timing (`just-lift.explosive-jump-timing` v2.0.0)

| Criterion | What it checks | Measurement | Rule | Weight | Needs | Evidence | Sources |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `jump.on_beat` | Reps land on the beat | `beats_on_time_pct` (attempt) | score = % of reps on the beat | 1 | 60% | game rule | [repp-su-2013](VANTA_V2_EVIDENCE_INDEX.md#repp-su-2013) |

- Graded on: nothing (measurements only).
- Reported without a grade: Jumps, Time in the air (estimate below 240 Hz), Dip depth, Knee extension at takeoff, Hip extension at takeoff, Jump height, Jump timing consistency (CV).
- Not graded: Jump takeoff technique: no validated takeoff criteria from phone video; jump height needs a validated method.
- `jump.on_beat`: Needs beat times on the video's clock. The beat window is a game rule; people naturally move slightly ahead of a beat.

### Athletic Warm-Up Combo (`just-lift.athletic-warmup-combo` v2.0.0)

| Criterion | What it checks | Measurement | Rule | Weight | Needs | Evidence | Sources |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `warmup.consistency` | Reps take a steady amount of time | `rep_duration_s` (rep) | % of reps within ±15% of own median (≥ 3 reps) | 1 | 60% | game rule | game rule |

- Graded on: nothing (measurements only).
- Reported without a grade: Movement cycles, Cycle timing consistency (CV).
- Not graded: Rep quality: the exercise isn't specified, so only cycle counts and timing are reported.
- `warmup.consistency`: A Vanta game rule (±15% of your own median rep), not a technique standard.

## Apocalyptic Training

### Escape the Collapse (`apoc.escape-the-collapse` v2.0.0)

| Criterion | What it checks | Measurement | Rule | Weight | Needs | Evidence | Sources |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `escape.trunk_lean` | Trunk leans toward the direction of travel at the start | `trunk_inclination_at_onset_deg` (attempt) | ≥ 0° (fault only below -5°) | 2 | 60% | research | [nagahara-2014](VANTA_V2_EVIDENCE_INDEX.md#nagahara-2014), [pose-knee-2025](VANTA_V2_EVIDENCE_INDEX.md#pose-knee-2025), [pose-angles-2024](VANTA_V2_EVIDENCE_INDEX.md#pose-angles-2024) |
| `escape.shin_angle` | Shin angles toward the direction of travel at the start | `shin_angle_at_onset_deg` (attempt) | ≥ 0° (fault only below -5°) | 1 | 60% | research | [nagahara-2014](VANTA_V2_EVIDENCE_INDEX.md#nagahara-2014), [pose-knee-2025](VANTA_V2_EVIDENCE_INDEX.md#pose-knee-2025), [pose-angles-2024](VANTA_V2_EVIDENCE_INDEX.md#pose-angles-2024) |

- Graded on: technique.
- Grade withheld unless one of these is measured: `escape.trunk_lean`.
- Reported without a grade: First step time (estimate below 120 Hz), First step length, Hip travel in the first 0.5 s.
- Not graded: Survival or physiology: mission results are game mechanics only.
- `escape.trunk_lean`: Direction only. Sprint studies describe a forward lean at the start but don't give a correct angle, so only leaning back past the tolerance is a fault.
- `escape.shin_angle`: Direction only, side view. No validated optimal shin angle exists.

### Supply Run (`apoc.supply-run` v2.0.0)

- Graded on: nothing (measurements only).
- Reported without a grade: Carry time, Steps, Cadence (estimate below 120 Hz).
- Not graded: Sprint technique: published sprint studies describe elite athletes at 200+ Hz without pass/fail values, so Vanta reports the measurements without a grade.
- Not graded: Load carried: not inferred from pose.

### Carry the Wounded (`apoc.carry-the-wounded` v2.0.0)

| Criterion | What it checks | Measurement | Rule | Weight | Needs | Evidence | Sources |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `carry.lateral_lean` | Trunk stays upright under the load | `trunk_lateral_lean_median_deg` (attempt) | ≤ 8° (fault only above 8°) | 2 | 60% | guideline | [nsca-carries](VANTA_V2_EVIDENCE_INDEX.md#nsca-carries), [holmstrup-2018](VANTA_V2_EVIDENCE_INDEX.md#holmstrup-2018), [mcgill-2009](VANTA_V2_EVIDENCE_INDEX.md#mcgill-2009) |

- Graded on: technique.
- Grade withheld unless one of these is measured: `carry.lateral_lean`.
- Reported without a grade: Carry time, Steps, Cadence (estimate below 120 Hz), Typical forward trunk lean.
- Not graded: Load carried: not inferred from pose.
- `carry.lateral_lean`: Front view only. 8° is the stopping rule from a published carry test, used as a conservative limit, not a validated performance threshold.

### Outrun the Horde (`apoc.outrun-the-horde` v2.0.0)

- Graded on: nothing (measurements only).
- Reported without a grade: Direction changes, First turn time, Average turn time, Top approach speed.
- Not graded: Turning and deceleration technique: the relevant evidence relies on force plates and timing gates; video turn times are estimates.

### Shelter Builder (`apoc.shelter-builder` v2.0.0)

| Criterion | What it checks | Measurement | Rule | Weight | Needs | Evidence | Sources |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `shelter.consistency` | Reps take a steady amount of time | `rep_duration_s` (rep) | % of reps within ±15% of own median (≥ 3 reps) | 1 | 60% | game rule | game rule |

- Graded on: nothing (measurements only).
- Reported without a grade: Movement cycles, Cycle timing consistency (CV).
- Not graded: Rep quality: the exercise isn't specified, so only cycle counts and timing are reported.
- `shelter.consistency`: A Vanta game rule (±15% of your own median rep), not a technique standard.

## Athletic Trials

### First-Step Explosion (`trial.first-step-explosion` v2.0.0)

| Criterion | What it checks | Measurement | Rule | Weight | Needs | Evidence | Sources |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `trial_first_step.trunk_lean` | Trunk leans toward the direction of travel at the start | `trunk_inclination_at_onset_deg` (attempt) | ≥ 0° (fault only below -5°) | 2 | 60% | research | [nagahara-2014](VANTA_V2_EVIDENCE_INDEX.md#nagahara-2014), [pose-knee-2025](VANTA_V2_EVIDENCE_INDEX.md#pose-knee-2025), [pose-angles-2024](VANTA_V2_EVIDENCE_INDEX.md#pose-angles-2024) |
| `trial_first_step.shin_angle` | Shin angles toward the direction of travel at the start | `shin_angle_at_onset_deg` (attempt) | ≥ 0° (fault only below -5°) | 1 | 60% | research | [nagahara-2014](VANTA_V2_EVIDENCE_INDEX.md#nagahara-2014), [pose-knee-2025](VANTA_V2_EVIDENCE_INDEX.md#pose-knee-2025), [pose-angles-2024](VANTA_V2_EVIDENCE_INDEX.md#pose-angles-2024) |

- Graded on: technique.
- Grade withheld unless one of these is measured: `trial_first_step.trunk_lean`.
- Reported without a grade: First step time (estimate below 120 Hz), First step length, Hip travel in the first 0.5 s, Reaction time.
- Not graded: Speed and power values: reported as protocol measurements only.
- `trial_first_step.trunk_lean`: Direction only. Sprint studies describe a forward lean at the start but don't give a correct angle, so only leaning back past the tolerance is a fault.
- `trial_first_step.shin_angle`: Direction only, side view. No validated optimal shin angle exists.

### Vertical Power (`trial.vertical-power` v2.0.0)

- Graded on: nothing (measurements only).
- Reported without a grade: Jumps, Time in the air (estimate below 240 Hz), Dip depth, Knee extension at takeoff, Hip extension at takeoff, Jump height.
- Not graded: Jump takeoff technique: no validated takeoff criteria from phone video; jump height needs a validated method.
- Not graded: Power: needs a validated method.

### Deceleration Control (`trial.deceleration-control` v2.0.0)

- Graded on: nothing (measurements only).
- Reported without a grade: Top approach speed, Stopping time, Stopping distance, Trunk lean at the stop, Knee angle at the stop.
- Not graded: Turning and deceleration technique: the relevant evidence relies on force plates and timing gates; video turn times are estimates.

### Reactive Agility (`trial.reactive-agility` v2.0.0)

- Graded on: nothing (measurements only).
- Reported without a grade: Direction changes, First turn time, Average turn time, Top approach speed, Reaction time.
- Not graded: Turning and deceleration technique: the relevant evidence relies on force plates and timing gates; video turn times are estimates.

### Strength Endurance (`trial.strength-endurance` v2.0.0)

| Criterion | What it checks | Measurement | Rule | Weight | Needs | Evidence | Sources |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `strength_endurance.consistency` | Reps take a steady amount of time | `rep_duration_s` (rep) | % of reps within ±15% of own median (≥ 3 reps) | 1 | 60% | game rule | game rule |

- Graded on: nothing (measurements only).
- Reported without a grade: Movement cycles, Cycle timing consistency (CV).
- Not graded: Rep quality: the exercise isn't specified, so only cycle counts and timing are reported.
- Not graded: Strength or endurance capacity: not inferred from pose.
- `strength_endurance.consistency`: A Vanta game rule (±15% of your own median rep), not a technique standard.

## Arena

### React (device clock) (`arena.react` v2.0.0)

- Graded on: nothing (measurements only).
- Not graded: React keeps its device-clock timing and false-start rule; video doesn't score it.
