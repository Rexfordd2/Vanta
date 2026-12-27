/**
 * Collapse runner: a live camera Arena game for Apocalyptic Training.
 *
 * The athlete escapes a collapsing city for 60 seconds: lean or step to change
 * lanes, jump over low barriers and squat under falling beams. Three hits end
 * the run.
 *
 * The course is built from a seed (the attempt id), so the phone and the server
 * see the same obstacles at the same times. The phone reports what happened at
 * each obstacle; the server rebuilds the course, checks that the report follows
 * the game's own rules and timing, and works out the score itself.
 */

export const COLLAPSE_RUNNER_SLUG = "collapse-runner";
export const COLLAPSE_RUN_SECONDS = 60;
export const COLLAPSE_LIVES = 3;
/** After a hit the runner is shielded for this long. */
export const COLLAPSE_HURT_SECONDS = 1;
export const COLLAPSE_JUMP_SECONDS = 0.7;
export const COLLAPSE_SQUAT_HOLD_SECONDS = 0.25;
export const COLLAPSE_FIRST_OBSTACLE_SECONDS = 2.5;
export const COLLAPSE_COURSE_VERSION = "collapse-v1";

export const COLLAPSE_POINTS_PER_CLEAR = 10;
export const COLLAPSE_ESCAPE_BONUS = 100;
export const COLLAPSE_POINTS_PER_LIFE_LEFT = 25;

export type CollapseLane = -1 | 0 | 1;

export type CollapseObstacle =
  | { index: number; arriveSec: number; leadSec: number; kind: "block"; lanes: CollapseLane[] }
  | { index: number; arriveSec: number; leadSec: number; kind: "low" }
  | { index: number; arriveSec: number; leadSec: number; kind: "high" };

export type CollapseOutcome = "cleared" | "hit" | "shielded";

export type CollapseRunReport = {
  courseVersion: typeof COLLAPSE_COURSE_VERSION;
  outcomes: CollapseOutcome[];
};

export type CollapseRunSummary = {
  cleared: number;
  hits: number;
  livesLeft: number;
  escaped: boolean;
  survivedSec: number;
  score: number;
};

