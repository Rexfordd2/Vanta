"use server";

import { getTrainingGameScoreForAthleteAction } from "@/app/app/actions";
import { startJustLiftArenaAttemptAction } from "@/app/app/arena-just-lift-actions";
import { issueArenaChallengeFromAttemptAction } from "@/app/app/arena-challenge-actions";
import { isArenaCameraGameSlug, isArenaPackSlug } from "@/lib/arena/game-definition";
import { getArenaGameDefinition, optionForArenaGame } from "@/lib/arena/game-pack";
import {
  JUST_LIFT_GAME_SLUG,
  isJustLiftLoadClass,
  isJustLiftObjective,
  isJustLiftPath,
  type JustLiftLoadClass,
  type JustLiftObjective,
  type JustLiftPath,
} from "@/lib/arena/just-lift";
import { getArenaMatch, getArenaRoom, listArenaMatchPlayers, listArenaMatchResults } from "@/lib/arena/match-service";
import {
  canIssueArenaChallengeFromAttempt,
  lockPlayToChallengeMatch,
} from "@/lib/arena/challenge-ui";
import { arenaMeasurementLabel } from "@/lib/arena/measurement-class";
import {
  ARENA_PARTY_UNSCORED_COPY,
  arenaFailedAttemptView,
  type ArenaFailedAttemptView,
} from "@/lib/arena/party-ui";
import {
  arenaPackPlayHref,
  buildArenaPackMeta,
  collapseComparableParts,
  findPreviousPackBest,
  packAttemptName,
  packPersonalBestStatus,
  parseArenaPackMeta,
  pickArenaPackScore,
  sanitizeReactRounds,
  type ArenaPackMeta,
} from "@/lib/arena/pack-attempt";
import {
  adjudicateReactRounds,
  isCompleteReactSession,
  medianReactMs,
  reactRankingScore,
  summarizeReactAttempt,
  type ReactRoundOutcome,
} from "@/lib/arena/react-game";
import { buildValidArenaResult } from "@/lib/arena/result-validity";
import { adultBetaAccess, ageBandFromSettings, type AdultBetaAccess } from "@/lib/arena/adult-beta-access";
import {
  COLLAPSE_RUNNER_SLUG,
  adjudicateCollapseRun,
  sanitizeCollapseReport,
  type CollapseOutcome,
  type CollapseRunSummary,
} from "@/lib/arena/collapse-runner";
import {
  MOVE_ON_CUE_SLUG,
  MOVE_ROUND_COUNT,
  adjudicateMoveOnCue,
  isMoveOnCueSummary,
  moveComparableParts,
  sanitizeMoveCueMode,
  sanitizeMoveOutcomes,
  type LegacyMoveAttemptSummary,
  type MoveCueMode,
  type MoveOnCueSummary,
} from "@/lib/arena/move-on-cue";
import type { TrialOutcome } from "@/lib/capture/reaction-trial";
import type { ChallengeAttemptSource } from "@/lib/game/challenge-attempts";
import { getTrainingGameChallenge } from "@/lib/game/training-game-config";
import type {
  ChallengeAttemptScoreAuthority,
  ChallengeAttemptScoreStatus,
  Json,
} from "@/lib/supabase/database.types";
import { finalizeArenaMatchResult } from "@/lib/supabase/repositories/arena-matches";
import { getServerScoreWriter } from "@/lib/supabase/server-writer";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";

type ChallengeAttemptRow = {
  id: string;
  athlete_id: string;
  rep_analysis_id: string | null;
  rep_capture_id: string | null;
  challenge_slug: string;
  challenge_name: string;
  exercise_type: string;
  target_bpm: number;
  rhythm_score: number | null;
  tempo_accuracy: number | null;
  movement_score: number | null;
  velocity_avg_mps: number | null;
  source: ChallengeAttemptSource;
  confidence: number;
  raw_output: Json;
  created_at: string;
  updated_at: string;
  score_authority?: ChallengeAttemptScoreAuthority;
  score_status?: ChallengeAttemptScoreStatus;
};

type PackRaw = {
  schema?: "training_game_attempt_v1";
  modeId?: string;
  challengeId?: string;
  challengeSlug?: string;
  movementId?: string;
  repCaptureId?: string;
  status?: "capturing" | "processing" | "complete" | "failed";
  startedAt?: string;
  completedAt?: string;
  totalScore?: number | null;
  arena?: ArenaPackMeta & {
    measurementClass?: string;
    react?: {
      rounds: ReactRoundOutcome[];
      medianMs: number | null;
      rankingScore: number | null;
    };
    collapse?: {
      outcomes: CollapseOutcome[];
      summary: CollapseRunSummary;
    };
    moveOnCue?: {
      outcomes: TrialOutcome[] | unknown[];
      summary: MoveOnCueSummary | LegacyMoveAttemptSummary;
      cueMode?: MoveCueMode;
    };
  };
};

function parseRaw(raw: Json): PackRaw {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as PackRaw;
}

async function getAuthenticatedUser() {
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    throw new Error("Not authenticated");
  }
  return { supabase, user };
}

async function loadAdultBetaAccess(
  supabase: Awaited<ReturnType<typeof createSupabaseServerComponentClient>>,
  userId: string
): Promise<AdultBetaAccess> {
  try {
    const { data } = await supabase
      .from("athlete_profiles")
      .select("settings")
      .eq("id", userId)
      .maybeSingle();
    return adultBetaAccess(ageBandFromSettings(data?.settings));
  } catch {
    return adultBetaAccess(null);
  }
}

