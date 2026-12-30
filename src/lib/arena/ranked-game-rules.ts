/**
 * Proposed ranked rules for Vanta's camera games (ranked-design-v1).
 *
 * DESIGN ONLY: nothing in production imports this file, and every rule here
 * is design_only, so validateRankedSubmission can never return "ranked" for
 * these games. Production scoring is unchanged: each reconstruction calls the
 * same adjudicator and score formula the practice save uses today.
 *
 * See docs/scoring/ranked-camera-competition.md, section 5.
 */
import {
  COLLAPSE_COURSE_VERSION,
  COLLAPSE_RUN_SECONDS,
  COLLAPSE_RUNNER_SLUG,
  adjudicateCollapseRun,
  buildCollapseCourse,
  type CollapseOutcome,
} from "@/lib/arena/collapse-runner";
import {
  MOVE_CUE_VERSION,
  MOVE_ON_CUE_SLUG,
  MOVE_ROUND_COUNT,
  adjudicateMoveOnCue,
  sanitizeMoveOutcomes,
  type MoveCueMode,
} from "@/lib/arena/move-on-cue";
import type {
  CompetitionPool,
  CueModality,
  GameEvent,
  RankedGameRules,
  Reconstruction,
} from "@/lib/arena/ranked-competition";

/**
 * How far an obstacle's outcome may be stamped from the moment the course
 * says that obstacle arrives. A plausibility window for a product rule, not
 * a claim about human timing. Needs phone data and the owner's sign-off.
 */
export const COLLAPSE_PROPOSED_EVENT_WINDOW_MS = 1_500;

const COLLAPSE_OUTCOMES: readonly CollapseOutcome[] = ["cleared", "hit", "shielded"];

export function reconstructCollapseRun(seed: string, events: readonly GameEvent[]): Reconstruction {
  const course = buildCollapseCourse(seed);
  const outcomes: CollapseOutcome[] = [];
  for (let i = 0; i < events.length; i += 1) {
    const event = events[i]!;
    if (event.kind !== "obstacle" || event.index !== i) return { ok: false, reason: "event_sequence" };
    const obstacle = course[i];
    if (!obstacle) return { ok: false, reason: "event_sequence" };
    const outcome = event.payload as CollapseOutcome;
    if (!COLLAPSE_OUTCOMES.includes(outcome)) return { ok: false, reason: "bad_outcome" };
    if (Math.abs(event.t - obstacle.arriveSec * 1000) > COLLAPSE_PROPOSED_EVENT_WINDOW_MS) {
      return { ok: false, reason: "event_time_off_course" };
    }
    outcomes.push(outcome);
  }
  // The server clock check happens in validateRankedSubmission, so the
  // adjudicator's own clock check is given an open window here.
  const judged = adjudicateCollapseRun(
    seed,
    { courseVersion: COLLAPSE_COURSE_VERSION, outcomes },
    { startedAtMs: 0, submittedAtMs: Number.MAX_SAFE_INTEGER }
  );
  if (!judged.ok) return { ok: false, reason: judged.reason };
  return {
    ok: true,
    score: judged.summary.score,
    durationMs: judged.summary.survivedSec * 1000,
    eventsUsed: outcomes.length,
  };
}

export const COLLAPSE_RANKED_RULES: RankedGameRules = {
  gameSlug: COLLAPSE_RUNNER_SLUG,
  gameBuild: COLLAPSE_COURSE_VERSION,
  rulesetId: "collapse-runner/r1",
  scoringVersion: "collapse-score-v1",
  allowedInputs: ["body_camera"],
  minDurationMs: 1_000,
  maxDurationMs: COLLAPSE_RUN_SECONDS * 1000,
  maxEvents: 200,
  maxTrackingLossShare: null,
  status: "design_only",
  reconstruct: reconstructCollapseRun,
};

export function collapsePool(): CompetitionPool {
  return {
    gameSlug: COLLAPSE_RUNNER_SLUG,
    gameBuild: COLLAPSE_COURSE_VERSION,
    rulesetId: COLLAPSE_RANKED_RULES.rulesetId,
    scoringVersion: COLLAPSE_RANKED_RULES.scoringVersion,
    measurementClass: "camera_estimated",
    inputMethod: "body_camera",
    difficulty: "standard",
    cueModality: "visual",
    movementSet: "lane-jump-squat",
    extra: { seconds: COLLAPSE_RUN_SECONDS, lives: 3 },
  };
}

