"use server";

import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getTrainingGameScoreForAthleteAction } from "@/app/app/actions";
import {
  getTrainingGameChallenge,
  listChallengesForMode,
} from "@/lib/game/training-game-config";
import type { ChallengeAttemptScoreStatus, Json } from "@/lib/supabase/database.types";
import { getServerScoreWriter } from "@/lib/supabase/server-writer";
import {
  JUST_LIFT_GAME_SLUG,
  JUST_LIFT_SAFETY_COPY,
  buildJustLiftArenaMeta,
  collectJustLiftMetrics,
  findPreviousJustLiftBest,
  improvementJustLiftMetric,
  isJustLiftLoadClass,
  isJustLiftObjective,
  isJustLiftPath,
  justLiftMeasurementLabel,
  justLiftPersonalBestStatus,
  justLiftShareText,
  measurementClassForJustLiftSource,
  parseJustLiftArenaMeta,
  pickJustLiftObjectiveScore,
  strongestJustLiftMetric,
  metricsFromJustLiftAttempt,
  type JustLiftArenaMeta,
  type JustLiftLoadClass,
  type JustLiftObjective,
  type JustLiftPath,
} from "@/lib/arena/just-lift";
import { buildValidArenaResult } from "@/lib/arena/result-validity";
import {
  ARENA_PARTY_UNSCORED_COPY,
  arenaFailedAttemptView,
  type ArenaFailedAttemptView,
} from "@/lib/arena/party-ui";
import { buildReplayBreakdown } from "@/lib/game/replay-breakdown";
import type { ChallengeAttemptSource } from "@/lib/game/challenge-attempts";
import { finalizeArenaMatchResult } from "@/lib/supabase/repositories/arena-matches";
import { getArenaMatch, getArenaRoom, listArenaMatchPlayers, listArenaMatchResults } from "@/lib/arena/match-service";
import {
  canIssueArenaChallengeFromAttempt,
  lockPlayToChallengeMatch,
} from "@/lib/arena/challenge-ui";
import { issueArenaChallengeFromAttemptAction } from "@/app/app/arena-challenge-actions";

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
  score_status?: ChallengeAttemptScoreStatus;
};

type ArenaRaw = {
  schema?: "training_game_attempt_v1";
  modeId?: string;
  challengeId?: string;
  challengeSlug?: string;
  movementId?: string;
  repCaptureId?: string;
  repAnalysisId?: string;
  status?: "capturing" | "processing" | "complete" | "failed";
  startedAt?: string;
  completedAt?: string;
  totalScore?: number | null;
  categoryScores?: Record<string, number>;
  arena?: JustLiftArenaMeta;
};