/** Whether the signed-in athlete may open an adults-only beta game. */
export async function getArenaAdultBetaAccessAction(): Promise<AdultBetaAccess> {
  const { supabase, user } = await getAuthenticatedUser();
  return loadAdultBetaAccess(supabase, user.id);
}

function packSlug(meta: ArenaPackMeta): string {
  return `${meta.gameSlug}:arena:${meta.optionId ?? meta.exerciseType}`;
}

function captureHrefForPack(meta: ArenaPackMeta, attemptId: string): string {
  const params = new URLSearchParams({
    movement: meta.movementId,
    gameModeId: meta.gameModeId,
    challengeId: meta.challengeId ?? "",
    attemptId,
    arenaGame: meta.gameSlug,
    capture: "open",
  });
  if (meta.targetBpm != null) params.set("targetBpm", String(meta.targetBpm));
  return `/app/grade?${params.toString()}`;
}

function displayPackScore(gameSlug: string, score: number | null, medianMs: number | null): string {
  if (gameSlug === "react" || gameSlug === MOVE_ON_CUE_SLUG) {
    if (medianMs == null) return "—";
    return `${medianMs.toLocaleString("en-US")} ms`;
  }
  if (score == null) return "—";
  if (gameSlug === COLLAPSE_RUNNER_SLUG) return `${Math.round(score)} pts`;
  return Number.isInteger(score) ? String(score) : score.toFixed(1);
}

function comparablePartsForMeta(meta: ArenaPackMeta): Record<string, string | number | null | undefined> {
  if (meta.gameSlug === "react") return { rounds: 5 };
  if (meta.gameSlug === "collapse-runner") return collapseComparableParts();
  if (meta.gameSlug === MOVE_ON_CUE_SLUG) return moveComparableParts();
  if (meta.gameSlug === "flight" || meta.gameSlug === "launch") {
    return { movement: meta.movementId, component: meta.optionId };
  }
  if (meta.gameSlug === "beat-drop") {
    return {
      movement: meta.exerciseType,
      objective: "rhythm",
      ...(meta.targetBpm != null ? { bpm: meta.targetBpm } : {}),
    };
  }
  return { movement: meta.exerciseType };
}

async function assertMatchTurn(input: {
  matchId?: string | null;
  userId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!input.matchId) return { ok: true };
  const { supabase } = await getAuthenticatedUser();
  try {
    const match = await getArenaMatch(supabase, input.matchId);
    if (match?.room_id) {
      const room = await getArenaRoom(supabase, match.room_id);
      if (
        room?.status === "live" &&
        room.current_turn_athlete_id &&
        room.current_turn_athlete_id !== input.userId
      ) {
        return { ok: false, error: "Wait — you're not up yet." };
      }
      const results = await listArenaMatchResults(supabase, match.id);
      if (results.some((row) => row.athlete_id === input.userId)) {
        return { ok: false, error: "Your score is already on the board." };
      }
    }
  } catch {
    // Match/room tables may not exist in this environment.
  }
  return { ok: true };
}

export async function startArenaPackAttemptAction(input: {
  gameSlug: string;
  optionId?: string | null;
  matchId?: string | null;
  roomId?: string | null;
  eventId?: string | null;
  targetBpm?: number | null;
}): Promise<{ ok: true; attemptId: string; playHref: string } | { ok: false; error: string }> {
  const { supabase, user } = await getAuthenticatedUser();
  let gameSlug = input.gameSlug;
  let optionId = input.optionId;
  let targetBpm = input.targetBpm;

  if (input.matchId) {
    try {
      const match = await getArenaMatch(supabase, input.matchId);
      if (!match) {
        return { ok: false, error: "This challenge is no longer active." };
      }
      const players = await listArenaMatchPlayers(supabase, match.id);
      const results = await listArenaMatchResults(supabase, match.id);
      const locked = lockPlayToChallengeMatch({
        athleteId: user.id,
        matchStatus: match.status,
        gameSlug: match.game_slug,
        rulesSnapshot: match.rules_snapshot,
        playerIds: players.map((player) => player.athlete_id),
        alreadyScored: results.some((row) => row.athlete_id === user.id),
        clientGameSlug: gameSlug,
      });
      if (!locked.ok) return locked;
      gameSlug = locked.rules.gameSlug;
      optionId = locked.rules.optionId;
      targetBpm = locked.rules.targetBpm;
    } catch {
      return { ok: false, error: "This challenge is no longer active." };
    }
  }

  if (!isArenaPackSlug(gameSlug) || gameSlug === JUST_LIFT_GAME_SLUG) {
    return { ok: false, error: "Unknown Arena game." };
  }
  const game = getArenaGameDefinition(gameSlug);
  if (!game || game.availability !== "live") {
    return { ok: false, error: "This game is not live." };
  }
  if (game.audience === "adults_beta") {
    if (input.matchId || input.roomId || input.eventId) {
      return { ok: false, error: "This beta game is solo play only." };
    }
    const access = await loadAdultBetaAccess(supabase, user.id);
    if (!access.allowed) return { ok: false, error: access.message };
  }
  const meta = buildArenaPackMeta({
    gameSlug,
    optionId,
    matchId: input.matchId,
    roomId: input.roomId,
    eventId: input.eventId,
    targetBpm,
  });
  if (!meta) return { ok: false, error: "Choose a supported movement." };

  const option = meta.optionId ? optionForArenaGame(meta.gameSlug, meta.optionId) : null;
  const challenge =
    meta.challengeId && meta.gameModeId
      ? getTrainingGameChallenge(meta.gameModeId, meta.challengeId)
      : null;
  if (game.options.length > 0 && !challenge) {
    return { ok: false, error: "That movement is not available." };
  }

  const turn = await assertMatchTurn({ matchId: input.matchId, userId: user.id });
  if (!turn.ok) return turn;

  const startedAt = new Date().toISOString();
  const { data, error } = await getServerScoreWriter(supabase)
    .from("challenge_attempts")
    .insert({
      athlete_id: user.id,
      arena_match_id: input.matchId ?? null,
      rep_analysis_id: null,
      challenge_slug: packSlug(meta),
      challenge_name: packAttemptName(game, option),
      exercise_type: meta.exerciseType,
      target_bpm: meta.targetBpm ?? challenge?.targetBpm ?? 0,
      source: "heuristic",
      confidence: 0,
      raw_output: {
        schema: "training_game_attempt_v1",
        modeId: meta.gameModeId,
        challengeId: meta.challengeId,
        challengeSlug: challenge?.slug ?? meta.gameSlug,
        movementId: meta.movementId,
        status: "capturing",
        startedAt,
        arena: meta,
      } as Json,
    })
    .select("*")
    .single<ChallengeAttemptRow>();

  if (error || !data) {
    return { ok: false, error: "Could not start this attempt." };
  }

  return {
    ok: true,
    attemptId: data.id,
    playHref: arenaPackPlayHref(meta.gameSlug, data.id),
  };
}

