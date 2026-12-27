import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  MOVE_HUMAN_FLOOR_MS,
  MOVE_RESPONSE_WINDOW_MS,
  MOVE_ROUND_COUNT,
  adjudicateMoveOnCue,
  buildMoveCueRounds,
  isNeutralMovement,
  judgeMove,
  moveFromMovementChange,
  sanitizeMoveOutcomes,
  summarizeMoveAttempt,
  type MoveRoundOutcome,
} from "@/lib/arena/move-on-cue";
import { REACT_DELAY_MAX_MS, REACT_DELAY_MIN_MS } from "@/lib/arena/react-game";

const readSrc = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const allValid = (ms: number): MoveRoundOutcome[] =>
  Array.from({ length: MOVE_ROUND_COUNT }, () => ({ status: "valid", reactionMs: ms }));
const generous = { startedAtMs: 0, submittedAtMs: 10 * 60_000 };

describe("move on cue rounds", () => {
  it("builds the same rounds from the same attempt id, with no repeat cue", () => {
    const a = buildMoveCueRounds("attempt-1");
    expect(buildMoveCueRounds("attempt-1")).toEqual(a);
    expect(buildMoveCueRounds("attempt-2")).not.toEqual(a);
    expect(a).toHaveLength(MOVE_ROUND_COUNT);
    for (let i = 0; i < a.length; i += 1) {
      expect(a[i]!.delayMs).toBeGreaterThanOrEqual(REACT_DELAY_MIN_MS);
      expect(a[i]!.delayMs).toBeLessThanOrEqual(REACT_DELAY_MAX_MS);
      if (i > 0) expect(a[i]!.cue).not.toBe(a[i - 1]!.cue);
    }
  });

  it("judges a move against the cue and the clock", () => {
    expect(judgeMove({ cue: "left", cueAtMs: null, move: "left", moveAtMs: 10 })).toEqual({ status: "false_start" });
    expect(judgeMove({ cue: "left", cueAtMs: 1000, move: "left", moveAtMs: 1100 })).toEqual({ status: "false_start" });
    expect(judgeMove({ cue: "left", cueAtMs: 1000, move: "left", moveAtMs: 1400 })).toEqual({ status: "valid", reactionMs: 400 });
    expect(judgeMove({ cue: "left", cueAtMs: 1000, move: "up", moveAtMs: 1400 })).toEqual({ status: "wrong_move", move: "up" });
    expect(judgeMove({ cue: "left", cueAtMs: 0, move: "left", moveAtMs: MOVE_RESPONSE_WINDOW_MS + 1 })).toEqual({ status: "no_move" });
  });

  it("reads moves away from the middle, not the way back", () => {
    const mid = { lane: 0, jump: false, squat: false };
    expect(moveFromMovementChange(mid, { ...mid, lane: -1 })).toBe("left");
    expect(moveFromMovementChange(mid, { ...mid, lane: 1 })).toBe("right");
    expect(moveFromMovementChange({ ...mid, lane: 1 }, mid)).toBeNull();
    expect(moveFromMovementChange(mid, { ...mid, jump: true })).toBe("up");
    expect(moveFromMovementChange(mid, { ...mid, squat: true })).toBe("down");
    expect(moveFromMovementChange({ ...mid, squat: true }, { ...mid, squat: true })).toBeNull();
    expect(isNeutralMovement(mid)).toBe(true);
    expect(isNeutralMovement({ ...mid, lane: 1 })).toBe(false);
  });

  it("needs three rounds on cue for a median", () => {
    const outcomes: MoveRoundOutcome[] = [
      { status: "valid", reactionMs: 400 },
      { status: "valid", reactionMs: 500 },
      { status: "false_start" },
      { status: "wrong_move", move: "up" },
      { status: "no_move" },
      { status: "no_move" },
    ];
    expect(summarizeMoveAttempt(outcomes)).toMatchObject({ validCount: 2, medianMs: null, rankingScore: null });
    outcomes[5] = { status: "valid", reactionMs: 600 };
    expect(summarizeMoveAttempt(outcomes)).toMatchObject({ validCount: 3, medianMs: 500, rankingScore: 500 });
  });
});

describe("move on cue server check", () => {
  it("accepts an honest report", () => {
    const result = adjudicateMoveOnCue("attempt-1", allValid(450), generous);
    expect(result).toMatchObject({ ok: true, summary: { medianMs: 450, validCount: MOVE_ROUND_COUNT } });
  });

  it("turns guesses under the floor into false starts", () => {
    const result = adjudicateMoveOnCue("attempt-1", allValid(MOVE_HUMAN_FLOOR_MS - 1), generous);
    expect(result.ok && result.summary.falseStarts).toBe(MOVE_ROUND_COUNT);
    expect(result.ok && result.summary.medianMs).toBeNull();
  });

  it("refuses a session that ended before its own waits", () => {
    expect(adjudicateMoveOnCue("attempt-1", allValid(450), { startedAtMs: 0, submittedAtMs: 2_000 })).toEqual({
      ok: false,
      reason: "too_fast",
    });
  });

  it("refuses a wrong move that names the cued move", () => {
    const cue = buildMoveCueRounds("attempt-1")[0]!.cue;
    const outcomes = allValid(450);
    outcomes[0] = { status: "wrong_move", move: cue };
    expect(adjudicateMoveOnCue("attempt-1", outcomes, generous)).toEqual({ ok: false, reason: "bad_round" });
  });

  it("reads only well-formed reports", () => {
    expect(sanitizeMoveOutcomes(allValid(400))).toHaveLength(MOVE_ROUND_COUNT);
    expect(sanitizeMoveOutcomes(allValid(400).slice(1))).toBeNull();
    expect(sanitizeMoveOutcomes([...allValid(400).slice(1), { status: "valid", reactionMs: "fast" }])).toBeNull();
    expect(sanitizeMoveOutcomes([...allValid(400).slice(1), { status: "wrong_move", move: "spin" }])).toBeNull();
  });
});

describe("move on cue wiring", () => {
  const actions = readSrc("src/app/app/arena-pack-actions.ts");
  const persist = actions.slice(actions.indexOf("export async function persistMoveOnCueAttemptAction"));
  const panel = readSrc("src/components/arena/move-on-cue-play-panel.tsx");
  const hook = readSrc("src/components/arena/use-live-movement-camera.ts");

  it("checks age on save and saves as practice", () => {
    expect(persist).toContain("loadAdultBetaAccess");
    expect(persist).toContain("adjudicateMoveOnCue(row.id");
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
      expect(meta.comparableKey).toContain("camera_estimated");
      expect(attempt.formatArenaBoardScore("move-on-cue", 550)).toBe("450 ms");
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
