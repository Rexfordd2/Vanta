import { describe, expect, it } from "vitest";
import {
  COLLAPSE_COURSE_VERSION,
  COLLAPSE_LIVES,
  COLLAPSE_RUN_SECONDS,
  adjudicateCollapseRun,
  buildCollapseCourse,
  collapseRunReport,
  createCollapseRun,
  sanitizeCollapseReport,
  scoreCollapseRun,
  stepCollapseRun,
  type CollapseInput,
  type CollapseObstacle,
  type CollapseRunState,
} from "@/lib/arena/collapse-runner";

const SEED = "attempt-1234";
const START = 1_700_000_000_000;

/** A perfect player: picks the right move a moment before each obstacle. */
function perfectInput(state: CollapseRunState): CollapseInput {
  const next = state.course[state.nextObstacle];
  if (!next) return { lane: 0, jump: false, squat: false };
  const soon = next.arriveSec - state.elapsedSec < 0.4;
  if (next.kind === "block") {
    const free = ([0, -1, 1] as const).find((lane) => !next.lanes.includes(lane)) ?? 0;
    return { lane: free, jump: false, squat: false };
  }
  if (next.kind === "low") return { lane: 0, jump: soon, squat: false };
  return { lane: 0, jump: false, squat: soon };
}

function play(course: CollapseObstacle[], pick: (s: CollapseRunState) => CollapseInput) {
  const state = createCollapseRun(course);
  let guard = 0;
  while (!state.finished && guard < 10_000) {
    stepCollapseRun(state, pick(state), 1 / 60);
    guard += 1;
  }
  return state;
}

describe("collapse runner course", () => {
  it("builds the same course from the same seed", () => {
    expect(buildCollapseCourse(SEED)).toEqual(buildCollapseCourse(SEED));
    expect(buildCollapseCourse(SEED)).not.toEqual(buildCollapseCourse("another-attempt"));
  });

  it("fills the run with a mix of obstacles, in order, inside 60 seconds", () => {
    const course = buildCollapseCourse(SEED);
    expect(course.length).toBeGreaterThan(30);
    expect(course.every((o, i) => o.index === i)).toBe(true);
    for (let i = 1; i < course.length; i += 1) {
      expect(course[i]!.arriveSec - course[i - 1]!.arriveSec).toBeGreaterThanOrEqual(0.89);
    }
    expect(course.at(-1)!.arriveSec).toBeLessThanOrEqual(COLLAPSE_RUN_SECONDS);
    const kinds = new Set(course.map((o) => o.kind));
    expect(kinds).toEqual(new Set(["block", "low", "high"]));
    for (const obstacle of course) {
      if (obstacle.kind === "block") {
        expect(obstacle.lanes.length).toBeLessThanOrEqual(2);
        expect(new Set(obstacle.lanes).size).toBe(obstacle.lanes.length);
      }
    }
  });
});

describe("collapse runner play", () => {
  it("lets a perfect player escape with every life", () => {
    const course = buildCollapseCourse(SEED);
    const state = play(course, perfectInput);
    expect(state.escaped).toBe(true);
    expect(state.lives).toBe(COLLAPSE_LIVES);
    expect(state.outcomes).toHaveLength(course.length);
    expect(state.outcomes.every((o) => o === "cleared")).toBe(true);
  });

  it("ends the run on the third hit for a player who never moves", () => {
    const course = buildCollapseCourse(SEED);
    const state = play(course, () => ({ lane: 0, jump: false, squat: false }));
    expect(state.finished).toBe(true);
    expect(state.escaped).toBe(false);
    expect(state.lives).toBe(0);
    expect(state.outcomes.filter((o) => o === "hit")).toHaveLength(COLLAPSE_LIVES);
    expect(state.outcomes.at(-1)).toBe("hit");
  });

  it("does not skip obstacles on a slow frame, and never jumps more than a second", () => {
    const course = buildCollapseCourse(SEED);
    const state = createCollapseRun(course);
    stepCollapseRun(state, { lane: 0, jump: false, squat: false }, 5);
    expect(state.elapsedSec).toBeCloseTo(1, 5);
    for (let i = 0; i < 4; i += 1) stepCollapseRun(state, { lane: 0, jump: false, squat: false }, 1);
    expect(state.nextObstacle).toBeGreaterThan(0);
    expect(state.outcomes).toHaveLength(state.nextObstacle);
  });
});