export async function startArenaAttemptFromRulesAction(input: {
  gameSlug: string;
  path?: string;
  optionId?: string | null;
  exerciseType?: string;
  objective?: string;
  loadClass?: string;
  challengeId?: string | null;
  targetBpm?: number | null;
  matchId?: string | null;
  roomId?: string | null;
  eventId?: string | null;
}): Promise<{ ok: true; attemptId: string; playHref: string } | { ok: false; error: string }> {
  if (input.gameSlug === JUST_LIFT_GAME_SLUG) {
    const path: JustLiftPath = isJustLiftPath(input.path ?? "")
      ? (input.path as JustLiftPath)
      : "quick";
    const objective: JustLiftObjective | undefined = isJustLiftObjective(input.objective ?? "")
      ? (input.objective as JustLiftObjective)
      : undefined;
    const loadClass: JustLiftLoadClass | undefined = isJustLiftLoadClass(input.loadClass ?? "")
      ? (input.loadClass as JustLiftLoadClass)
      : undefined;
    const created = await startJustLiftArenaAttemptAction({
      path,
      exerciseType: input.exerciseType,
      objective,
      loadClass,
      challengeId: input.challengeId,
      targetBpm: input.targetBpm,
      matchId: input.matchId,
      roomId: input.roomId,
      eventId: input.eventId,
    });
    if (!created.ok) return created;
    return {
      ok: true,
      attemptId: created.attemptId,
      playHref: `/app/arena/games/just-lift/attempt/${created.attemptId}`,
    };
  }
  return startArenaPackAttemptAction({
    gameSlug: input.gameSlug,
    optionId: input.optionId,
    matchId: input.matchId,
    roomId: input.roomId,
    eventId: input.eventId,
    targetBpm: input.targetBpm,
  });
}

export type ArenaPackAttemptView = {
  attemptId: string;
  gameSlug: string;
  gameName: string;
  challengeName: string;
  captureHref: string | null;
  playKind: "camera" | "react" | "collapse_runner" | "move_on_cue";
  repCaptureId: string | null;
  status: string;
  instructions: string;
};

export async function getArenaPackAttemptAction(
  attemptId: string
): Promise<ArenaPackAttemptView | null> {
  const { supabase, user } = await getAuthenticatedUser();
  const { data } = await supabase
    .from("challenge_attempts")
    .select("*")
    .eq("id", attemptId)
    .eq("athlete_id", user.id)
    .maybeSingle<ChallengeAttemptRow>();
  if (!data) return null;
  const raw = parseRaw(data.raw_output);
  const meta = parseArenaPackMeta(raw as Record<string, unknown>);
  if (!meta) return null;
  const game = getArenaGameDefinition(meta.gameSlug);
  if (!game) return null;
  return {
    attemptId: data.id,
    gameSlug: meta.gameSlug,
    gameName: game.name,
    challengeName: data.challenge_name,
    captureHref: isArenaCameraGameSlug(meta.gameSlug)
      ? captureHrefForPack(meta, data.id)
      : null,
    playKind:
      meta.gameSlug === "react"
        ? "react"
        : meta.gameSlug === COLLAPSE_RUNNER_SLUG
          ? "collapse_runner"
          : meta.gameSlug === MOVE_ON_CUE_SLUG
            ? "move_on_cue"
            : "camera",
    repCaptureId: data.rep_capture_id ?? raw.repCaptureId ?? null,
    status: raw.status ?? "capturing",
    instructions: game.instructions,
  };
}

export type ArenaPackResultView = {
  attemptId: string;
  gameSlug: string;
  gameName: string;
  challengeName: string;
  optionLabel: string | null;
  score: number | null;
  displayScore: string;
  prStatus: ReturnType<typeof packPersonalBestStatus>;
  previousBest: number | null;
  measurementClass: string;
  measurementLabel: string;
  primaryCue: string;
  safetyCopy: string;
  limitations: readonly string[];
  shareText: string;
  rematchHref: string;
  captureHref: string | null;
  comparableKey: string;
  matchId: string | null;
  roomId: string | null;
  eventId: string | null;
  medianMs: number | null;
  techniqueScore: number | null;
  rematch: {
    gameSlug: string;
    optionId: string | null;
    targetBpm: number | null;
  };
  canChallenge: boolean;
  /** Body reaction trials (Move on Cue): the camera-estimated breakdown. */
  bodyReaction?: BodyReactionResultView | null;
};

