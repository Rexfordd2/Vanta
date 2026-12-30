import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildCollapseCourse, scoreCollapseRun } from "@/lib/arena/collapse-runner";
import { buildMoveCueRounds, MOVE_ROUND_COUNT } from "@/lib/arena/move-on-cue";
import {
  RANKED_CAMERA_APPROVED,
  UNVERIFIABLE_CLAIMS,
  comparePools,
  competitionPoolKey,
  expectedMeasurementClass,
  poolProblems,
  proposedExpiry,
  validateRankedSubmission,
  type CompetitionPool,
  type GameEvent,
  type RankedGameRules,
  type RankedSubmission,
  type ServerAttemptFacts,
  type ValidationContext,
} from "@/lib/arena/ranked-competition";
import {
  COLLAPSE_RANKED_RULES,
  VANTA_RANKED_RULES,
  collapsePool,
  moveOnCuePool,
  moveOnCueRankedRules,
  reconstructCollapseRun,
  reconstructMoveOnCue,
  tapReactPool,
} from "@/lib/arena/ranked-game-rules";

const root = resolve(__dirname, "../..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

const ATTEMPT_ID = "6a9b7e4c-0d55-4b7e-9d8a-1f0c2e3d4a5b";
const ATHLETE = "athlete-1";
const START = 1_800_000_000_000;

function cleanCollapseEvents(seed = ATTEMPT_ID): GameEvent[] {
  return buildCollapseCourse(seed).map((obstacle, index) => ({
    t: Math.round(obstacle.arriveSec * 1000),
    kind: "obstacle",
    index,
    payload: "cleared",
  }));
}

function attemptFor(rules: RankedGameRules, overrides: Partial<ServerAttemptFacts> = {}): ServerAttemptFacts {
  return {
    id: ATTEMPT_ID,
    athleteId: ATHLETE,
    gameSlug: rules.gameSlug,
    gameBuild: rules.gameBuild,
    rulesetId: rules.rulesetId,
    inputMethod: "body_camera",
    difficulty: "standard",
    cueModality: "visual",
    status: "pending",
    createdAtMs: START,
    expiresAtMs: proposedExpiry(START, rules),
    submissionNonce: "nonce-1",
    ...overrides,
  };
}

function submissionWith(events: GameEvent[], overrides: Partial<RankedSubmission> = {}): RankedSubmission {
  return {
    attemptId: ATTEMPT_ID,
    nonce: "nonce-1",
    inputMethod: "body_camera",
    events,
    tracking: { observedMs: 60_000, lostMs: 0 },
    ...overrides,
  };
}

function context(overrides: Partial<ValidationContext> = {}): ValidationContext {
  return {
    authUserId: ATHLETE,
    adultConfirmedByServer: true,
    nowMs: START + 65_000,
    spentNonces: new Set(),
    rankedCameraApproved: false,
    ...overrides,
  };
}

/** A copy of the collapse rules with an approved-looking threshold, for tests only. */
const reviewedCollapse: RankedGameRules = {
  ...COLLAPSE_RANKED_RULES,
  maxTrackingLossShare: 0.1,
  status: "ready_for_review",
};

describe("ranked camera stays off", () => {
  it("is not approved and no rule set can rank a game", () => {
    expect(RANKED_CAMERA_APPROVED).toBe(false);
    expect(VANTA_RANKED_RULES.every(rules => rules.status === "design_only")).toBe(true);
    expect(VANTA_RANKED_RULES.every(rules => rules.maxTrackingLossShare === null)).toBe(true);
  });

  it("production code does not import the design modules", () => {
    const productionFiles = readdirSync(resolve(root, "src"), { recursive: true })
      .map(String)
      .filter(path => /\.(ts|tsx)$/.test(path) && !path.startsWith("tests") && !path.includes("ranked-"));
    for (const path of productionFiles) {
      const text = read(`src/${path}`);
      expect(text, path).not.toMatch(/ranked-competition|ranked-game-rules/);
    }
  });

  it("current saves still write practice for Collapse Runner and Move on Cue", () => {
    const actions = read("src/app/app/arena-pack-actions.ts");
    const collapse = actions.slice(actions.indexOf("export async function persistCollapseRunnerAttemptAction"));
    const move = actions.slice(actions.indexOf("export async function persistMoveOnCueAttemptAction"));
    expect(collapse.slice(0, collapse.indexOf("export async function", 10))).toContain('score_authority: "practice"');
    expect(move.slice(0, move.indexOf("export async function", 10))).toContain('score_authority: "practice"');
  });

  it("the draft migration is outside the folder that gets applied", () => {
    const applied = readdirSync(resolve(root, "supabase/migrations"));
    expect(applied.some(name => name.includes("ranked_competition"))).toBe(false);
    for (const name of applied) {
      expect(read(`supabase/migrations/${name}`)).not.toMatch(/server_camera_reconstruction|competition_pool_key/);
    }
    const drafts = readdirSync(resolve(root, "docs/scoring/draft-migrations"));
    expect(drafts.length).toBeGreaterThan(0);
    expect(drafts.every(name => name.endsWith(".sql.draft") || name.endsWith(".md"))).toBe(true);
    expect(existsSync(resolve(root, "docs/scoring/ranked-camera-competition.md"))).toBe(true);
  });
});

describe("score taxonomy", () => {
  it("camera inputs are always estimates and never verified", () => {
    expect(expectedMeasurementClass("body_camera")).toBe("camera_estimated");
    expect(expectedMeasurementClass("head_camera")).toBe("camera_estimated");
    expect(expectedMeasurementClass("touch")).toBe("local_device");
    expect(expectedMeasurementClass("connected_hardware")).toBe("connected_hardware");
    expect(expectedMeasurementClass("voice_level")).toBeNull();
    expect(poolProblems({ ...collapsePool(), measurementClass: "camera_verified" })).toContain(
      "camera_verified_not_allowed"
    );
  });

  it("a class that does not match the input is refused", () => {
    expect(poolProblems({ ...collapsePool(), measurementClass: "local_device" })).toContain(
      "class_does_not_match_input"
    );
    expect(poolProblems(collapsePool())).toEqual([]);
    expect(poolProblems(tapReactPool())).toEqual([]);
  });

  it("pool keys are stable, ordered and fit the database column", () => {
    const pool = collapsePool();
    const reordered: CompetitionPool = { ...pool, extra: { lives: 3, seconds: 60 } };
    expect(competitionPoolKey(pool)).toBe(competitionPoolKey(reordered));
    expect(competitionPoolKey(pool).length).toBeLessThanOrEqual(240);
    expect(competitionPoolKey(pool)).toMatch(/^pool-v1\|g=collapse-runner\|/);
  });
});

describe("competitive separation", () => {
  const base = collapsePool();
  const cases: [string, CompetitionPool, string][] = [
    ["touch against camera", { ...base, inputMethod: "touch", measurementClass: "local_device" }, "inputMethod"],
    [
      "camera against connected hardware",
      { ...base, inputMethod: "connected_hardware", measurementClass: "connected_hardware" },
      "inputMethod",
    ],
    ["different game rules", { ...base, rulesetId: "collapse-runner/r2" }, "rulesetId"],
    ["different difficulty", { ...base, difficulty: "hard" }, "difficulty"],
    ["different cue modality", { ...base, cueModality: "audio" }, "cueModality"],
    ["different movement requirements", { ...base, movementSet: "lane-only" }, "movementSet"],
    ["different scoring algorithm", { ...base, scoringVersion: "collapse-score-v2" }, "scoringVersion"],
    ["different game build", { ...base, gameBuild: "collapse-v2" }, "gameBuild"],
    ["different run length", { ...base, extra: { seconds: 90, lives: 3 } }, "extra"],
  ];

  it.each(cases)("%s never shares a board", (_label, other, dimension) => {
    const result = comparePools(base, other);
    expect(result.comparable).toBe(false);
    expect(result.differences).toContain(dimension);
    expect(competitionPoolKey(base)).not.toBe(competitionPoolKey(other));
  });

  it("identical pools do share a board", () => {
    expect(comparePools(base, collapsePool())).toEqual({ comparable: true, differences: [] });
  });

  it("body Move on Cue and tap React never share a board though they use one scale", () => {
    const result = comparePools(moveOnCuePool("visual"), tapReactPool());
    expect(result.comparable).toBe(false);
    expect(result.differences).toEqual(expect.arrayContaining(["inputMethod", "measurementClass", "movementSet"]));
  });

  it("visual and visual-with-sound Move on Cue are separate", () => {
    expect(comparePools(moveOnCuePool("visual"), moveOnCuePool("visual_sound")).comparable).toBe(false);
  });

  it("a pool with a voice level input cannot be ranked at all", () => {
    const voice: CompetitionPool = { ...base, inputMethod: "voice_level", measurementClass: "local_device" };
    expect(poolProblems(voice)).toContain("input_has_no_ranked_class");
    expect(comparePools(voice, voice).comparable).toBe(false);
  });
});

describe("score reconstruction keeps production scoring", () => {
  it("rebuilds Collapse Runner with today's formula", () => {
    const events = cleanCollapseEvents();
    const rebuilt = reconstructCollapseRun(ATTEMPT_ID, events);
    expect(rebuilt).toEqual({
      ok: true,
      score: scoreCollapseRun({ cleared: events.length, livesLeft: 3, escaped: true }),
      durationMs: 60_000,
      eventsUsed: events.length,
    });
  });

  it("refuses an outcome stamped far from its obstacle", () => {
    const events = cleanCollapseEvents();
    events[3] = { ...events[3]!, t: events[3]!.t + 5_000 };
    expect(reconstructCollapseRun(ATTEMPT_ID, events)).toEqual({ ok: false, reason: "event_time_off_course" });
  });

  it("refuses a course with the wrong obstacle count", () => {
    expect(reconstructCollapseRun(ATTEMPT_ID, cleanCollapseEvents().slice(0, 4))).toEqual({
      ok: false,
      reason: "outcome_count",
    });
  });

  it("rebuilds Move on Cue with the React ranking scale", () => {
    const rounds = buildMoveCueRounds(ATTEMPT_ID);
    let t = 0;
    const events: GameEvent[] = rounds.map((round, index) => {
      t += round.delayMs + 400;
      return { t, kind: "trial", index, payload: { status: "valid", responseMs: 400, direction: round.cue } };
    });
    const rebuilt = reconstructMoveOnCue(ATTEMPT_ID, events, "visual");
    expect(rebuilt.ok).toBe(true);
    if (rebuilt.ok) expect(rebuilt.score).toBe(600);
    expect(events).toHaveLength(MOVE_ROUND_COUNT);
  });

  it("refuses Move on Cue answers that came before the cues could have shown", () => {
    const rounds = buildMoveCueRounds(ATTEMPT_ID);
    const events: GameEvent[] = rounds.map((round, index) => ({
      t: index * 10,
      kind: "trial",
      index,
      payload: { status: "valid", responseMs: 400, direction: round.cue },
    }));
    expect(reconstructMoveOnCue(ATTEMPT_ID, events, "visual")).toEqual({ ok: false, reason: "too_fast" });
  });
});

describe("server validation", () => {
  const rules = COLLAPSE_RANKED_RULES;

  it("a clean camera run is valid but stays practice", () => {
    const result = validateRankedSubmission(context(), attemptFor(rules), submissionWith(cleanCollapseEvents()), {
      ...rules,
      maxTrackingLossShare: 0.1,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.tier).toBe("practice");
    expect(result.heldBack).toEqual(expect.arrayContaining(["rules_not_ready", "ranked_camera_not_approved"]));
    expect(result.unverifiable).toEqual(UNVERIFIABLE_CLAIMS);
  });

  it("even reviewed rules stay practice while ranked camera is not approved", () => {
    const result = validateRankedSubmission(
      context(),
      attemptFor(reviewedCollapse),
      submissionWith(cleanCollapseEvents()),
      reviewedCollapse
    );
    expect(result.ok && result.tier).toBe("practice");
  });

  it("ignores the client's own score and only flags a mismatch", () => {
    const result = validateRankedSubmission(
      context(),
      attemptFor(reviewedCollapse),
      submissionWith(cleanCollapseEvents(), { claimedScore: 999_999 }),
      reviewedCollapse
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.score).not.toBe(999_999);
    expect(result.flags).toContain("client_score_mismatch");
  });

  const reject: [string, Partial<ValidationContext>, Partial<ServerAttemptFacts>, Partial<RankedSubmission>, string][] = [
    ["signed out", { authUserId: null }, {}, {}, "unauthenticated"],
    ["someone else's attempt", { authUserId: "athlete-2" }, {}, {}, "not_owner"],
    ["not confirmed adult", { adultConfirmedByServer: false }, {}, {}, "not_adult"],
    ["already scored", {}, { status: "finalized" }, {}, "not_pending"],
    ["expired session", { nowMs: START + 60_000 + 120_001 + 1 }, {}, {}, "expired"],
    ["wrong nonce", {}, {}, { nonce: "other" }, "nonce_mismatch"],
    ["nonce already spent", { spentNonces: new Set(["nonce-1"]) }, {}, {}, "duplicate_submission"],
    ["touch input on a camera-only game", {}, { inputMethod: "touch" }, { inputMethod: "touch" }, "input_not_allowed"],
    ["input switched after start", {}, {}, { inputMethod: "touch" }, "input_mismatch"],
    ["ruleset changed after start", {}, { rulesetId: "collapse-runner/r0" }, {}, "ruleset_mismatch"],
    ["game build changed", {}, { gameBuild: "collapse-v0" }, {}, "build_mismatch"],
    ["no tracking report", {}, {}, { tracking: null }, "tracking_missing"],
    ["too much lost tracking", {}, {}, { tracking: { observedMs: 60_000, lostMs: 30_000 } }, "tracking_incomplete"],
    ["submitted before the run could finish", { nowMs: START + 30_000 }, {}, {}, "server_clock_too_short"],
  ];

  it.each(reject)("rejects: %s", (_label, ctx, attempt, submission, reason) => {
    const result = validateRankedSubmission(
      context(ctx),
      attemptFor(reviewedCollapse, attempt),
      submissionWith(cleanCollapseEvents(), submission),
      reviewedCollapse
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reasons).toContain(reason);
  });

  it("rejects events out of order", () => {
    const events = cleanCollapseEvents();
    [events[1], events[2]] = [events[2]!, events[1]!];
    const result = validateRankedSubmission(context(), attemptFor(reviewedCollapse), submissionWith(events), reviewedCollapse);
    expect(result.ok === false && result.reasons).toContain("events_out_of_order");
  });

  it("rejects an event stamped after the server received the run", () => {
    const events = cleanCollapseEvents();
    events.push({ t: 70_000, kind: "obstacle", index: events.length, payload: "cleared" });
    const result = validateRankedSubmission(context(), attemptFor(reviewedCollapse), submissionWith(events), reviewedCollapse);
    expect(result.ok === false && result.reasons).toContain("event_after_submission");
  });

  it("rejects malformed events and too many events", () => {
    const bad = validateRankedSubmission(
      context(),
      attemptFor(reviewedCollapse),
      submissionWith([{ t: Number.NaN, kind: "obstacle", index: 0 }]),
      reviewedCollapse
    );
    expect(bad.ok === false && bad.reasons).toContain("bad_event");
    const many = Array.from({ length: 201 }, (_, index) => ({ t: index, kind: "obstacle", index }));
    const flood = validateRankedSubmission(context(), attemptFor(reviewedCollapse), submissionWith(many), reviewedCollapse);
    expect(flood.ok === false && flood.reasons).toContain("too_many_events");
  });

  it("a camera attempt with no approved tracking threshold cannot pass", () => {
    const result = validateRankedSubmission(context(), attemptFor(rules), submissionWith(cleanCollapseEvents()), rules);
    expect(result.ok === false && result.reasons).toContain("tracking_threshold_unapproved");
  });

  it("collects every reason for the audit trail", () => {
    const result = validateRankedSubmission(
      context({ authUserId: null, adultConfirmedByServer: false }),
      attemptFor(reviewedCollapse, { status: "failed" }),
      submissionWith(cleanCollapseEvents(), { nonce: "x" }),
      reviewedCollapse
    );
    expect(result.ok === false && result.reasons).toEqual(
      expect.arrayContaining(["unauthenticated", "not_adult", "not_pending", "nonce_mismatch"])
    );
  });

  it("Move on Cue rules carry the cue mode in the ruleset", () => {
    expect(moveOnCueRankedRules("visual").rulesetId).not.toBe(moveOnCueRankedRules("visual_sound").rulesetId);
  });
});
