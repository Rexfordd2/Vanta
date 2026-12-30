import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  MOVE_CUES,
  MOVE_CUE_VERSION,
  MOVE_HUMAN_FLOOR_MS,
  MOVE_RESPONSE_WINDOW_MS,
  MOVE_ROUND_COUNT,
  MOVE_TRIAL_RULES,
  adjudicateMoveOnCue,
  buildMoveCueRounds,
  isMoveOnCueSummary,
  isNeutralMovement,
  moveComparableParts,
  sanitizeMoveCueMode,
  sanitizeMoveOutcomes,
  summarizeMoveOnCue,
} from "@/lib/arena/move-on-cue";
import { buildArenaComparableKey } from "@/lib/arena/result-validity";
import { REACT_DELAY_MAX_MS, REACT_DELAY_MIN_MS } from "@/lib/arena/react-game";
import type { TrialOutcome } from "@/lib/capture/reaction-trial";

const readSrc = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const SEED = "attempt-1";
const rounds = buildMoveCueRounds(SEED);
const allValid = (ms: number): TrialOutcome[] =>
  rounds.map((round) => ({ status: "valid", responseMs: ms, direction: round.cue }));
const generous = { startedAtMs: 0, submittedAtMs: 10 * 60_000 };

describe("move on cue rounds (v2)", () => {
  it("builds the same rounds from the same attempt id, with no repeat cue", () => {
    expect(buildMoveCueRounds(SEED)).toEqual(rounds);
    expect(buildMoveCueRounds("attempt-2")).not.toEqual(rounds);
    expect(rounds).toHaveLength(MOVE_ROUND_COUNT);
    for (let i = 0; i < rounds.length; i += 1) {
      expect(rounds[i]!.delayMs).toBeGreaterThanOrEqual(REACT_DELAY_MIN_MS);
      expect(rounds[i]!.delayMs).toBeLessThanOrEqual(REACT_DELAY_MAX_MS);
      if (i > 0) expect(rounds[i]!.cue).not.toBe(rounds[i - 1]!.cue);
    }
  });

  it("cues only step left, step right and jump", () => {
    expect(MOVE_CUES).toEqual(["left", "right", "up"]);
    for (let n = 0; n < 50; n += 1) {
      for (const round of buildMoveCueRounds(`seed-${n}`)) expect(MOVE_CUES).toContain(round.cue);
    }
  });

  it("keeps the existing game rules for the window and the floor", () => {
    expect(MOVE_TRIAL_RULES).toMatchObject({ windowMs: 2_000, floorMs: 180 });
    expect(MOVE_RESPONSE_WINDOW_MS).toBe(2_000);
    expect(MOVE_HUMAN_FLOOR_MS).toBe(180);
  });

  it("only stands still in the middle", () => {
    const mid = { lane: 0, jump: false, squat: false };
    expect(isNeutralMovement(mid)).toBe(true);
    expect(isNeutralMovement({ ...mid, lane: -1 })).toBe(false);
    expect(isNeutralMovement({ ...mid, jump: true })).toBe(false);
    expect(isNeutralMovement({ ...mid, squat: true })).toBe(false);
  });
});

describe("move on cue summary", () => {
  it("reports valid and invalid rounds, median, best, consistency, false starts, direction and tracking", () => {
    const outcomes: TrialOutcome[] = [
      { status: "valid", responseMs: 400, direction: "left" },
      { status: "valid", responseMs: 360, direction: "right" },
      { status: "valid", responseMs: 480, direction: "up" },
      { status: "wrong_direction", responseMs: 420, direction: "left" },
      { status: "false_start", reason: "before_cue" },
      { status: "tracking_lost" },
    ];
    const summary = summarizeMoveOnCue(outcomes, "visual");
    expect(summary).toMatchObject({
      rulesVersion: MOVE_CUE_VERSION,
      cueMode: "visual",
      trials: 6,
      valid: 3,
      invalid: 3,
      medianMs: 400,
      bestMs: 360,
      falseStarts: 1,
      wrongDirections: 1,
      trackingInterruptions: 1,
      directionAccuracyPct: 75,
      rankingScore: 600,
    });
    expect(isMoveOnCueSummary(summary)).toBe(true);
    expect(isMoveOnCueSummary({ validCount: 3, medianMs: 400 })).toBe(false);
  });

  it("gives no median and no score under three valid rounds", () => {
    const outcomes: TrialOutcome[] = [
      { status: "valid", responseMs: 400, direction: "left" },
      { status: "valid", responseMs: 360, direction: "right" },
      { status: "missed" },
      { status: "missed" },
      { status: "low_confidence", direction: "up", matched: true },
      { status: "frame_gap", gapMs: 300 },
    ];
    expect(summarizeMoveOnCue(outcomes, "visual")).toMatchObject({ medianMs: null, bestMs: null, rankingScore: null });
  });
});