export type BodyReactionResultView = {
  /** Always "Camera-estimated response time": not a laboratory reaction time. */
  label: string;
  measurementSource: string;
  cueMode: MoveCueMode;
  trials: number;
  valid: number;
  invalid: number;
  medianMs: number | null;
  bestMs: number | null;
  consistencyMs: number | null;
  falseStarts: number;
  wrongDirections: number;
  missed: number;
  lowConfidence: number;
  trackingInterruptions: number;
  directionAccuracyPct: number | null;
};

function toAttemptLike(row: ChallengeAttemptRow) {
  return {
    id: row.id,
    challengeName: row.challenge_name,
    exerciseType: row.exercise_type,
    rhythmScore: row.rhythm_score,
    movementScore: row.movement_score,
    rawOutput: parseRaw(row.raw_output) as Record<string, unknown>,
  };
}

function packResultView(input: {
  row: ChallengeAttemptRow;
  meta: ArenaPackMeta;
  valid: Extract<ReturnType<typeof buildValidArenaResult>, { ok: true }>;
  previousBest: number | null;
  captureHref: string | null;
  medianMs: number | null;
  techniqueScore: number | null;
}): ArenaPackResultView {
  const game = getArenaGameDefinition(input.meta.gameSlug)!;
  const option = input.meta.optionId
    ? optionForArenaGame(input.meta.gameSlug, input.meta.optionId)
    : null;
  return {
    attemptId: input.row.id,
    gameSlug: input.meta.gameSlug,
    gameName: game.name,
    challengeName: input.row.challenge_name,
    optionLabel: option?.label ?? null,
    score: input.valid.score,
    displayScore: displayPackScore(input.meta.gameSlug, input.valid.score, input.medianMs),
    prStatus: packPersonalBestStatus({
      score: input.valid.score,
      previousBest: input.previousBest,
    }),
    previousBest: input.previousBest,
    measurementClass: input.valid.measurementClass,
    measurementLabel: arenaMeasurementLabel(input.valid.measurementClass),
    primaryCue: game.instructions,
    safetyCopy: game.safetyConstraints[0] ?? "",
    limitations: game.honestLimitations,
    shareText: [
      `VANTA ARENA · ${game.name.toUpperCase()}`,
      input.valid.score == null
        ? "No score"
        : `Score ${displayPackScore(input.meta.gameSlug, input.valid.score, input.medianMs)}`,
      arenaMeasurementLabel(input.valid.measurementClass),
    ].join("\n"),
    rematchHref: game.href ?? "/app/arena",
    captureHref: input.captureHref,
    comparableKey: input.valid.comparableKey,
    matchId: input.meta.matchId,
    roomId: input.meta.roomId,
    eventId: input.meta.eventId,
    medianMs: input.medianMs,
    techniqueScore: input.techniqueScore,
    rematch: {
      gameSlug: input.meta.gameSlug,
      optionId: input.meta.optionId,
      targetBpm: input.meta.targetBpm,
    },
    canChallenge: canIssueArenaChallengeFromAttempt({
      source: input.row.source,
      score: input.valid.score,
      measurementClass: input.valid.measurementClass,
    }).ok,
  };
}

async function attachPackMatchResult(input: {
  matchId: string | null;
  attemptId: string;
}): Promise<void> {
  if (!input.matchId) return;
  const { supabase } = await getAuthenticatedUser();
  await finalizeArenaMatchResult(supabase, {
    matchId: input.matchId,
    challengeAttemptId: input.attemptId,
  });
}

async function previousBestForKey(
  athleteId: string,
  comparableKey: string,
  excludeAttemptId: string
) {
  const { supabase } = await getAuthenticatedUser();
  const { data: peerRows } = await supabase
    .from("challenge_attempts")
    .select("*")
    .eq("athlete_id", athleteId)
    .order("created_at", { ascending: false })
    .limit(200);
  return findPreviousPackBest({
    attempts: ((peerRows ?? []) as ChallengeAttemptRow[]).map(toAttemptLike),
    comparableKey,
    excludeAttemptId,
  });
}

async function completeCameraPackFromRow(
  row: ChallengeAttemptRow,
  meta: ArenaPackMeta,
  captureHref: string
): Promise<{ ok: true; status: "complete"; result: ArenaPackResultView }> {
  const { supabase } = await getAuthenticatedUser();
  const game = getArenaGameDefinition(meta.gameSlug);
  if (!game) throw new Error("Unknown game.");
  const score = pickArenaPackScore({
    gameSlug: meta.gameSlug,
    rhythmScore: row.rhythm_score,
    movementScore: row.movement_score,
  });
  const measurementClass = score == null ? "unavailable" : "camera_estimated";
  const valid = buildValidArenaResult({
    gameSlug: meta.gameSlug,
    score,
    measurementClass,
    scoringVersion: meta.scoringVersion,
    rulesVersion: meta.rulesVersion,
    challengeAttemptId: row.id,
    comparableKeyParts: comparablePartsForMeta(meta),
  });
  if (!valid.ok) throw new Error("Could not validate score.");

  const previousBest = await previousBestForKey(row.athlete_id, valid.comparableKey, row.id);
  const nowIso = new Date().toISOString();
  const mergedRaw: PackRaw = {
    ...parseRaw(row.raw_output),
    schema: "training_game_attempt_v1",
    status: "complete",
    completedAt: nowIso,
    totalScore: valid.score,
    arena: { ...meta, comparableKey: valid.comparableKey, measurementClass: valid.measurementClass },
  };
  if (row.score_status !== "finalized") {
    const { error: finalizeError } = await getServerScoreWriter(supabase)
      .from("challenge_attempts")
      .update({
        confidence: valid.score != null ? 1 : row.confidence,
        raw_output: mergedRaw as Json,
        score_authority: "server_analysis",
        score_status: valid.score == null ? "failed" : "finalized",
        updated_at: nowIso,
      })
      .eq("id", row.id)
      .eq("athlete_id", row.athlete_id);
    if (finalizeError) {
      throw new Error("This capture can't be scored for this attempt. Start a new attempt.");
    }
  }
  try {
    if (valid.score != null) {
      await attachPackMatchResult({
        matchId: meta.matchId,
        attemptId: row.id,
      });
    }
  } catch {
    throw new Error("Could not post this score to the challenge.");
  }

  return {
    ok: true,
    status: "complete",
    result: packResultView({
      row,
      meta,
      valid,
      previousBest: previousBest?.score ?? null,
      captureHref,
      medianMs: null,
      techniqueScore: row.movement_score,
    }),
  };
}