export function reconstructMoveOnCue(
  seed: string,
  events: readonly GameEvent[],
  cueMode: MoveCueMode
): Reconstruction {
  if (events.length !== MOVE_ROUND_COUNT) return { ok: false, reason: "round_count" };
  for (let i = 0; i < events.length; i += 1) {
    if (events[i]!.kind !== "trial" || events[i]!.index !== i) return { ok: false, reason: "event_sequence" };
  }
  const outcomes = sanitizeMoveOutcomes(events.map(event => event.payload));
  if (!outcomes) return { ok: false, reason: "bad_outcome" };
  const lastT = events[events.length - 1]!.t;
  // The phone's own timeline must be at least as long as the cue waits and
  // responses it reports; the server's clock is checked separately.
  const judged = adjudicateMoveOnCue(seed, outcomes, { startedAtMs: 0, submittedAtMs: lastT }, cueMode);
  if (!judged.ok) return { ok: false, reason: judged.reason };
  const score = judged.summary.rankingScore;
  if (score == null) return { ok: false, reason: "too_few_valid_rounds" };
  return { ok: true, score, durationMs: lastT, eventsUsed: events.length };
}

export function moveOnCueRankedRules(cueMode: MoveCueMode): RankedGameRules {
  return {
    gameSlug: MOVE_ON_CUE_SLUG,
    gameBuild: MOVE_CUE_VERSION,
    rulesetId: `move-on-cue/r1-${cueMode}`,
    scoringVersion: "react-ranking-v1",
    allowedInputs: ["body_camera"],
    minDurationMs: 1_000,
    maxDurationMs: 60_000,
    maxEvents: MOVE_ROUND_COUNT,
    maxTrackingLossShare: null,
    status: "design_only",
    reconstruct: (seed, events) => reconstructMoveOnCue(seed, events, cueMode),
  };
}

export function moveOnCuePool(cueMode: MoveCueMode): CompetitionPool {
  const cueModality: CueModality = cueMode === "visual_sound" ? "visual_audio" : "visual";
  return {
    gameSlug: MOVE_ON_CUE_SLUG,
    gameBuild: MOVE_CUE_VERSION,
    rulesetId: `move-on-cue/r1-${cueMode}`,
    scoringVersion: "react-ranking-v1",
    measurementClass: "camera_estimated",
    inputMethod: "body_camera",
    difficulty: "standard",
    cueModality,
    movementSet: "step-left-right-jump",
    extra: { rounds: MOVE_ROUND_COUNT, trial: "choice" },
  };
}

/** Tap React today, described in the new taxonomy. Its scoring is unchanged. */
export function tapReactPool(): CompetitionPool {
  return {
    gameSlug: "react",
    gameBuild: "react-v1",
    rulesetId: "react/r1",
    scoringVersion: "react-ranking-v1",
    measurementClass: "local_device",
    inputMethod: "touch",
    difficulty: "standard",
    cueModality: "visual",
    movementSet: "tap",
    extra: { rounds: 5, trial: "simple" },
  };
}

/** Live Beat saves nothing today; a ranked version is written down only. */
export const LIVE_BEAT_RANKED_RULES: RankedGameRules = {
  gameSlug: "live-beat",
  gameBuild: "live-beat-judge-v1",
  rulesetId: "live-beat/r1",
  scoringVersion: "live-beat-accuracy-v1",
  allowedInputs: ["body_camera"],
  minDurationMs: 10_000,
  maxDurationMs: 180_000,
  maxEvents: 400,
  maxTrackingLossShare: null,
  status: "design_only",
  reconstruct: () => ({ ok: false, reason: "not_specified" }),
};

export const VANTA_RANKED_RULES: readonly RankedGameRules[] = [
  COLLAPSE_RANKED_RULES,
  moveOnCueRankedRules("visual"),
  moveOnCueRankedRules("visual_sound"),
  LIVE_BEAT_RANKED_RULES,
];