/** FNV-1a hash of the seed text, then a small seeded generator (mulberry32). */
export function seededRandom(seed: string): () => number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  let state = hash || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function roundSec(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Same seed, same course, on the phone and on the server. */
export function buildCollapseCourse(seed: string): CollapseObstacle[] {
  const random = seededRandom(`${COLLAPSE_COURSE_VERSION}:${seed}`);
  const course: CollapseObstacle[] = [];
  let at = COLLAPSE_FIRST_OBSTACLE_SECONDS;
  while (at <= COLLAPSE_RUN_SECONDS) {
    const progress = at / COLLAPSE_RUN_SECONDS;
    const arriveSec = roundSec(at);
    const leadSec = roundSec(2 - 0.6 * progress);
    const index = course.length;
    const pick = random();
    if (pick < 0.5) {
      const lane = ([-1, 0, 1] as const)[Math.floor(random() * 3)] ?? 0;
      const double = progress > 0.35 && random() < 0.4;
      const second: CollapseLane = lane === 1 ? 0 : ((lane + 1) as CollapseLane);
      course.push({ index, arriveSec, leadSec, kind: "block", lanes: double ? [lane, second] : [lane] });
    } else if (pick < 0.75) {
      course.push({ index, arriveSec, leadSec, kind: "low" });
    } else {
      course.push({ index, arriveSec, leadSec, kind: "high" });
    }
    at += 1.6 - 0.7 * progress + random() * 0.3;
  }
  return course;
}

export function scoreCollapseRun(input: {
  cleared: number;
  livesLeft: number;
  escaped: boolean;
}): number {
  return (
    input.cleared * COLLAPSE_POINTS_PER_CLEAR +
    (input.escaped ? COLLAPSE_ESCAPE_BONUS + input.livesLeft * COLLAPSE_POINTS_PER_LIFE_LEFT : 0)
  );
}

/* ---------- the run itself (runs on the phone) ---------- */

export type CollapseInput = {
  lane: CollapseLane;
  jump: boolean;
  squat: boolean;
};

export type CollapseRunState = {
  course: readonly CollapseObstacle[];
  elapsedSec: number;
  lives: number;
  /** Lane the runner is drawn in, eased toward the chosen lane. */
  position: number;
  airSec: number;
  squatSec: number;
  /** Counts down after a hit; used for drawing the flash only. */
  hurtSec: number;
  /** Arrival time of the last obstacle that cost a life. */
  lastHitSec: number | null;
  nextObstacle: number;
  outcomes: CollapseOutcome[];
  finished: boolean;
  escaped: boolean;
};

export type CollapseRunEvent =
  | { type: "jump" }
  | { type: "cleared"; obstacle: CollapseObstacle }
  | { type: "hit"; obstacle: CollapseObstacle; livesLeft: number }
  | { type: "shielded"; obstacle: CollapseObstacle }
  | { type: "finished"; escaped: boolean };

export function createCollapseRun(course: readonly CollapseObstacle[]): CollapseRunState {
  return {
    course,
    elapsedSec: 0,
    lives: COLLAPSE_LIVES,
    position: 0,
    airSec: 0,
    squatSec: 0,
    hurtSec: 0,
    lastHitSec: null,
    nextObstacle: 0,
    outcomes: [],
    finished: false,
    escaped: false,
  };
}

/**
 * The shield is judged on the course's own times, not the frame clock, so the
 * phone and the server always agree on it.
 */
export function isShielded(obstacle: CollapseObstacle, lastHitSec: number | null): boolean {
  return lastHitSec != null && obstacle.arriveSec - lastHitSec < COLLAPSE_HURT_SECONDS - 1e-6;
}

function obstacleHits(obstacle: CollapseObstacle, state: CollapseRunState): boolean {
  if (obstacle.kind === "block") return obstacle.lanes.includes(Math.round(state.position) as CollapseLane);
  if (obstacle.kind === "low") return state.airSec <= 0.05;
  return state.squatSec <= 0;
}

/**
 * Moves the run forward by dtSec. Large gaps (a slow frame, a tab in the
 * background) are split into small steps so no obstacle is skipped.
 */
export function stepCollapseRun(
  state: CollapseRunState,
  input: CollapseInput,
  dtSec: number
): CollapseRunEvent[] {
  const events: CollapseRunEvent[] = [];
  if (state.finished || !(dtSec > 0)) return events;
  let remaining = Math.min(dtSec, 1);
  while (remaining > 0 && !state.finished) {
    const dt = Math.min(remaining, 1 / 30);
    remaining -= dt;
    state.elapsedSec += dt;
    state.position += (input.lane - state.position) * Math.min(1, dt * 12);
    if (input.jump && state.airSec <= 0 && state.squatSec <= 0) {
      state.airSec = COLLAPSE_JUMP_SECONDS;
      events.push({ type: "jump" });
    } else {
      state.airSec = Math.max(0, state.airSec - dt);
    }
    state.squatSec =
      input.squat && state.airSec <= 0
        ? COLLAPSE_SQUAT_HOLD_SECONDS
        : Math.max(0, state.squatSec - dt);
    state.hurtSec = Math.max(0, state.hurtSec - dt);

    while (
      !state.finished &&
      state.nextObstacle < state.course.length &&
      state.course[state.nextObstacle]!.arriveSec <= state.elapsedSec
    ) {
      const obstacle = state.course[state.nextObstacle]!;
      state.nextObstacle += 1;
      if (!obstacleHits(obstacle, state)) {
        state.outcomes.push("cleared");
        events.push({ type: "cleared", obstacle });
      } else if (isShielded(obstacle, state.lastHitSec)) {
        state.outcomes.push("shielded");
        events.push({ type: "shielded", obstacle });
      } else {
        state.lives -= 1;
        state.hurtSec = COLLAPSE_HURT_SECONDS;
        state.lastHitSec = obstacle.arriveSec;
        state.outcomes.push("hit");
        events.push({ type: "hit", obstacle, livesLeft: state.lives });
        if (state.lives <= 0) {
          state.finished = true;
          state.escaped = false;
          events.push({ type: "finished", escaped: false });
        }
      }
    }

    if (!state.finished && state.elapsedSec >= COLLAPSE_RUN_SECONDS) {
      state.finished = true;
      state.escaped = true;
      events.push({ type: "finished", escaped: true });
    }
  }
  return events;
}

export function collapseRunReport(state: CollapseRunState): CollapseRunReport {
  return { courseVersion: COLLAPSE_COURSE_VERSION, outcomes: [...state.outcomes] };
}

/** Where an obstacle is drawn: 1 at the horizon, 0 at the runner. */
export function obstacleDepth(obstacle: CollapseObstacle, elapsedSec: number): number {
  return (obstacle.arriveSec - elapsedSec) / obstacle.leadSec;
}

/* ---------- the server's check ---------- */

export type CollapseAdjudication =
  | { ok: true; summary: CollapseRunSummary; outcomes: CollapseOutcome[] }
  | {
      ok: false;
      reason: "shape" | "course_version" | "outcome_count" | "shield_rule" | "too_fast";
    };

export function sanitizeCollapseReport(raw: unknown): CollapseRunReport | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.courseVersion !== "string") return null;
  if (!Array.isArray(row.outcomes) || row.outcomes.length > 200) return null;
  const outcomes: CollapseOutcome[] = [];
  for (const value of row.outcomes) {
    if (value !== "cleared" && value !== "hit" && value !== "shielded") return null;
    outcomes.push(value);
  }
  return { courseVersion: row.courseVersion as typeof COLLAPSE_COURSE_VERSION, outcomes };
}