export async function finalizeArenaPackAttemptAction(
  attemptId: string
): Promise<
  | { ok: true; status: "pending"; attemptId: string; repCaptureId: string | null }
  | ArenaFailedAttemptView
  | { ok: true; status: "complete"; result: ArenaPackResultView }
  | { ok: false; error: string }
> {
  const { supabase, user } = await getAuthenticatedUser();
  const { data: row } = await supabase
    .from("challenge_attempts")
    .select("*")
    .eq("id", attemptId)
    .eq("athlete_id", user.id)
    .maybeSingle<ChallengeAttemptRow>();
  if (!row) return { ok: false, error: "Attempt not found." };

  const raw = parseRaw(row.raw_output);
  const meta = parseArenaPackMeta(raw as Record<string, unknown>);
  if (!meta) return { ok: false, error: "This attempt is not an Arena pack score." };
  if (meta.gameSlug === "react") {
    const react = raw.arena?.react;
    if (raw.status === "complete" && react) {
      const valid = buildValidArenaResult({
        gameSlug: "react",
        score: react.rankingScore,
        measurementClass: react.rankingScore == null ? "unavailable" : "local_device",
        scoringVersion: meta.scoringVersion,
        rulesVersion: meta.rulesVersion,
        challengeAttemptId: row.id,
        comparableKeyParts: { rounds: 5 },
      });
      if (!valid.ok) return { ok: false, error: "Could not validate React score." };
      const previousBest = await previousBestForKey(
        row.athlete_id,
        valid.comparableKey,
        row.id
      );
      return {
        ok: true,
        status: "complete",
        result: packResultView({
          row,
          meta,
          valid,
          previousBest: previousBest?.score ?? null,
          captureHref: null,
          medianMs: react.medianMs,
          techniqueScore: null,
        }),
      };
    }
    return { ok: true, status: "pending", attemptId, repCaptureId: null };
  }

  if (meta.gameSlug === MOVE_ON_CUE_SLUG) {
    const moveOnCue = raw.arena?.moveOnCue;
    if (raw.status === "complete" && moveOnCue) {
      const summary = moveOnCue.summary;
      const v2 = isMoveOnCueSummary(summary);
      const cueMode = v2 ? summary.cueMode : null;
      const valid = buildValidArenaResult({
        gameSlug: MOVE_ON_CUE_SLUG,
        score: summary.rankingScore,
        measurementClass: summary.rankingScore == null ? "unavailable" : "camera_estimated",
        scoringVersion: meta.scoringVersion,
        rulesVersion: meta.rulesVersion,
        challengeAttemptId: row.id,
        comparableKeyParts: cueMode
          ? moveComparableParts(cueMode)
          : { rounds: MOVE_ROUND_COUNT, input: "body", cues: "move-cue-v1" },
      });
      if (!valid.ok) return { ok: false, error: "Could not read these rounds." };
      const previousBest = await previousBestForKey(row.athlete_id, valid.comparableKey, row.id);
      return {
        ok: true,
        status: "complete",
        result: moveOnCueResultView({
          row,
          meta,
          valid,
          summary,
          previousBest: previousBest?.score ?? null,
        }),
      };
    }
    return { ok: true, status: "pending", attemptId, repCaptureId: null };
  }

  if (meta.gameSlug === COLLAPSE_RUNNER_SLUG) {
    const collapse = raw.arena?.collapse;
    if (raw.status === "complete" && collapse) {
      const valid = buildValidArenaResult({
        gameSlug: COLLAPSE_RUNNER_SLUG,
        score: collapse.summary.score,
        measurementClass: "camera_estimated",
        scoringVersion: meta.scoringVersion,
        rulesVersion: meta.rulesVersion,
        challengeAttemptId: row.id,
        comparableKeyParts: collapseComparableParts(),
      });
      if (!valid.ok) return { ok: false, error: "Could not read this run." };
      const previousBest = await previousBestForKey(row.athlete_id, valid.comparableKey, row.id);
      return {
        ok: true,
        status: "complete",
        result: collapseResultView({
          row,
          meta,
          valid,
          summary: collapse.summary,
          previousBest: previousBest?.score ?? null,
        }),
      };
    }
    return { ok: true, status: "pending", attemptId, repCaptureId: null };
  }

  const captureHref = captureHrefForPack(meta, attemptId);
  if (row.score_status === "finalized") {
    try {
      return await completeCameraPackFromRow(row, meta, captureHref);
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "Could not validate score.",
      };
    }
  }
  if (row.score_status === "failed") {
    return arenaFailedAttemptView({
      gameSlug: meta.gameSlug,
      roomId: meta.roomId,
      message: meta.roomId ? ARENA_PARTY_UNSCORED_COPY : "No score for this attempt. Start a new attempt.",
    });
  }

  const repCaptureId = row.rep_capture_id ?? null;
  if (!repCaptureId) {
    return { ok: true, status: "pending", attemptId, repCaptureId: null };
  }

  const score = await getTrainingGameScoreForAthleteAction(repCaptureId);
  if (!score || (score.status !== "complete" && score.status !== "failed")) {
    return { ok: true, status: "pending", attemptId, repCaptureId };
  }
  const writer = getServerScoreWriter(supabase);
  if (score.status === "failed") {
    await writer
      .from("challenge_attempts")
      .update({
        confidence: 0,
        raw_output: {
          ...raw,
          schema: "training_game_attempt_v1",
          status: "failed",
          completedAt: new Date().toISOString(),
          totalScore: null,
          arena: meta,
        } as Json,
        score_authority: "server_analysis",
        score_status: "failed",
        updated_at: new Date().toISOString(),
      })
      .eq("id", attemptId)
      .eq("athlete_id", user.id);
    return arenaFailedAttemptView({
      gameSlug: meta.gameSlug,
      roomId: meta.roomId,
      message: meta.roomId ? ARENA_PARTY_UNSCORED_COPY : score.feedback.summary,
    });
  }

  const source: ChallengeAttemptSource =
    score.metrics.averageVelocity != null ? "pose" : row.source === "demo" ? "demo" : "pose";
  const nowIso = new Date().toISOString();
  await writer
    .from("challenge_attempts")
    .update({
      movement_score: score.metrics.formScore ?? score.metrics.totalScore ?? null,
      rhythm_score: score.metrics.rhythmScore ?? null,
      tempo_accuracy: score.metrics.tempoScore ?? null,
      velocity_avg_mps: score.metrics.averageVelocity ?? null,
      source,
      updated_at: nowIso,
    })
    .eq("id", attemptId)
    .eq("athlete_id", user.id);

  const { data: refreshed } = await supabase
    .from("challenge_attempts")
    .select("*")
    .eq("id", attemptId)
    .eq("athlete_id", user.id)
    .maybeSingle<ChallengeAttemptRow>();
  if (!refreshed) return { ok: false, error: "Could not store this score." };
  try {
    return await completeCameraPackFromRow(refreshed, meta, captureHref);
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Could not validate score.",
    };
  }
}

