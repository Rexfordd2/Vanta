/**
 * Per-game result definitions, taken from each game's own rules
 * (src/lib/game/training-game-config.ts for the Arcade, src/lib/arena/game-pack.ts for
 * the Arena). Versioned with GAME_RESULTS_VERSION: a change here is a rules change.
 */
import type { GameMetricSpec, GameResultDefinition } from "./types";

const m = (id: string, label: string, settle: GameMetricSpec["settle"], extra: Partial<GameMetricSpec> & { reps?: "max" | "min" | "mean" } = {}): GameMetricSpec => {
  const { reps, ...rest } = extra;
  return { ref: { kind: "metric", id, ...(reps ? { reps } : {}) }, label, settle, ...rest };
};
const obj = (id: "technique" | "tempo" | "rhythm" | "consistency", label: string, settle: GameMetricSpec["settle"]): GameMetricSpec => ({ ref: { kind: "objective", id }, label, settle });
const overall = (label: string): GameMetricSpec => ({ ref: { kind: "overall" }, label, settle: "score" });

const BEAT_RULES = ["The metronome or music must be audible on the recording (no headphones).", "Fixed camera with the whole body in view."];
const FIXED = "Fixed camera with the whole body in view.";
const SIDE = "Film from the side.";
const FRONT = "Film from the front.";
const HZ_TIMING = 120;
const HZ_FLIGHT = 240;