describe("collapse runner server check", () => {
  const timing = { startedAtMs: START, submittedAtMs: START + 65_000 };

  it("accepts an honest perfect run and scores it on the server", () => {
    const course = buildCollapseCourse(SEED);
    const state = play(course, perfectInput);
    const result = adjudicateCollapseRun(SEED, collapseRunReport(state), timing);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary).toMatchObject({ cleared: course.length, hits: 0, livesLeft: 3, escaped: true });
    expect(result.summary.score).toBe(scoreCollapseRun({ cleared: course.length, livesLeft: 3, escaped: true }));
  });

  it("accepts an honest run that ended early", () => {
    const course = buildCollapseCourse(SEED);
    const state = play(course, () => ({ lane: 0, jump: false, squat: false }));
    const result = adjudicateCollapseRun(SEED, collapseRunReport(state), timing);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.summary.escaped).toBe(false);
      expect(result.summary.survivedSec).toBeLessThan(COLLAPSE_RUN_SECONDS);
    }
  });

  it("agrees with the phone on every random run", () => {
    for (let seed = 0; seed < 25; seed += 1) {
      const id = `seed-${seed}`;
      const course = buildCollapseCourse(id);
      let n = seed + 1;
      const state = play(course, (s) => {
        n = (n * 1103515245 + 12345) % 2147483648;
        const base = perfectInput(s);
        return n % 7 === 0 ? { lane: 0, jump: false, squat: false } : base;
      });
      const result = adjudicateCollapseRun(id, collapseRunReport(state), timing);
      expect(result.ok, `seed ${seed}`).toBe(true);
    }
  });

  it("refuses a run sent faster than it could be played", () => {
    const state = play(buildCollapseCourse(SEED), perfectInput);
    const result = adjudicateCollapseRun(SEED, collapseRunReport(state), {
      startedAtMs: START,
      submittedAtMs: START + 20_000,
    });
    expect(result).toEqual({ ok: false, reason: "too_fast" });
  });

  it("refuses a report that skips obstacles or stops early without losing", () => {
    const course = buildCollapseCourse(SEED);
    const short = { courseVersion: COLLAPSE_COURSE_VERSION as typeof COLLAPSE_COURSE_VERSION, outcomes: course.slice(0, 10).map(() => "cleared" as const) };
    expect(adjudicateCollapseRun(SEED, short, timing)).toEqual({ ok: false, reason: "outcome_count" });
  });

  it("refuses a shield that was never earned", () => {
    const course = buildCollapseCourse(SEED);
    const outcomes = course.map(() => "cleared" as const) as ("cleared" | "shielded")[];
    outcomes[3] = "shielded";
    expect(
      adjudicateCollapseRun(SEED, { courseVersion: COLLAPSE_COURSE_VERSION, outcomes }, timing)
    ).toEqual({ ok: false, reason: "shield_rule" });
  });

  it("refuses outcomes reported after the third hit", () => {
    const course = buildCollapseCourse(SEED);
    const outcomes = course.map(() => "cleared") as ("cleared" | "hit")[];
    // Spread three hits far apart so none is inside a shield.
    outcomes[2] = "hit";
    outcomes[10] = "hit";
    outcomes[20] = "hit";
    expect(
      adjudicateCollapseRun(SEED, { courseVersion: COLLAPSE_COURSE_VERSION, outcomes }, timing)
    ).toEqual({ ok: false, reason: "outcome_count" });
  });

  it("refuses an unknown course version", () => {
    expect(
      adjudicateCollapseRun(SEED, { courseVersion: "collapse-v0" as typeof COLLAPSE_COURSE_VERSION, outcomes: ["cleared"] }, timing)
    ).toEqual({ ok: false, reason: "course_version" });
  });
});

describe("sanitizeCollapseReport", () => {
  it("keeps only the expected shape", () => {
    expect(sanitizeCollapseReport({ courseVersion: COLLAPSE_COURSE_VERSION, outcomes: ["cleared", "hit"] })).toEqual({
      courseVersion: COLLAPSE_COURSE_VERSION,
      outcomes: ["cleared", "hit"],
    });
    expect(sanitizeCollapseReport({ courseVersion: COLLAPSE_COURSE_VERSION, outcomes: ["win"] })).toBeNull();
    expect(sanitizeCollapseReport(null)).toBeNull();
    expect(sanitizeCollapseReport([])).toBeNull();
    expect(
      sanitizeCollapseReport({ courseVersion: COLLAPSE_COURSE_VERSION, outcomes: Array(201).fill("cleared") })
    ).toBeNull();
  });
});