export async function persistReactArenaAttemptAction(input: {
  attemptId: string;
  rounds: unknown;
}): Promise<{ ok: true; status: "complete"; result: ArenaPackResultView } | { ok: false; error: string }> {
  const reported = sanitizeReactRounds(input.rounds);
  if (!reported || !isCompleteReactSession(reported)) {
    return { ok: false, error: "Finish all five rounds on this phone." };
  }

  const { supabase, user } = await getAuthenticatedUser();
  const { data: row } = await supabase
    .from("challenge_attempts")
    .select("*")
    .eq("id", input.attemptId)
    .eq("athlete_id", user.id)
    .maybeSingle<ChallengeAttemptRow>();
  if (!row) return { ok: false, error: "Attempt not found." };
  if (row.score_status && row.score_status !== "pending") {
    return { ok: false, error: "This attempt is already scored. Start a new attempt." };
  }
  const adjudicated = adjudicateReactRounds(reported, {
    startedAtMs: new Date(row.created_at).getTime(),
    submittedAtMs: Date.now(),
  });
  if (!adjudicated.ok) {
    return { ok: false, error: "These rounds could not be verified. Start a new attempt." };
  }
  const rounds = adjudicated.rounds;
  const summary = summarizeReactAttempt(rounds);
  const medianMs = medianReactMs(rounds);
  const rankingScore = medianMs == null ? null : reactRankingScore(medianMs);
  const raw = parseRaw(row.raw_output);
  const meta = parseArenaPackMeta(raw as Record<string, unknown>);
  if (!meta || meta.gameSlug !== "react") {
    return { ok: false, error: "This attempt is not a React score." };
  }
  const game = getArenaGameDefinition("react");
  if (!game) return { ok: false, error: "Unknown game." };

  const valid = buildValidArenaResult({
    gameSlug: "react",
    score: rankingScore,
    measurementClass: rankingScore == null ? "unavailable" : "local_device",
    scoringVersion: meta.scoringVersion,
    rulesVersion: meta.rulesVersion,
    challengeAttemptId: row.id,
    comparableKeyParts: { rounds: 5 },
  });
  if (!valid.ok) return { ok: false, error: "Could not validate React score." };
  if (rankingScore == null && meta.roomId) {
    return { ok: false, error: ARENA_PARTY_UNSCORED_COPY };
  }

  const previousBest = await previousBestForKey(row.athlete_id, valid.comparableKey, row.id);
  const nowIso = new Date().toISOString();
  const { error: persistError } = await getServerScoreWriter(supabase)
    .from("challenge_attempts")
    .update({
      movement_score: rankingScore,
      confidence: valid.score != null ? 1 : 0,
      source: valid.score == null ? "unavailable" : "heuristic",
      score_authority: "server_local_device",
      score_status: valid.score == null ? "failed" : "finalized",
      raw_output: {
        ...raw,
        schema: "training_game_attempt_v1",
        status: "complete",
        completedAt: nowIso,
        totalScore: valid.score,
        arena: {
          ...meta,
          comparableKey: valid.comparableKey,
          measurementClass: valid.measurementClass,
          react: { rounds, medianMs, rankingScore },
        },
      } as Json,
      updated_at: nowIso,
    })
    .eq("id", row.id)
    .eq("athlete_id", user.id);
  if (persistError) {
    return { ok: false, error: "Could not save this React score." };
  }

  try {
    if (valid.score != null) {
      await attachPackMatchResult({ matchId: meta.matchId, attemptId: row.id });
    }
  } catch {
    return {
      ok: false,
      error: meta.roomId ? ARENA_PARTY_UNSCORED_COPY : "Could not post this score to the challenge.",
    };
  }

  const result = packResultView({
    row,
    meta,
    valid,
    previousBest: previousBest?.score ?? null,
    captureHref: null,
    medianMs,
    techniqueScore: null,
  });
  result.shareText = [
    "VANTA ARENA · REACT",
    medianMs == null ? "No score" : `${medianMs} ms median`,
    `${summary.validCount} valid · ${summary.falseStarts} false start${summary.falseStarts === 1 ? "" : "s"}`,
    arenaMeasurementLabel(valid.measurementClass),
  ].join("\n");
  return { ok: true, status: "complete", result };
}