const ARCADE: GameResultDefinition[] = [
  // Just Lift: match the beat or tempo with clean reps.
  {
    key: "arcade:just-lift-squat-tempo-control",
    game: "Squat Tempo Control",
    rules: "Match the tempo while keeping depth and clean reps.",
    headline: { ...m("beats_on_time_pct", "Reps on the beat", "rhythm"), higherIsBetter: true },
    metrics: [obj("tempo", "Tempo score", "timing"), m("rep_count", "Reps", "count"), m("thigh_angle_at_bottom_deg", "Depth (thigh angle at the bottom)", "angle", { reps: "max" }), obj("consistency", "Consistency", "timing")],
    rank: "exact",
    capture: { minHz: 10, views: ["sagittal", "oblique"], needsBeats: true, rules: [...BEAT_RULES, SIDE] },
    notes: ["The tempo score needs your own phase targets (for example a 3-second lowering); without them it shows as not measured."],
  },
  {
    key: "arcade:just-lift-push-up-rhythm-test",
    game: "Push-Up Rhythm Test",
    rules: "Stay on the beat while keeping shoulder control.",
    headline: { ...m("beats_on_time_pct", "Reps on the beat", "rhythm"), higherIsBetter: true },
    metrics: [obj("rhythm", "Rhythm score", "rhythm"), m("rep_count", "Reps", "count"), m("rep_min_joint_angle", "Elbow depth (smallest elbow angle)", "angle", { reps: "max" }), m("top_joint_angle_deg", "Lockout (elbow at the top)", "angle", { reps: "min" }), m("body_line_min_deg", "Body line", "angle", { reps: "min" }), obj("technique", "Technique", "score")],
    rank: "exact",
    capture: { minHz: 10, views: ["sagittal"], needsBeats: true, rules: [...BEAT_RULES, SIDE] },
    notes: [],
  },
  {
    key: "arcade:just-lift-lunge-flow-challenge",
    game: "Lunge Flow Challenge",
    rules: "Keep timing and alignment steady through every lunge.",
    headline: { ...m("beats_on_time_pct", "Reps on the beat", "rhythm"), higherIsBetter: true },
    metrics: [obj("rhythm", "Rhythm score", "rhythm"), m("rep_count", "Reps", "count"), obj("consistency", "Consistency", "timing"), m("rep_duration_cv_pct", "Rep time variation", "timing")],
    rank: "exact",
    capture: { minHz: 10, needsBeats: true, rules: BEAT_RULES },
    notes: ["Lunge technique has no published video standard, so it isn't graded."],
  },
  {
    key: "arcade:just-lift-explosive-jump-timing",
    game: "Explosive Jump Timing",
    rules: "Hit each takeoff on the beat and land under control.",
    headline: { ...m("beats_on_time_pct", "Jumps on the beat", "rhythm"), higherIsBetter: true },
    metrics: [obj("rhythm", "Rhythm score", "rhythm"), m("jump_count", "Jumps", "count"), m("flight_time_s", "Best time in the air", "timing", { reps: "max", estimateBelowHz: HZ_FLIGHT }), m("jump_interval_cv_pct", "Jump timing variation", "timing")],
    rank: "exact",
    capture: { minHz: 24, needsBeats: true, rules: BEAT_RULES },
    notes: ["Jump height needs a jump mat or force plate; time in the air is shown instead."],
  },
  {
    key: "arcade:just-lift-athletic-warmup-combo",
    game: "Athletic Warmup Combo",
    rules: "Keep rhythm and consistency through mixed warmup reps.",
    headline: { ...obj("consistency", "Consistency", "timing"), higherIsBetter: true },
    metrics: [m("cycle_count", "Movement cycles", "count"), m("rep_duration_cv_pct", "Rep time variation", "timing")],
    rank: "exact",
    capture: { minHz: 15, rules: [FIXED] },
    notes: ["The warmup mixes exercises, so form isn't graded."],
  },
  // Apocalyptic Training: game missions. Mission results come from the game, never from pose.
  {
    key: "arcade:apoc-escape-the-collapse",
    game: "Escape the Collapse",
    rules: "Explosive start under time pressure.",
    headline: { ...m("first_step_duration_s", "First step time", "timing", { estimateBelowHz: HZ_TIMING }), higherIsBetter: false },
    metrics: [obj("technique", "Start position", "angle"), m("hip_displacement_500ms", "Hip travel in the first 0.5 s", "timing"), m("first_step_displacement", "First step length", "angle")],
    rank: "exact",
    capture: { minHz: 24, views: ["sagittal", "oblique"], rules: ["Start still for a moment before moving.", FIXED, SIDE] },
    notes: ["Survival targets are game mechanics, not fitness measurements."],
  },
  {
    key: "arcade:apoc-supply-run",
    game: "Supply Run",
    rules: "Keep moving with the load while protecting your form.",
    headline: { ...m("step_count", "Steps", "count"), higherIsBetter: true },
    metrics: [m("carry_duration_s", "Carry time", "timing", { estimateBelowHz: HZ_TIMING }), m("cadence_steps_per_s", "Cadence", "timing", { estimateBelowHz: HZ_TIMING })],
    rank: "exact",
    capture: { minHz: 25, rules: [FIXED, "Use the same marked course each time; carry time isn't comparable over a different distance."] },
    notes: ["The load carried isn't measured from video."],
  },
  {
    key: "arcade:apoc-carry-the-wounded",
    game: "Carry the Wounded",
    rules: "Carry steadily without leaning to one side.",
    headline: { ...m("trunk_lateral_lean_median_deg", "Side lean", "angle"), higherIsBetter: false },
    metrics: [m("step_count", "Steps", "count"), m("carry_duration_s", "Carry time", "timing", { estimateBelowHz: HZ_TIMING }), m("trunk_inclination_median_deg", "Forward lean", "angle")],
    rank: "exact",
    capture: { minHz: 25, views: ["frontal"], rules: [FIXED, FRONT] },
    notes: ["The 8° side-lean limit is a conservative stopping rule from a published carry test, not a performance standard."],
  },
  {
    key: "arcade:apoc-outrun-the-horde",
    game: "Outrun the Horde",
    rules: "Combine speed and quick changes of direction.",
    headline: { ...m("direction_change_count", "Direction changes", "count"), higherIsBetter: true },
    metrics: [m("turn_time_mean_s", "Average turn time", "timing", { estimateBelowHz: HZ_TIMING }), m("turn_time_first_s", "First turn time", "timing", { estimateBelowHz: HZ_TIMING })],
    rank: "exact",
    capture: { minHz: 24, rules: [FIXED, "Turns must happen across the camera's view."] },
    notes: ["Turn times from video are estimates; timing gates are the standard."],
  },
  {
    key: "arcade:apoc-shelter-builder",
    game: "Shelter Builder",
    rules: "Repeat the movement steadily while holding your posture.",
    headline: { ...m("cycle_count", "Movement cycles", "count"), higherIsBetter: true },
    metrics: [obj("consistency", "Consistency", "timing"), m("rep_duration_cv_pct", "Cycle time variation", "timing")],
    rank: "exact",
    capture: { minHz: 10, rules: [FIXED] },
    notes: ["The exercise isn't specified, so only cycles and timing are reported."],
  },
  // Athletic Trials: benchmarks and personal bests.
  {
    key: "arcade:trial-first-step-explosion",
    game: "First Step Explosion",
    rules: "Benchmark your opening acceleration.",
    headline: { ...m("first_step_duration_s", "First step time", "timing", { estimateBelowHz: HZ_TIMING }), higherIsBetter: false },
    metrics: [m("first_step_displacement", "First step length", "angle"), m("hip_displacement_500ms", "Hip travel in the first 0.5 s", "timing"), obj("technique", "Start position", "angle")],
    rank: "exact",
    capture: { minHz: 24, views: ["sagittal", "oblique"], rules: ["Start still for a moment before moving.", FIXED, SIDE] },
    notes: ["Reaction time needs a start signal recorded on the video's clock."],
  },
  {
    key: "arcade:trial-vertical-power",
    game: "Vertical Power Trial",
    rules: "Measure explosive takeoff.",
    headline: { ...m("flight_time_s", "Best time in the air", "timing", { reps: "max", estimateBelowHz: HZ_FLIGHT }), higherIsBetter: true },
    metrics: [m("jump_count", "Jumps", "count"), m("countermovement_depth", "Dip depth", "angle", { reps: "max" }), m("knee_angle_at_takeoff_deg", "Knee extension at takeoff", "angle", { reps: "max" }), m("jump_height", "Jump height", "timing")],
    rank: "exact",
    capture: { minHz: 24, rules: [FIXED, "Feet stay in view for the whole jump."] },
    notes: ["Jump height comes only from a jump mat or force plate."],
  },
  {
    key: "arcade:trial-deceleration-control",
    game: "Deceleration Control",
    rules: "Test how quickly and cleanly you stop.",
    headline: { ...m("deceleration_time_s", "Stopping time", "timing", { estimateBelowHz: HZ_TIMING }), higherIsBetter: false },
    metrics: [m("stopping_distance", "Stopping distance", "angle"), m("approach_speed_peak", "Top approach speed", "timing"), m("knee_angle_at_stop_deg", "Knee angle at the stop", "angle")],
    rank: "exact",
    capture: { minHz: 24, rules: [FIXED, SIDE] },
    notes: [],
  },
  {
    key: "arcade:trial-reactive-agility",
    game: "Reactive Agility Test",
    rules: "Quick, repeatable changes of direction.",
    headline: { ...m("turn_time_mean_s", "Average turn time", "timing", { estimateBelowHz: HZ_TIMING }), higherIsBetter: false },
    metrics: [m("direction_change_count", "Direction changes", "count"), m("turn_time_first_s", "First turn time", "timing", { estimateBelowHz: HZ_TIMING }), m("turn_time_cv_pct", "Turn time variation", "timing")],
    rank: "exact",
    capture: { minHz: 24, rules: [FIXED, "Turns must happen across the camera's view."] },
    notes: ["Reaction time needs a start signal recorded on the video's clock."],
  },
  {
    key: "arcade:trial-strength-endurance",
    game: "Strength-Endurance Trial",
    rules: "Sustain steady, repeatable effort.",
    headline: { ...m("cycle_count", "Movement cycles", "count"), higherIsBetter: true },
    metrics: [obj("consistency", "Consistency", "timing"), m("rep_duration_cv_pct", "Cycle time variation", "timing")],
    rank: "exact",
    capture: { minHz: 10, rules: [FIXED] },
    notes: ["Strength and endurance capacity aren't inferred from video."],
  },
];