describe("move on cue server check", () => {
  it("accepts an honest report", () => {
    const result = adjudicateMoveOnCue(SEED, allValid(450), generous, "visual");
    expect(result).toMatchObject({ ok: true, summary: { medianMs: 450, valid: MOVE_ROUND_COUNT, cueMode: "visual" } });
  });

  it("turns valid times under the floor into early starts", () => {
    const result = adjudicateMoveOnCue(SEED, allValid(MOVE_HUMAN_FLOOR_MS - 1), generous, "visual");
    expect(result.ok && result.summary.falseStarts).toBe(MOVE_ROUND_COUNT);
    expect(result.ok && result.summary.medianMs).toBeNull();
    expect(result.ok && result.outcomes[0]).toMatchObject({ status: "early", matched: true });
  });

  it("turns valid times past the window into misses", () => {
    const result = adjudicateMoveOnCue(SEED, allValid(MOVE_RESPONSE_WINDOW_MS + 5), generous, "visual");
    expect(result.ok && result.summary.missed).toBe(MOVE_ROUND_COUNT);
  });

  it("refuses a session that ended before its own waits", () => {
    expect(adjudicateMoveOnCue(SEED, allValid(450), { startedAtMs: 0, submittedAtMs: 2_000 }, "visual")).toEqual({
      ok: false,
      reason: "too_fast",
    });
  });

  it("refuses a valid round in a direction other than the cue", () => {
    const outcomes = allValid(450);
    const other = MOVE_CUES.find((cue) => cue !== rounds[0]!.cue)!;
    outcomes[0] = { status: "valid", responseMs: 450, direction: other };
    expect(adjudicateMoveOnCue(SEED, outcomes, generous, "visual")).toEqual({ ok: false, reason: "bad_round" });
  });

  it("refuses a wrong-way round that names the cued direction", () => {
    const outcomes = allValid(450);
    outcomes[0] = { status: "wrong_direction", responseMs: 450, direction: rounds[0]!.cue };
    expect(adjudicateMoveOnCue(SEED, outcomes, generous, "visual")).toEqual({ ok: false, reason: "bad_round" });
  });

  it("refuses an early round whose matched flag disagrees with the cue", () => {
    const outcomes = allValid(450);
    outcomes[0] = { status: "early", responseMs: 90, direction: rounds[0]!.cue, matched: false };
    expect(adjudicateMoveOnCue(SEED, outcomes, generous, "visual")).toEqual({ ok: false, reason: "bad_round" });
  });

  it("counts false starts, tracking loss and stopped rounds as invalid, never as times", () => {
    const outcomes: TrialOutcome[] = [
      { status: "false_start", reason: "before_cue" },
      { status: "false_start", reason: "stale_frame" },
      { status: "false_start", reason: "moving_at_cue" },
      { status: "tracking_lost" },
      { status: "interrupted" },
      { status: "frame_gap", gapMs: 400 },
    ];
    const result = adjudicateMoveOnCue(SEED, outcomes, generous, "visual_sound");
    expect(result).toMatchObject({
      ok: true,
      summary: { valid: 0, invalid: 6, falseStarts: 3, trackingInterruptions: 3, medianMs: null, cueMode: "visual_sound" },
    });
  });

  it("reads only well-formed reports and cue modes", () => {
    expect(sanitizeMoveOutcomes(allValid(400))).toHaveLength(MOVE_ROUND_COUNT);
    expect(sanitizeMoveOutcomes(allValid(400).slice(1))).toBeNull();
    expect(sanitizeMoveOutcomes([...allValid(400).slice(1), { status: "valid", responseMs: "fast", direction: "left" }])).toBeNull();
    expect(sanitizeMoveOutcomes([...allValid(400).slice(1), { status: "wrong_direction", responseMs: 300, direction: "spin" }])).toBeNull();
    expect(sanitizeMoveOutcomes([...allValid(400).slice(1), { status: "valid", reactionMs: 300 }])).toBeNull();
    expect(sanitizeMoveCueMode("visual")).toBe("visual");
    expect(sanitizeMoveCueMode("visual_sound")).toBe("visual_sound");
    expect(sanitizeMoveCueMode("sound_only")).toBeNull();
  });
});