function collapseResultView(input: {
  row: ChallengeAttemptRow;
  meta: ArenaPackMeta;
  valid: Extract<ReturnType<typeof buildValidArenaResult>, { ok: true }>;
  summary: CollapseRunSummary;
  previousBest: number | null;
}): ArenaPackResultView {
  const result = packResultView({
    row: input.row,
    meta: input.meta,
    valid: input.valid,
    previousBest: input.previousBest,
    captureHref: null,
    medianMs: null,
    techniqueScore: null,
  });
  const { summary } = input;
  result.measurementLabel = "Practice · camera estimate";
  result.canChallenge = false;
  result.shareText = [
    "VANTA ARENA · COLLAPSE RUNNER",
    summary.escaped
      ? `Escaped with ${summary.livesLeft} ${summary.livesLeft === 1 ? "life" : "lives"} left`
      : `Caught at ${Math.round(summary.survivedSec)} s`,
    `${summary.cleared} obstacles cleared · ${Math.round(summary.score)} pts`,
  ].join("\n");
  return result;
}

/**
 * Saves a Collapse Runner run. The phone sends what happened at each
 * obstacle; the server rebuilds the course from the attempt id, checks the
 * report against the rules and its own clock, and scores it. During the beta
 * a run is saved as practice: it is not ranked and cannot start a challenge.
 */
export async function persistCollapseRunnerAttemptAction(input: {
  attemptId: string;
  report: unknown;
}): Promise<{ ok: true; status: "complete"; result: ArenaPackResultView } | { ok: false; error: string }> {
  const report = sanitizeCollapseReport(input.report);
  if (!report) return { ok: false, error: "This run could not be read. Start a new run." };

  const { supabase, user } = await getAuthenticatedUser();
  const access = await loadAdultBetaAccess(supabase, user.id);
  if (!access.allowed) return { ok: false, error: access.message };

  const { data: row } = await supabase
    .from("challenge_attempts")
    .select("*")
    .eq("id", input.attemptId)
    .eq("athlete_id", user.id)
    .maybeSingle<ChallengeAttemptRow>();
  if (!row) return { ok: false, error: "Attempt not found." };
  if (row.score_status && row.score_status !== "pending") {
    return { ok: false, error: "This run is already saved. Start a new run." };
  }
  const raw = parseRaw(row.raw_output);
  const meta = parseArenaPackMeta(raw as Record<string, unknown>);
  if (!meta || meta.gameSlug !== COLLAPSE_RUNNER_SLUG) {
    return { ok: false, error: "This attempt is not a Collapse Runner run." };
  }

  const adjudicated = adjudicateCollapseRun(row.id, report, {
    startedAtMs: new Date(row.created_at).getTime(),
    submittedAtMs: Date.now(),
  });
  if (!adjudicated.ok) {
    return { ok: false, error: "This run could not be checked against the course. Start a new run." };
  }
  const { summary, outcomes } = adjudicated;

  const valid = buildValidArenaResult({
    gameSlug: COLLAPSE_RUNNER_SLUG,
    score: summary.score,
    measurementClass: "camera_estimated",
    scoringVersion: meta.scoringVersion,
    rulesVersion: meta.rulesVersion,
    challengeAttemptId: row.id,
    comparableKeyParts: collapseComparableParts(),
  });
  if (!valid.ok) return { ok: false, error: "Could not save this run." };

  const previousBest = await previousBestForKey(row.athlete_id, valid.comparableKey, row.id);
  const nowIso = new Date().toISOString();
  const { error: persistError } = await getServerScoreWriter(supabase)
    .from("challenge_attempts")
    .update({
      movement_score: valid.score,
      confidence: 1,
      source: "heuristic",
      score_authority: "practice",
      score_status: "finalized",
      raw_output: {
        ...raw,
        schema: "training_game_attempt_v1",
        status: "complete",
        completedAt: nowIso,
        totalScore: valid.score,
        arena: {
          ...meta,
          comparableKey: valid.comparableKey,
          measurementClass: valid.measurementClass,
          collapse: { outcomes, summary },
        },
      } as Json,
      updated_at: nowIso,
    })
    .eq("id", row.id)
    .eq("athlete_id", user.id);
  if (persistError) return { ok: false, error: "Could not save this run." };

  return {
    ok: true,
    status: "complete",
    result: collapseResultView({
      row,
      meta,
      valid,
      summary,
      previousBest: previousBest?.score ?? null,
    }),
  };
}