// Arena: ranked on what each game's rules say.
const PERFECT_REP_OPTIONS: Array<[string, string, string]> = [
  ["landing-mechanics", "Landing mechanics", "core.landing-mechanics"],
  ["basic-jump-takeoff", "Jump takeoff", "core.jump-takeoff"],
  ["first-step-acceleration", "First-step acceleration", "core.first-step-acceleration"],
  ["sprint-mechanics", "Sprint mechanics", "core.sprint-mechanics"],
  ["squat", "Squat", "just-lift.squat-tempo-control"],
];

const ARENA: GameResultDefinition[] = [
  ...PERFECT_REP_OPTIONS.map(([opt, label, profile]): GameResultDefinition => ({
    key: `arena:perfect-rep:${opt}`,
    game: `Perfect Rep: ${label}`,
    rules: "The best technically sound single rep.",
    headline: { ...overall("Technique score"), higherIsBetter: true },
    metrics: [obj("technique", "Technique", "score")],
    rank: "tiers",
    capture: { minHz: 24, rules: [FIXED, "One clean rep, filmed from the view the movement asks for."] },
    measurementProfileId: profile,
    notes: ["Technique scores carry pose-tracking error, so close scores are ranked in bands, not exactly. A low-confidence score waits for coach review."],
  })),
  ...([["takeoff", "Takeoff", "core.jump-takeoff"], ["landing", "Landing", "core.landing-mechanics"]] as const).map(([opt, label, profile]): GameResultDefinition => ({
    key: `arena:flight:${opt}`,
    game: `Flight: ${label}`,
    rules: "Jump takeoff or landing mechanics the camera can see; not a jump-height contest.",
    headline: { ...overall(`${label} technique`), higherIsBetter: true },
    metrics:
      opt === "takeoff"
        ? [m("flight_time_s", "Time in the air", "timing", { reps: "max", estimateBelowHz: HZ_FLIGHT }), m("jump_count", "Jumps", "count")]
        : [m("knee_flexion_displacement_deg", "Knee bend on landing", "angle"), m("stabilization_time_s", "Time to settle", "timing", { estimateBelowHz: HZ_TIMING })],
    rank: "tiers",
    capture: { minHz: 24, rules: [FIXED, "Feet stay in view for the whole jump."] },
    measurementProfileId: profile,
    notes: ["On a phone, Flight is ranked in technique bands. Exact jump-height rankings need a jump mat or force plate."],
  })),
  ...([["first-step", "First step", "core.first-step-acceleration"], ["sprint", "Sprint", "core.sprint-mechanics"]] as const).map(([opt, label, profile]): GameResultDefinition => ({
    key: `arena:launch:${opt}`,
    game: `Launch: ${label}`,
    rules: "First-step or sprint mechanics; not a timed 10-yard dash.",
    headline: { ...overall(`${label} technique`), higherIsBetter: true },
    metrics:
      opt === "first-step"
        ? [m("first_step_duration_s", "First step time", "timing", { estimateBelowHz: HZ_TIMING }), m("hip_displacement_500ms", "Hip travel in the first 0.5 s", "timing")]
        : [m("cadence_steps_per_s", "Cadence", "timing", { estimateBelowHz: HZ_TIMING }), m("contact_time_mean_s", "Ground contact time", "timing", { estimateBelowHz: HZ_TIMING })],
    rank: "tiers",
    capture: { minHz: 25, views: ["sagittal", "oblique"], rules: [FIXED, SIDE] },
    measurementProfileId: profile,
    notes: ["On a phone, Launch is ranked in technique bands. Exact time rankings need timing gates."],
  })),
  ...([["squat", "Squat", "just-lift.squat-tempo-control"], ["push_up", "Push-up", "just-lift.push-up-rhythm-test"], ["lunge", "Lunge", "just-lift.lunge-flow-challenge"], ["jump", "Jump", "just-lift.explosive-jump-timing"]] as const).map(([opt, label, profile]): GameResultDefinition => ({
    key: `arena:beat-drop:${opt}`,
    game: `Beat Drop: ${label}`,
    rules: "Move to the beat. Rhythm is the contest score.",
    headline: { ...m("beats_on_time_pct", opt === "jump" ? "Jumps on the beat" : "Reps on the beat", "rhythm"), higherIsBetter: true },
    metrics: [obj("rhythm", "Rhythm score", "rhythm"), m(opt === "jump" ? "jump_count" : "rep_count", opt === "jump" ? "Jumps" : "Reps", "count"), m("beat_offset_mean_abs_ms", "Average distance from the beat", "rhythm"), obj("technique", "Technique (shown only, not scored)", "score")],
    rank: "exact",
    capture: { minHz: opt === "jump" ? 24 : 10, needsBeats: true, rules: BEAT_RULES },
    measurementProfileId: profile,
    notes: ["Technique is shown only where a real measurement exists; it doesn't change the contest score."],
  })),
  ...(["rhythm", "technique", "consistency"] as const).map((objective): GameResultDefinition => ({
    key: `arena:just-lift:${objective}`,
    game: `Just Lift: ${objective[0]!.toUpperCase()}${objective.slice(1)}`,
    rules: "Ranked on the objective you chose.",
    headline: { ...obj(objective, objective === "rhythm" ? "Rhythm score" : objective === "technique" ? "Technique" : "Consistency", objective === "rhythm" ? "rhythm" : objective === "technique" ? "score" : "timing"), higherIsBetter: true },
    metrics: [m("rep_count", "Reps", "count"), ...(objective === "rhythm" ? [m("beats_on_time_pct", "Reps on the beat", "rhythm")] : [obj("rhythm", "Rhythm score", "rhythm")]), ...(objective === "technique" ? [] : [obj("technique", "Technique", "score")]), ...(objective === "consistency" ? [] : [obj("consistency", "Consistency", "timing")])],
    rank: objective === "technique" ? "tiers" : "exact",
    capture: { minHz: 10, needsBeats: objective === "rhythm", rules: objective === "rhythm" ? BEAT_RULES : [FIXED] },
    notes: ["Bar speed isn't measured; it needs a validated bar tracker."],
  })),
];

export const GAME_RESULT_DEFINITIONS: readonly GameResultDefinition[] = [...ARCADE, ...ARENA];
const BY_KEY = new Map(GAME_RESULT_DEFINITIONS.map((d) => [d.key, d]));

export function gameResultDefinition(key: string): GameResultDefinition | null {
  return BY_KEY.get(key) ?? null;
}

/** The definition for an attempt, from the challenge id or the Arena game and option. */
export function resolveGameResultKey(input: { challengeId?: string | null; arenaGame?: string | null; arenaOption?: string | null; objective?: string | null }): string | null {
  const g = input.arenaGame;
  if (g === "just-lift") return input.objective && BY_KEY.has(`arena:just-lift:${input.objective}`) ? `arena:just-lift:${input.objective}` : input.challengeId ? `arcade:${input.challengeId}` : null;
  if (g && input.arenaOption && BY_KEY.has(`arena:${g}:${input.arenaOption}`)) return `arena:${g}:${input.arenaOption}`;
  if (g) return null;
  if (input.challengeId && BY_KEY.has(`arcade:${input.challengeId}`)) return `arcade:${input.challengeId}`;
  return null;
}