describe("move on cue boards stay apart", () => {
  const key = (gameSlug: string, extra: Record<string, string | number>) =>
    buildArenaComparableKey({
      gameSlug,
      rulesVersion: "r",
      scoringVersion: "s",
      measurementClass: gameSlug === "react" ? "local_device" : "camera_estimated",
      extra,
    });

  it("keeps tap React, body visual and body visual + tone on separate keys", () => {
    const tap = key("react", { rounds: 5 });
    const visual = key("move-on-cue", moveComparableParts("visual"));
    const tone = key("move-on-cue", moveComparableParts("visual_sound"));
    const v1 = key("move-on-cue", { rounds: MOVE_ROUND_COUNT, input: "body", cues: "move-cue-v1" });
    expect(new Set([tap, visual, tone, v1]).size).toBe(4);
    expect(visual).toContain("input=body");
    expect(visual).toContain("trial=choice");
    expect(visual).toContain(`cues=${MOVE_CUE_VERSION}`);
  });
});

describe("move on cue wiring", () => {
  const actions = readSrc("src/app/app/arena-pack-actions.ts");
  const persist = actions.slice(actions.indexOf("export async function persistMoveOnCueAttemptAction"));
  const panel = readSrc("src/components/arena/move-on-cue-play-panel.tsx");
  const hook = readSrc("src/components/arena/use-live-movement-camera.ts");

  it("checks age on save and saves as practice", () => {
    expect(persist).toContain("loadAdultBetaAccess");
    expect(persist).toContain("adjudicateMoveOnCue(\n    row.id");
    expect(persist).toContain("moveComparableParts(cueMode)");
    expect(persist).toContain('score_authority: "practice"');
    expect(persist.slice(0, persist.indexOf("export async function issueArenaPackChallengeAction"))).not.toContain(
      "attachPackMatchResult"
    );
  });

  it("never records and turns the camera off when the screen closes", () => {
    for (const src of [panel, hook]) {
      expect(src).not.toMatch(/MediaRecorder|toDataURL|toBlob|fetch\(|sendBeacon/);
    }
    expect(hook).toContain("audio: false");
    expect(hook).toContain('"visibilitychange"');
    expect(hook).toContain('"pagehide"');
    expect(hook).toContain("disposeVideoPoseLandmarker()");
    expect(hook).toContain("track.stop()");
    expect(panel).toContain("Camera on");
    expect(panel).toMatch(/Clear a space/);
  });

  it("is hidden until both switches are on, then adults-only and solo", async () => {
    const pack = await import("@/lib/arena/game-pack");
    expect(pack.getArenaGameDefinition("move-on-cue")?.availability).toBe("hidden");
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_ENABLE_LIVE_CAMERA", "true");
    vi.stubEnv("NEXT_PUBLIC_ENABLE_LIVE_MOVEMENT_GAMES", "true");
    try {
      const live = await import("@/lib/arena/game-pack");
      const attempt = await import("@/lib/arena/pack-attempt");
      const game = live.getArenaGameDefinition("move-on-cue")!;
      expect(game).toMatchObject({ availability: "live", audience: "adults_beta", supportedMatchTypes: ["solo"] });
      expect(live.listLiveArenaGamePack().some((g) => g.slug === "move-on-cue")).toBe(false);
      expect(live.listArenaPartyGames().some((g) => g.slug === "move-on-cue")).toBe(false);
      const meta = attempt.buildArenaPackMeta({ gameSlug: "move-on-cue" })!;
      expect(meta).toMatchObject({ path: "live_movement", objective: "reaction" });
      expect(meta.comparableKey).toContain("body");
      expect(meta.comparableKey).toContain(MOVE_CUE_VERSION);
      expect(meta.comparableKey).toContain("camera_estimated");
      expect(attempt.formatArenaBoardScore("move-on-cue", 550)).toBe("450 ms");
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