function moveOnCueResultView(input: {
  row: ChallengeAttemptRow;
  meta: ArenaPackMeta;
  valid: Extract<ReturnType<typeof buildValidArenaResult>, { ok: true }>;
  summary: MoveOnCueSummary | LegacyMoveAttemptSummary;
  previousBest: number | null;
}): ArenaPackResultView {
  const result = packResultView({
    row: input.row,
    meta: input.meta,
    valid: input.valid,
    previousBest: input.previousBest,
    captureHref: null,
    medianMs: input.summary.medianMs,
    techniqueScore: null,
  });
  const { summary } = input;
  result.measurementLabel = "Practice · camera-estimated";
  result.canChallenge = false;
  if (!isMoveOnCueSummary(summary)) {
    const misses = summary.falseStarts + summary.wrongMoves + summary.noMoves;
    result.shareText = [
      "VANTA ARENA · MOVE ON CUE",
      summary.medianMs == null ? "No score" : `${summary.medianMs} ms median (camera-estimated)`,
      `${summary.validCount} on cue · ${misses} missed or early`,
    ].join("\n");
    result.bodyReaction = null;
    return result;
  }
  result.bodyReaction = {
    label: "Camera-estimated response time",
    measurementSource: "Phone camera body tracking, read on this phone",
    cueMode: summary.cueMode,
    trials: summary.trials,
    valid: summary.valid,
    invalid: summary.invalid,
    medianMs: summary.medianMs,
    bestMs: summary.bestMs,
    consistencyMs: summary.consistencyMs,
    falseStarts: summary.falseStarts,
    wrongDirections: summary.wrongDirections,
    missed: summary.missed,
    lowConfidence: summary.lowConfidence,
    trackingInterruptions: summary.trackingInterruptions,
    directionAccuracyPct: summary.directionAccuracyPct,
  };
  result.shareText = [
    "VANTA ARENA · MOVE ON CUE",
    summary.medianMs == null ? "No score" : `${summary.medianMs} ms median (camera-estimated)`,
    `${summary.valid} of ${summary.trials} rounds counted`,
  ].join("\n");
  return result;
}

/**
 * Saves a Move on cue session. The phone reports each round's outcome; the
 * server rebuilds the cues and waits from the attempt id, checks the report
 * against the rules and its own clock, and scores the median first move.
 * During the beta a session is saved as practice: not ranked, no challenges.
 */
export async function persistMoveOnCueAttemptAction(input: {
  attemptId: string;
  outcomes: unknown;
  cueMode?: unknown;
}): Promise<{ ok: true; status: "complete"; result: ArenaPackResultView } | { ok: false; error: string }> {
  const outcomes = sanitizeMoveOutcomes(input.outcomes);
  if (!outcomes) return { ok: false, error: "Finish all the rounds on this phone, then try again." };
  const cueMode = sanitizeMoveCueMode(input.cueMode ?? "visual");
  if (!cueMode) return { ok: false, error: "These rounds could not be checked. Start a new session." };

  const { supabase, user } = await getAuthenticatedUser();
  const access = await loadAdultBetaAccess(supabase, user.id);
  if (!access.allowed) return { ok: false, error: access.message };

  const { data: row } = await supabase
    .from("challenge_attempts")
    .select("*")
    .eq("id", input.attemptId)
    .eq("athlete_id", user.id)
    .maybeSingle<ChallengeAttemptRow>();
  if (!row) return { ok: false, error: "Attempt not found." };
  if (row.score_status && row.score_status !== "pending") {
    return { ok: false, error: "These rounds are already saved. Start a new session." };
  }
  const raw = parseRaw(row.raw_output);
  const meta = parseArenaPackMeta(raw as Record<string, unknown>);
  if (!meta || meta.gameSlug !== MOVE_ON_CUE_SLUG) {
    return { ok: false, error: "This attempt is not a Move on cue session." };
  }

  const adjudicated = adjudicateMoveOnCue(
    row.id,
    outcomes,
    {
      startedAtMs: new Date(row.created_at).getTime(),
      submittedAtMs: Date.now(),
    },
    cueMode
  );
  if (!adjudicated.ok) {
    return { ok: false, error: "These rounds could not be checked. Start a new session." };
  }
  const { summary } = adjudicated;

  const valid = buildValidArenaResult({
    gameSlug: MOVE_ON_CUE_SLUG,
    score: summary.rankingScore,
    measurementClass: summary.rankingScore == null ? "unavailable" : "camera_estimated",
    scoringVersion: meta.scoringVersion,
    rulesVersion: meta.rulesVersion,
    challengeAttemptId: row.id,
    comparableKeyParts: moveComparableParts(cueMode),
  });
  if (!valid.ok) return { ok: false, error: "Could not save these rounds." };

  const previousBest = await previousBestForKey(row.athlete_id, valid.comparableKey, row.id);
  const nowIso = new Date().toISOString();
  const { error: persistError } = await getServerScoreWriter(supabase)
    .from("challenge_attempts")
    .update({
      movement_score: valid.score,
      confidence: valid.score != null ? 1 : 0,
      source: valid.score == null ? "unavailable" : "heuristic",
      score_authority: "practice",
      score_status: valid.score == null ? "failed" : "finalized",
      raw_output: {
        ...raw,
        schema: "training_game_attempt_v1",
        status: "complete",
        completedAt: nowIso,
        totalScore: valid.score,
        arena: {
          ...meta,
          comparableKey: valid.comparableKey,
          measurementClass: valid.measurementClass,
          moveOnCue: { outcomes: adjudicated.outcomes, summary, cueMode },
        },
      } as Json,
      updated_at: nowIso,
    })
    .eq("id", row.id)
    .eq("athlete_id", user.id);
  if (persistError) return { ok: false, error: "Could not save these rounds." };

  return {
    ok: true,
    status: "complete",
    result: moveOnCueResultView({
      row,
      meta,
      valid,
      summary,
      previousBest: previousBest?.score ?? null,
    }),
  };
}

export async function issueArenaPackChallengeAction(input: { attemptId: string }) {
  return issueArenaChallengeFromAttemptAction(input);
}