function parseRaw(raw: Json): ArenaRaw {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as ArenaRaw;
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

function justLiftSlug(meta: JustLiftArenaMeta): string {
  const bpm = meta.objective === "rhythm" && meta.targetBpm != null ? String(meta.targetBpm) : "na";
  return `just-lift:arena:${meta.exerciseType}:${meta.objective}:${meta.loadClass}:${bpm}`;
}

function justLiftAttemptName(meta: JustLiftArenaMeta, challengeName?: string | null): string {
  if (meta.path === "challenge" && challengeName) return challengeName;
  const movement = meta.exerciseType
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
  const objective =
    meta.objective.charAt(0).toUpperCase() + meta.objective.slice(1);
  return `Just Lift · ${movement} · ${objective}`;
}

function captureHrefForAttempt(input: {
  attemptId: string;
  movementId: string;
  challengeId: string;
  targetBpm: number | null;
}): string {
  const params = new URLSearchParams({
    movement: input.movementId,
    gameModeId: JUST_LIFT_GAME_SLUG,
    challengeId: input.challengeId,
    attemptId: input.attemptId,
    arenaGame: JUST_LIFT_GAME_SLUG,
    capture: "open",
  });
  if (input.targetBpm != null) params.set("targetBpm", String(input.targetBpm));
  return `/app/grade?${params.toString()}`;
}

export async function startJustLiftArenaAttemptAction(input: {
  path: JustLiftPath;
  exerciseType?: string;
  objective?: JustLiftObjective;
  loadClass?: JustLiftLoadClass;
  challengeId?: string | null;
  targetBpm?: number | null;
  matchId?: string | null;
  roomId?: string | null;
  eventId?: string | null;
}): Promise<
  | { ok: true; attemptId: string; captureHref: string }
  | { ok: false; error: string }
> {
  const { supabase, user } = await getAuthenticatedUser();
  let path = input.path;
  let exerciseType = input.exerciseType;
  let objectiveInput = input.objective;
  let loadClassInput = input.loadClass;
  let challengeId = input.challengeId;
  let targetBpmInput = input.targetBpm;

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
        clientGameSlug: JUST_LIFT_GAME_SLUG,
      });
      if (!locked.ok) return locked;
      if (
        !isJustLiftPath(locked.rules.path) ||
        !isJustLiftObjective(locked.rules.objective) ||
        !isJustLiftLoadClass(locked.rules.loadClass)
      ) {
        return { ok: false, error: "This challenge has no locked rules." };
      }
      path = locked.rules.path;
      exerciseType = locked.rules.exerciseType;
      objectiveInput = locked.rules.objective;
      loadClassInput = locked.rules.loadClass;
      challengeId = locked.rules.challengeId;
      targetBpmInput = locked.rules.targetBpm;
    } catch {
      return { ok: false, error: "This challenge is no longer active." };
    }
  }

  if (!isJustLiftPath(path)) {
    return { ok: false, error: "Unknown Just Lift path." };
  }

  let challenge = challengeId
    ? getTrainingGameChallenge(JUST_LIFT_GAME_SLUG, challengeId)
    : null;
  if (path === "challenge") {
    if (!challenge) return { ok: false, error: "Unknown challenge." };
  } else if (path === "music") {
    challenge =
      challenge ??
      getTrainingGameChallenge(JUST_LIFT_GAME_SLUG, "just-lift-squat-tempo-control") ??
      listChallengesForMode("just-lift")[0] ??
      null;
  } else {
    const movement = exerciseType ?? "squat";
    challenge =
      listChallengesForMode("just-lift").find((row) => row.exerciseType === movement) ??
      null;
  }
  if (!challenge) return { ok: false, error: "No Just Lift movement is available." };

  const objective: JustLiftObjective =
    input.matchId && isJustLiftObjective(objectiveInput ?? "")
      ? (objectiveInput as JustLiftObjective)
      : path === "challenge" || path === "music"
        ? "rhythm"
        : isJustLiftObjective(objectiveInput ?? "")
          ? (objectiveInput as JustLiftObjective)
          : "rhythm";
  const loadClass: JustLiftLoadClass = isJustLiftLoadClass(loadClassInput ?? "")
    ? (loadClassInput as JustLiftLoadClass)
    : "bodyweight";
  const targetBpm =
    objective === "rhythm"
      ? (targetBpmInput ?? challenge.targetBpm ?? 60)
      : (targetBpmInput ?? challenge.targetBpm ?? null);
  if (input.matchId) {
    try {
      const match = await getArenaMatch(supabase, input.matchId);
      if (match?.room_id) {
        const room = await getArenaRoom(supabase, match.room_id);
        if (
          room?.status === "live" &&
          room.current_turn_athlete_id &&
          room.current_turn_athlete_id !== user.id
        ) {
          return { ok: false, error: "Wait — you're not up yet." };
        }
        const results = await listArenaMatchResults(supabase, match.id);
        if (results.some((row) => row.athlete_id === user.id)) {
          return { ok: false, error: "Your score is already on the board." };
        }
      }
    } catch {
      // Match/room tables may not exist in this environment.
    }
  }

  const meta = buildJustLiftArenaMeta({
    path,
    objective,
    loadClass,
    exerciseType: challenge.exerciseType,
    targetBpm,
    challengeId: challenge.id,
    matchId: input.matchId ?? null,
    roomId: input.roomId ?? null,
    eventId: input.eventId ?? null,
  });
  const startedAt = new Date().toISOString();
  const { data, error } = await getServerScoreWriter(supabase)
    .from("challenge_attempts")
    .insert({
      athlete_id: user.id,
      arena_match_id: input.matchId ?? null,
      rep_analysis_id: null,
      challenge_slug: justLiftSlug(meta),
      challenge_name: justLiftAttemptName(meta, challenge.name),
      exercise_type: challenge.exerciseType,
      target_bpm: targetBpm ?? challenge.targetBpm ?? 60,
      source: "heuristic",
      confidence: 0,
      raw_output: {
        schema: "training_game_attempt_v1",
        modeId: JUST_LIFT_GAME_SLUG,
        challengeId: challenge.id,
        challengeSlug: challenge.slug,
        movementId: challenge.movementId,
        status: "capturing",
        startedAt,
        arena: meta,
      } as Json,
    })
    .select("*")
    .single<ChallengeAttemptRow>();

  if (error || !data) {
    return { ok: false, error: "Could not start Just Lift attempt." };
  }

  return {
    ok: true,
    attemptId: data.id,
    captureHref: captureHrefForAttempt({
      attemptId: data.id,
      movementId: challenge.movementId,
      challengeId: challenge.id,
      targetBpm: meta.targetBpm,
    }),
  };
}