/**
 * The phone's report is evidence, not authority. The server rebuilds the
 * course from the attempt id and checks that:
 * - every obstacle up to the end of the run has exactly one outcome, in order;
 * - the run ends where the rules say (60 seconds, or the third hit);
 * - "shielded" only follows a hit within the shield time, and a hit never does;
 * - the session took at least as long on the server's clock as the run itself.
 * It then works out the score from the outcomes.
 */
export function adjudicateCollapseRun(
  seed: string,
  report: CollapseRunReport,
  timing: { startedAtMs: number; submittedAtMs: number }
): CollapseAdjudication {
  if (report.courseVersion !== COLLAPSE_COURSE_VERSION) return { ok: false, reason: "course_version" };
  const course = buildCollapseCourse(seed);
  const outcomes = report.outcomes;
  if (outcomes.length === 0 || outcomes.length > course.length) {
    return { ok: false, reason: "outcome_count" };
  }

  let lives = COLLAPSE_LIVES;
  let lastHitSec: number | null = null;
  let cleared = 0;
  let hits = 0;
  let endedAtSec: number | null = null;

  for (let i = 0; i < outcomes.length; i += 1) {
    const obstacle = course[i]!;
    const outcome = outcomes[i]!;
    const shielded = isShielded(obstacle, lastHitSec);
    if (outcome === "cleared") {
      cleared += 1;
      continue;
    }
    if (outcome === "shielded") {
      if (!shielded) return { ok: false, reason: "shield_rule" };
      continue;
    }
    if (shielded) return { ok: false, reason: "shield_rule" };
    hits += 1;
    lives -= 1;
    lastHitSec = obstacle.arriveSec;
    if (lives <= 0) {
      if (i !== outcomes.length - 1) return { ok: false, reason: "outcome_count" };
      endedAtSec = obstacle.arriveSec;
    }
  }

  const escaped = lives > 0;
  if (escaped && outcomes.length !== course.length) {
    return { ok: false, reason: "outcome_count" };
  }
  const survivedSec = escaped ? COLLAPSE_RUN_SECONDS : (endedAtSec ?? 0);
  if (timing.submittedAtMs - timing.startedAtMs < survivedSec * 1000) {
    return { ok: false, reason: "too_fast" };
  }

  const livesLeft = Math.max(0, lives);
  return {
    ok: true,
    outcomes: [...outcomes],
    summary: {
      cleared,
      hits,
      livesLeft,
      escaped,
      survivedSec,
      score: scoreCollapseRun({ cleared, livesLeft, escaped }),
    },
  };
}