export type JustLiftArenaResultView = {
  attemptId: string;
  challengeName: string;
  exerciseType: string;
  objectiveLabel: string;
  loadLabel: string;
  score: number | null;
  prStatus: ReturnType<typeof justLiftPersonalBestStatus>;
  previousBest: number | null;
  measurementClass: ReturnType<typeof measurementClassForJustLiftSource>;
  measurementLabel: string;
  strongest: { label: string; value: number } | null;
  improvement: { label: string; value: number } | null;
  primaryCue: string;
  safetyCopy: string;
  shareText: string;
  replayHref: string | null;
  rematchHref: string;
  captureHref: string;
  comparableKey: string;
  matchId: string | null;
  roomId: string | null;
  eventId: string | null;
  rematch: {
    path: JustLiftPath;
    exerciseType: string;
    objective: JustLiftObjective;
    loadClass: JustLiftLoadClass;
    challengeId: string | null;
    targetBpm: number | null;
  };
  canChallenge: boolean;
  /** The clip behind this score, for the game result panel (V2 flag). */
  repCaptureId: string | null;
};

async function attachJustLiftMatchResult(input: {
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

function toAttemptLike(row: ChallengeAttemptRow) {
  return {
    id: row.id,
    challengeSlug: row.challenge_slug,
    challengeName: row.challenge_name,
    exerciseType: row.exercise_type,
    targetBpm: row.target_bpm,
    rhythmScore: row.rhythm_score,
    tempoAccuracy: row.tempo_accuracy,
    movementScore: row.movement_score,
    velocityAvgMps: row.velocity_avg_mps,
    source: row.source,
    rawOutput: parseRaw(row.raw_output) as Record<string, unknown>,
  };
}

export async function getJustLiftArenaAttemptAction(attemptId: string): Promise<{
  attemptId: string;
  challengeName: string;
  captureHref: string;
  repCaptureId: string | null;
  status: string;
} | null> {
  const { supabase, user } = await getAuthenticatedUser();
  const { data } = await supabase
    .from("challenge_attempts")
    .select("*")
    .eq("id", attemptId)
    .eq("athlete_id", user.id)
    .maybeSingle<ChallengeAttemptRow>();
  if (!data) return null;
  const raw = parseRaw(data.raw_output);
  const challenge = raw.challengeId
    ? getTrainingGameChallenge(JUST_LIFT_GAME_SLUG, raw.challengeId)
    : getTrainingGameChallenge(JUST_LIFT_GAME_SLUG, "just-lift-squat-tempo-control");
  const meta = parseJustLiftArenaMeta(raw as Record<string, unknown>);
  return {
    attemptId: data.id,
    challengeName: data.challenge_name,
    captureHref: captureHrefForAttempt({
      attemptId: data.id,
      movementId: challenge?.movementId ?? "landing-mechanics",
      challengeId: challenge?.id ?? "just-lift-squat-tempo-control",
      targetBpm: meta?.targetBpm ?? data.target_bpm,
    }),
    repCaptureId: data.rep_capture_id ?? raw.repCaptureId ?? null,
    status: raw.status ?? "capturing",
  };
}

async function completeJustLiftFromStoredRow(
  row: ChallengeAttemptRow,
  meta: JustLiftArenaMeta,
  captureHref: string
): Promise<{ ok: true; status: "complete"; result: JustLiftArenaResultView }> {
  const { supabase } = await getAuthenticatedUser();
  const like = toAttemptLike(row);
  const stored = metricsFromJustLiftAttempt(like);
  const source = row.source;
  const objectiveScore = pickJustLiftObjectiveScore({
    objective: meta.objective,
    ...stored,
    source,
  });
  const measurementClass = measurementClassForJustLiftSource(
    objectiveScore == null ? "unavailable" : source
  );
  const finalizedMeta = buildJustLiftArenaMeta({
    ...meta,
    measurementClass,
    targetBpm: meta.targetBpm,
  });
  const valid = buildValidArenaResult({
    gameSlug: JUST_LIFT_GAME_SLUG,
    score: objectiveScore,
    measurementClass,
    scoringVersion: finalizedMeta.scoringVersion,
    rulesVersion: finalizedMeta.rulesVersion,
    challengeAttemptId: row.id,
    comparableKeyParts: {
      movement: finalizedMeta.exerciseType,
      objective: finalizedMeta.objective,
      load: finalizedMeta.loadClass,
      ...(finalizedMeta.objective === "rhythm" && finalizedMeta.targetBpm != null
        ? { bpm: finalizedMeta.targetBpm }
        : {}),
    },
  });
  if (!valid.ok) {
    throw new Error("Could not validate Just Lift score.");
  }

  const { data: peerRows } = await supabase
    .from("challenge_attempts")
    .select("*")
    .eq("athlete_id", row.athlete_id)
    .order("created_at", { ascending: false })
    .limit(200);
  const previousBest = findPreviousJustLiftBest({
    attempts: ((peerRows ?? []) as ChallengeAttemptRow[]).map(toAttemptLike),
    comparableKey: valid.comparableKey,
    excludeAttemptId: row.id,
  });
  const prStatus = justLiftPersonalBestStatus({
    score: valid.score,
    previousBest: previousBest?.score ?? null,
  });
  const readings = collectJustLiftMetrics({ ...stored, source });
  const strongest = strongestJustLiftMetric(readings);
  const improvement = improvementJustLiftMetric(readings, strongest);
  const primaryCue = "Stay on the beat. Clean reps before speed.";
  const objectiveLabel =
    finalizedMeta.objective.charAt(0).toUpperCase() + finalizedMeta.objective.slice(1);
  const loadLabel = finalizedMeta.loadClass === "working" ? "Working load" : "Bodyweight";
  const replay = buildReplayBreakdown({
    latest: {
      challengeSlug: row.challenge_slug,
      challengeName: row.challenge_name,
      targetBpm: row.target_bpm,
      rhythmScore: stored.rhythmScore,
      tempoAccuracy: stored.tempoAccuracy,
      movementScore: stored.movementScore,
      fatigueDropPercent: null,
      source,
      confidence: row.confidence,
      createdAt: row.created_at,
      rawOutput: parseRaw(row.raw_output) as Record<string, unknown>,
    },
    topCue: primaryCue,
  });

  const nowIso = new Date().toISOString();
  const categoryScores: Record<string, number> = {};
  for (const reading of readings) {
    categoryScores[reading.id] = reading.value;
  }
  const mergedRaw: ArenaRaw = {
    ...parseRaw(row.raw_output),
    schema: "training_game_attempt_v1",
    status: "complete",
    completedAt: nowIso,
    totalScore: valid.score,
    categoryScores,
    arena: { ...finalizedMeta, comparableKey: valid.comparableKey },
  };
  if (row.score_status !== "finalized") {
    const { error: finalizeError } = await getServerScoreWriter(supabase)
      .from("challenge_attempts")
      .update({
        confidence: valid.score != null ? 1 : row.confidence,
        raw_output: mergedRaw as Json,
        score_authority: "server_analysis",
        score_status: "finalized",
        updated_at: nowIso,
      })
      .eq("id", row.id)
      .eq("athlete_id", row.athlete_id);
    if (finalizeError) {
      throw new Error("This capture can't be scored for this attempt. Start a new attempt.");
    }
  }
  if (finalizedMeta.matchId) {
    await attachJustLiftMatchResult({
      matchId: finalizedMeta.matchId,
      attemptId: row.id,
    });
  }

  return {
    ok: true,
    status: "complete",
    result: {
      attemptId: row.id,
      repCaptureId: row.rep_capture_id ?? null,
      challengeName: row.challenge_name,
      exerciseType: finalizedMeta.exerciseType,
      objectiveLabel,
      loadLabel,
      score: valid.score,
      prStatus,
      previousBest: previousBest?.score ?? null,
      measurementClass: valid.measurementClass,
      measurementLabel: justLiftMeasurementLabel(valid.measurementClass),
      strongest: strongest ? { label: strongest.label, value: strongest.value } : null,
      improvement: improvement
        ? { label: improvement.label, value: improvement.value }
        : null,
      primaryCue: replay?.topCue ?? primaryCue,
      safetyCopy: JUST_LIFT_SAFETY_COPY,
      shareText: justLiftShareText({
        challengeName: row.challenge_name,
        score: valid.score,
        prStatus,
        measurementLabel: justLiftMeasurementLabel(valid.measurementClass),
        objectiveLabel,
      }),
      replayHref: `/app/game-modes/result/${row.id}`,
      rematchHref: `/app/arena/games/just-lift?path=${finalizedMeta.path}`,
      captureHref,
      comparableKey: valid.comparableKey,
      matchId: finalizedMeta.matchId,
      roomId: finalizedMeta.roomId,
      eventId: finalizedMeta.eventId,
      rematch: {
        path: finalizedMeta.path,
        exerciseType: finalizedMeta.exerciseType,
        objective: finalizedMeta.objective,
        loadClass: finalizedMeta.loadClass,
        challengeId: finalizedMeta.challengeId,
        targetBpm: finalizedMeta.targetBpm,
      },
      canChallenge: canIssueArenaChallengeFromAttempt({
        source,
        score: valid.score,
        measurementClass: valid.measurementClass,
      }).ok,
    },
  };
}

export async function finalizeJustLiftArenaAttemptAction(
  attemptId: string
): Promise<
  | { ok: true; status: "pending"; attemptId: string; repCaptureId: string | null }
  | ArenaFailedAttemptView
  | { ok: true; status: "complete"; result: JustLiftArenaResultView }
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
  const meta = parseJustLiftArenaMeta(raw as Record<string, unknown>);
  if (!meta) return { ok: false, error: "This attempt is not a Just Lift Arena score." };

  const challenge = raw.challengeId
    ? getTrainingGameChallenge(JUST_LIFT_GAME_SLUG, raw.challengeId)
    : null;
  const captureHref = captureHrefForAttempt({
    attemptId,
    movementId: challenge?.movementId ?? "landing-mechanics",
    challengeId: challenge?.id ?? "just-lift-squat-tempo-control",
    targetBpm: meta.targetBpm,
  });

  if (row.score_status === "finalized") {
    try {
      return await completeJustLiftFromStoredRow(row, meta, captureHref);
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Could not validate Just Lift score.",
      };
    }
  }
  if (row.score_status === "failed") {
    return arenaFailedAttemptView({
      gameSlug: JUST_LIFT_GAME_SLUG,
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
    const failedRaw: ArenaRaw = {
      ...raw,
      schema: "training_game_attempt_v1",
      status: "failed",
      completedAt: new Date().toISOString(),
      totalScore: null,
      arena: meta,
    };
    await writer
      .from("challenge_attempts")
      .update({
        confidence: 0,
        raw_output: failedRaw as Json,
        score_authority: "server_analysis",
        score_status: "failed",
        updated_at: new Date().toISOString(),
      })
      .eq("id", attemptId)
      .eq("athlete_id", user.id);
    return arenaFailedAttemptView({
      gameSlug: JUST_LIFT_GAME_SLUG,
      roomId: meta.roomId,
      message: meta.roomId ? ARENA_PARTY_UNSCORED_COPY : score.feedback.summary,
    });
  }

  const source: ChallengeAttemptSource =
    score.metrics.averageVelocity != null ? "pose" : row.source === "demo" ? "demo" : "pose";
  const metrics = {
    rhythmScore: score.metrics.rhythmScore ?? null,
    tempoAccuracy: score.metrics.tempoScore ?? null,
    formScore: score.metrics.formScore ?? null,
    movementScore: score.metrics.formScore ?? score.metrics.totalScore ?? null,
    consistencyScore: score.metrics.consistencyScore ?? null,
    velocityScore: score.metrics.velocityScore ?? null,
    velocityAvgMps: score.metrics.averageVelocity ?? null,
    source,
  };
  const objectiveScore = pickJustLiftObjectiveScore({
    objective: meta.objective,
    ...metrics,
  });
  const measurementClass = measurementClassForJustLiftSource(
    objectiveScore == null ? "unavailable" : source
  );
  const finalizedMeta = buildJustLiftArenaMeta({
    ...meta,
    measurementClass,
    targetBpm: meta.targetBpm,
  });
  const valid = buildValidArenaResult({
    gameSlug: JUST_LIFT_GAME_SLUG,
    score: objectiveScore,
    measurementClass,
    scoringVersion: finalizedMeta.scoringVersion,
    rulesVersion: finalizedMeta.rulesVersion,
    challengeAttemptId: attemptId,
    comparableKeyParts: {
      movement: finalizedMeta.exerciseType,
      objective: finalizedMeta.objective,
      load: finalizedMeta.loadClass,
      ...(finalizedMeta.objective === "rhythm" && finalizedMeta.targetBpm != null
        ? { bpm: finalizedMeta.targetBpm }
        : {}),
    },
  });
  if (!valid.ok) {
    return { ok: false, error: "Could not validate Just Lift score." };
  }

  const nowIso = new Date().toISOString();
  const categoryScores: Record<string, number> = {};
  for (const rowMetric of collectJustLiftMetrics(metrics)) {
    categoryScores[rowMetric.id] = rowMetric.value;
  }
  const mergedRaw: ArenaRaw = {
    ...raw,
    schema: "training_game_attempt_v1",
    status: "complete",
    completedAt: nowIso,
    totalScore: valid.score,
    categoryScores,
    arena: { ...finalizedMeta, comparableKey: valid.comparableKey },
    repCaptureId,
  };

  const persistSource: ChallengeAttemptSource =
    valid.measurementClass === "unavailable" ? "unavailable" : source;

  const { error: updateError } = await writer
    .from("challenge_attempts")
    .update({
      movement_score: metrics.movementScore,
      rhythm_score: metrics.rhythmScore,
      tempo_accuracy: metrics.tempoAccuracy,
      velocity_avg_mps: metrics.velocityAvgMps,
      confidence: valid.score != null ? 1 : 0,
      source: persistSource,
      raw_output: mergedRaw as Json,
      score_authority: "server_analysis",
      score_status: valid.score == null ? "failed" : "finalized",
      updated_at: nowIso,
    })
    .eq("id", attemptId)
    .eq("athlete_id", user.id);
  if (updateError) {
    return { ok: false, error: "This capture can't be scored for this attempt. Start a new attempt." };
  }

  try {
    if (valid.score != null) {
      await attachJustLiftMatchResult({
        matchId: finalizedMeta.matchId,
        attemptId,
      });
    }
  } catch {
    return { ok: false, error: "Could not post this score to the challenge." };
  }

  const { data: peerRows } = await supabase
    .from("challenge_attempts")
    .select("*")
    .eq("athlete_id", user.id)
    .order("created_at", { ascending: false })
    .limit(200);

  const previousBest = findPreviousJustLiftBest({
    attempts: ((peerRows ?? []) as ChallengeAttemptRow[]).map(toAttemptLike),
    comparableKey: valid.comparableKey,
    excludeAttemptId: attemptId,
  });
  const prStatus = justLiftPersonalBestStatus({
    score: valid.score,
    previousBest: previousBest?.score ?? null,
  });
  const readings = collectJustLiftMetrics(metrics);
  const strongest = strongestJustLiftMetric(readings);
  const improvement = improvementJustLiftMetric(readings, strongest);
  const primaryCue =
    score.feedback.corrections[0] ??
    score.feedback.summary ??
    "Stay clean before chasing load.";

  const replay = buildReplayBreakdown({
    latest: {
      challengeSlug: row.challenge_slug,
      challengeName: row.challenge_name,
      targetBpm: row.target_bpm,
      rhythmScore: metrics.rhythmScore,
      tempoAccuracy: metrics.tempoAccuracy,
      movementScore: metrics.movementScore,
      fatigueDropPercent: null,
      source: persistSource,
      confidence: valid.score != null ? 1 : 0,
      createdAt: nowIso,
    },
    topCue: primaryCue,
  });

  const objectiveLabel =
    finalizedMeta.objective.charAt(0).toUpperCase() + finalizedMeta.objective.slice(1);
  const loadLabel = finalizedMeta.loadClass === "working" ? "Working load" : "Bodyweight";

  return {
    ok: true,
    status: "complete",
    result: {
      attemptId,
      repCaptureId,
      challengeName: row.challenge_name,
      exerciseType: finalizedMeta.exerciseType,
      objectiveLabel,
      loadLabel,
      score: valid.score,
      prStatus,
      previousBest: previousBest?.score ?? null,
      measurementClass: valid.measurementClass,
      measurementLabel: justLiftMeasurementLabel(valid.measurementClass),
      strongest: strongest
        ? { label: strongest.label, value: strongest.value }
        : null,
      improvement: improvement
        ? { label: improvement.label, value: improvement.value }
        : null,
      primaryCue: replay?.topCue ?? primaryCue,
      safetyCopy: JUST_LIFT_SAFETY_COPY,
      shareText: justLiftShareText({
        challengeName: row.challenge_name,
        score: valid.score,
        prStatus,
        measurementLabel: justLiftMeasurementLabel(valid.measurementClass),
        objectiveLabel,
      }),
      replayHref: `/app/result/${repCaptureId}`,
      rematchHref: `/app/arena/games/just-lift?path=${finalizedMeta.path}`,
      captureHref,
      comparableKey: valid.comparableKey,
      matchId: finalizedMeta.matchId,
      roomId: finalizedMeta.roomId,
      eventId: finalizedMeta.eventId,
      rematch: {
        path: finalizedMeta.path,
        exerciseType: finalizedMeta.exerciseType,
        objective: finalizedMeta.objective,
        loadClass: finalizedMeta.loadClass,
        challengeId: finalizedMeta.challengeId,
        targetBpm: finalizedMeta.targetBpm,
      },
      canChallenge: canIssueArenaChallengeFromAttempt({
        source: persistSource,
        score: valid.score,
        measurementClass: valid.measurementClass,
      }).ok,
    },
  };
}

export async function issueJustLiftChallengeInviteAction(input: {
  attemptId: string;
}): Promise<
  | {
      ok: true;
      shortCode: string;
      matchId: string;
      shareUrl: string;
      shareText: string;
      qr: import("@/lib/arena/qr").ArenaQrMatrix;
      expiresAt: string;
    }
  | { ok: false; error: string }
> {
  const issued = await issueArenaChallengeFromAttemptAction(input);
  if (!issued.ok) return issued;
  return {
    ok: true,
    shortCode: issued.issued.shortCode,
    matchId: issued.issued.matchId,
    shareUrl: issued.issued.shareUrl,
    shareText: issued.issued.shareText,
    qr: issued.issued.qr,
    expiresAt: issued.issued.expiresAt,
  };
}
