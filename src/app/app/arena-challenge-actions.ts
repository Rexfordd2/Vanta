"use server";

import { readSupabaseUser } from "@/lib/auth/request-user";

import { FLAGS } from "@/config/feature-flags";
import { allowArenaCodePreview, ARENA_CODE_RATE_LIMITED_ERROR } from "@/lib/arena/code-lookup-guard";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  ARENA_CHALLENGE_EXPIRES_MS,
  arenaChallengePath,
  arenaRedeemAllowsPlay,
  arenaShareCardText,
  asyncDuelOutcome,
  buildArenaShareCard,
  canViewPrivateArenaMatch,
  formatArenaRules,
  gameLabelForArenaSlug,
  hashArenaJoinSecret,
  isArenaRedeemStatus,
  sanitizeArenaRulesSnapshot,
  type ArenaDuelOutcome,
  type ArenaDuelRulesSnapshot,
  type ArenaRedeemStatus,
  type ArenaShareCard,
} from "@/lib/arena/async-duel";
import {
  JUST_LIFT_GAME_SLUG,
  buildJustLiftArenaMeta,
  isJustLiftObjective,
  justLiftMeasurementLabel,
  measurementClassForJustLiftSource,
  metricsFromJustLiftAttempt,
  parseJustLiftArenaMeta,
  pickJustLiftObjectiveScore,
} from "@/lib/arena/just-lift";
import {
  parseArenaPackMeta,
  pickArenaPackScore,
  rulesFromPackMeta,
} from "@/lib/arena/pack-attempt";
import {
  arenaChallengeOutcomeCopy,
  type ArenaChallengeUiStatus,
} from "@/lib/arena/challenge-copy";
import {
  arenaChallengeUiStatus,
  canCancelArenaChallenge,
  canIssueArenaChallengeFromAttempt,
} from "@/lib/arena/challenge-ui";
import { buildArenaQrMatrix, type ArenaQrMatrix } from "@/lib/arena/qr";
import { buildCanonicalAbsoluteUrl } from "@/lib/server/canonical-app-origin";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import type {
  ChallengeAttemptScoreAuthority,
  ChallengeAttemptScoreStatus,
  Json,
} from "@/lib/supabase/database.types";
import { getServerScoreWriter } from "@/lib/supabase/server-writer";
import {
  addSelfToArenaMatch,
  createArenaMatch,
  finalizeArenaMatchResult,
  getArenaMatch,
  insertArenaInvite,
  issueArenaInviteSecrets,
  listArenaMatchPlayers,
  listArenaMatchResults,
  listArenaMatchesForAthlete,
  previewArenaInvite,
  redeemArenaInvite,
  transitionArenaMatch,
} from "@/lib/arena/match-service";
import type { ChallengeAttemptSource } from "@/lib/game/challenge-attempts";

type ChallengeAttemptRow = {
  id: string;
  athlete_id: string;
  rhythm_score: number | null;
  tempo_accuracy: number | null;
  movement_score: number | null;
  velocity_avg_mps: number | null;
  source: ChallengeAttemptSource;
  raw_output: Json;
  challenge_name: string;
  exercise_type: string;
  target_bpm: number;
  challenge_slug: string;
  score_authority?: ChallengeAttemptScoreAuthority;
  score_status?: ChallengeAttemptScoreStatus;
  arena_match_id?: string | null;
  source_attempt_id?: string | null;
};

const SERVER_SCORED_AUTHORITIES: readonly ChallengeAttemptScoreAuthority[] = [
  "server_analysis",
  "server_local_device",
  "server_copy",
];

async function getOptionalUser() {
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
  } = await readSupabaseUser(supabase);
  return { supabase, user };
}

async function getAuthenticatedUser() {
  const { supabase, user } = await getOptionalUser();
  if (!user) throw new Error("Not authenticated");
  return { supabase, user };
}

function rulesFromAttempt(row: ChallengeAttemptRow) {
  const raw =
    row.raw_output && typeof row.raw_output === "object" && !Array.isArray(row.raw_output)
      ? (row.raw_output as Record<string, unknown>)
      : null;
  const pack = parseArenaPackMeta(raw);
  if (pack) return sanitizeArenaRulesSnapshot(rulesFromPackMeta(pack));
  const meta = parseJustLiftArenaMeta(raw);
  if (meta) {
    return sanitizeArenaRulesSnapshot({
      gameSlug: JUST_LIFT_GAME_SLUG,
      path: meta.path,
      objective: meta.objective,
      loadClass: meta.loadClass,
      exerciseType: meta.exerciseType,
      targetBpm: meta.targetBpm,
      challengeId: meta.challengeId,
      comparableKey: meta.comparableKey,
    });
  }
  return sanitizeArenaRulesSnapshot(
    buildJustLiftArenaMeta({
      path: "challenge",
      objective: "rhythm",
      loadClass: "bodyweight",
      exerciseType: row.exercise_type || "squat",
      targetBpm: row.target_bpm,
    })
  );
}

function scoreFromAttempt(row: ChallengeAttemptRow, rules: ArenaDuelRulesSnapshot): number | null {
  const raw =
    row.raw_output && typeof row.raw_output === "object" && !Array.isArray(row.raw_output)
      ? (row.raw_output as Record<string, unknown>)
      : null;
  const pack = parseArenaPackMeta(raw);
  if (pack) {
    return pickArenaPackScore({
      gameSlug: pack.gameSlug,
      rhythmScore: row.rhythm_score,
      movementScore: row.movement_score,
    });
  }
  const stored = metricsFromJustLiftAttempt({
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
    rawOutput: raw,
  });
  return pickJustLiftObjectiveScore({
    objective: isJustLiftObjective(rules.objective) ? rules.objective : "rhythm",
    ...stored,
    source: row.source,
  });
}

async function displayLabel(
  supabase: Awaited<ReturnType<typeof createSupabaseServerComponentClient>>,
  athleteId: string
): Promise<string> {
  const { data } = await supabase.rpc("arena_display_label", {
    p_athlete_id: athleteId,
  });
  return typeof data === "string" && data.trim() ? data : "Athlete";
}

export type ArenaChallengePreviewView = {
  matchId: string | null;
  inviteStatus: string;
  matchStatus: string;
  card: ArenaShareCard;
  shareText: string;
  loggedIn: boolean;
  isChallenger: boolean;
  alreadyJoined: boolean;
  failure: "expired" | "cancelled" | "invalid" | "complete" | null;
};

export async function previewArenaChallengeAction(
  secret: string
): Promise<{ ok: true; preview: ArenaChallengePreviewView } | { ok: false; error: string }> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not live." };
  const trimmed = secret.trim();
  if (!trimmed) return { ok: false, error: "Missing challenge code." };
  const { supabase, user } = await getOptionalUser();
  try {
    if (!(await allowArenaCodePreview("challenge"))) {
      return { ok: false, error: ARENA_CODE_RATE_LIMITED_ERROR };
    }
    const preview = await previewArenaInvite(getSupabaseAdminClient(), hashArenaJoinSecret(trimmed));
    if (!preview) return { ok: false, error: "This challenge is not available." };
    const rules = sanitizeArenaRulesSnapshot(preview.rulesSnapshot);
    const card = buildArenaShareCard({
      challengerLabel: preview.challengerLabel || "Athlete",
      gameSlug: preview.gameSlug,
      scoreToBeat: preview.scoreToBeat,
      measurementClass: preview.measurementClass,
      rules,
      expiresAt: preview.expiresAt,
    });
    let alreadyJoined = false;
    let isChallenger = false;
    if (user) {
      const match = await getArenaMatch(supabase, preview.matchId).catch(() => null);
      isChallenger = match?.created_by === user.id;
      const players = await listArenaMatchPlayers(supabase, preview.matchId).catch(() => []);
      alreadyJoined = players.some(
        (player) => player.athlete_id === user.id && player.join_status === "joined"
      );
    }
    const inviteStatus = preview.inviteStatus;
    const matchStatus = preview.matchStatus;
    const failure =
      matchStatus === "cancelled" || inviteStatus === "revoked"
        ? "cancelled"
        : inviteStatus === "expired"
          ? "expired"
          : matchStatus === "complete"
            ? "complete"
            : null;
    const failureError =
      failure === "expired"
        ? "This challenge expired."
        : failure === "cancelled"
          ? "This challenge is no longer active."
          : failure === "complete"
            ? "This challenge is already finished."
            : null;
    if (failureError && !isChallenger) {
      return { ok: false, error: failureError };
    }
    return {
      ok: true,
      preview: {
        matchId: user ? preview.matchId : null,
        inviteStatus,
        matchStatus,
        card,
        shareText: arenaShareCardText(card),
        loggedIn: Boolean(user),
        isChallenger,
        alreadyJoined,
        failure,
      },
    };
  } catch {
    return { ok: false, error: "This challenge is not available." };
  }
}

export async function redeemArenaChallengeAction(
  secret: string
): Promise<
  | { ok: true; matchId: string; status: ArenaRedeemStatus }
  | { ok: false; error: string; status?: ArenaRedeemStatus }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not live." };
  const trimmed = secret.trim();
  if (!trimmed) return { ok: false, error: "Missing challenge code." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const statusRaw = await redeemArenaInvite(supabase, hashArenaJoinSecret(trimmed));
    if (statusRaw === "rate_limited") {
      return { ok: false, error: ARENA_CODE_RATE_LIMITED_ERROR };
    }
    const status = isArenaRedeemStatus(statusRaw) ? statusRaw : "invalid";
    const preview = arenaRedeemAllowsPlay(status)
      ? await previewArenaInvite(getSupabaseAdminClient(), hashArenaJoinSecret(trimmed))
      : null;
    if (status === "self") {
      return {
        ok: false,
        error: "This is your challenge. Send the link to a friend.",
        status,
      };
    }
    if (arenaRedeemAllowsPlay(status)) {
      const matchId = preview?.matchId;
      if (!matchId) return { ok: false, error: "Challenge not found.", status };
      return { ok: true, matchId, status };
    }
    if (status === "replay") {
      return { ok: false, error: "This invite was already used.", status };
    }
    if (status === "expired") {
      return { ok: false, error: "This challenge expired.", status };
    }
    if (status === "closed" || status === "revoked") {
      return { ok: false, error: "This challenge is no longer active.", status };
    }
    return { ok: false, error: "Could not join this challenge.", status };
  } catch {
    return { ok: false, error: "Sign in to accept this challenge." };
  }
}

export type ArenaIssuedChallenge = {
  matchId: string;
  shortCode: string;
  shareUrl: string;
  shareText: string;
  qr: ArenaQrMatrix;
  expiresAt: string;
};

async function issueChallengeFromAttempt(input: {
  attemptId: string;
  userId: string;
  supabase: Awaited<ReturnType<typeof createSupabaseServerComponentClient>>;
}): Promise<{ ok: true; issued: ArenaIssuedChallenge } | { ok: false; error: string }> {
  const { data: row } = await input.supabase
    .from("challenge_attempts")
    .select("*")
    .eq("id", input.attemptId)
    .eq("athlete_id", input.userId)
    .maybeSingle<ChallengeAttemptRow>();
  if (!row) return { ok: false, error: "Attempt not found." };

  const rules = rulesFromAttempt(row);
  if (!rules) return { ok: false, error: "This score cannot be challenged yet." };

  const score = scoreFromAttempt(row, rules);
  const pack = parseArenaPackMeta(
    row.raw_output && typeof row.raw_output === "object" && !Array.isArray(row.raw_output)
      ? (row.raw_output as Record<string, unknown>)
      : null
  );
  const measurementClass =
    pack?.gameSlug === "react"
      ? "local_device"
      : measurementClassForJustLiftSource(
          row.source === "unavailable" ? "unavailable" : row.source
        );
  const allowed = canIssueArenaChallengeFromAttempt({
    source: row.source,
    score,
    measurementClass,
  });
  if (!allowed.ok) return allowed;
  if (
    row.score_status !== "finalized" ||
    !row.score_authority ||
    !SERVER_SCORED_AUTHORITIES.includes(row.score_authority)
  ) {
    return { ok: false, error: "Only server-scored attempts can start a challenge. Play a new attempt." };
  }

  const { data: alreadyUsed } = await input.supabase
    .from("arena_match_results")
    .select("id")
    .eq("challenge_attempt_id", row.id)
    .maybeSingle();
  let attemptId = row.id;
  if (alreadyUsed || row.arena_match_id || row.score_authority === "server_copy") {
    const seeded = await getServerScoreWriter(input.supabase)
      .from("challenge_attempts")
      .insert({
        athlete_id: input.userId,
        challenge_slug: row.challenge_slug,
        challenge_name: row.challenge_name,
        exercise_type: row.exercise_type,
        target_bpm: row.target_bpm,
        source: row.source,
        rhythm_score: row.rhythm_score,
        tempo_accuracy: row.tempo_accuracy,
        movement_score: row.movement_score,
        velocity_avg_mps: row.velocity_avg_mps,
        raw_output: row.raw_output,
        score_authority: "server_copy",
        score_status: "finalized",
        source_attempt_id:
          row.score_authority === "server_copy" ? row.source_attempt_id ?? null : row.id,
      })
      .select("id")
      .single();
    if (seeded.error || !seeded.data?.id) {
      return { ok: false, error: "Could not start a rematch." };
    }
    attemptId = seeded.data.id;
  }

  const match = await createArenaMatch(input.supabase, {
    createdBy: input.userId,
    gameSlug: rules.gameSlug,
    matchType: "async_duel",
    visibility: "private",
    rulesSnapshot: rules,
  });
  await addSelfToArenaMatch(input.supabase, {
    matchId: match.id,
    athleteId: input.userId,
    seedOrder: 1,
  });
  await transitionArenaMatch(input.supabase, { matchId: match.id, from: "draft", to: "open" });
  await finalizeArenaMatchResult(input.supabase, {
    matchId: match.id,
    challengeAttemptId: attemptId,
  });

  const secrets = issueArenaInviteSecrets();
  const expiresAt = new Date(Date.now() + ARENA_CHALLENGE_EXPIRES_MS).toISOString();
  await insertArenaInvite(input.supabase, {
    matchId: match.id,
    createdBy: input.userId,
    secrets,
    expiresAt,
  });

  const shareUrl = buildCanonicalAbsoluteUrl(arenaChallengePath(secrets.rawToken));
  const label = await displayLabel(input.supabase, input.userId);
  const card = buildArenaShareCard({
    challengerLabel: label,
    gameSlug: rules.gameSlug,
    scoreToBeat: score,
    measurementClass,
    rules,
    expiresAt,
  });
  return {
    ok: true,
    issued: {
      matchId: match.id,
      shortCode: secrets.shortCode,
      shareUrl,
      shareText: `${arenaShareCardText(card)}\n\nJoin code: ${secrets.shortCode}\n${shareUrl}`,
      qr: buildArenaQrMatrix(shareUrl),
      expiresAt,
    },
  };
}

export async function issueArenaChallengeFromAttemptAction(input: {
  attemptId: string;
}): Promise<{ ok: true; issued: ArenaIssuedChallenge } | { ok: false; error: string }> {
  try {
    const { supabase, user } = await getAuthenticatedUser();
    return await issueChallengeFromAttempt({
      attemptId: input.attemptId,
      userId: user.id,
      supabase,
    });
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error && error.message.includes("not live")
          ? error.message
          : "Challenge invites are not live in this environment yet.",
    };
  }
}

export async function cancelArenaChallengeAction(input: {
  matchId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { supabase, user } = await getAuthenticatedUser();
    const match = await getArenaMatch(supabase, input.matchId);
    if (!match) return { ok: false, error: "Challenge not found." };
    if (match.created_by !== user.id) {
      return { ok: false, error: "Only the challenger can cancel." };
    }
    const results = await listArenaMatchResults(supabase, match.id);
    const opponentHasScore = results.some((row) => row.athlete_id !== user.id);
    if (
      !canCancelArenaChallenge({
        isCreator: true,
        matchStatus: match.status,
        opponentHasScore,
      })
    ) {
      return { ok: false, error: "This challenge cannot be cancelled." };
    }
    const from = match.status === "draft" ? "draft" : match.status === "open" ? "open" : "active";
    await transitionArenaMatch(supabase, { matchId: match.id, from, to: "cancelled" });
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not cancel this challenge." };
  }
}

export async function rematchArenaMatchAction(input: {
  matchId: string;
}): Promise<{ ok: true; issued: ArenaIssuedChallenge } | { ok: false; error: string }> {
  try {
    const { supabase, user } = await getAuthenticatedUser();
    const match = await getArenaMatch(supabase, input.matchId);
    if (!match) return { ok: false, error: "Match not found." };
    const players = await listArenaMatchPlayers(supabase, match.id);
    if (!canViewPrivateArenaMatch(user.id, players.map((row) => row.athlete_id))) {
      return { ok: false, error: "Match not found." };
    }
    const results = await listArenaMatchResults(supabase, match.id);
    const mine = results.find((row) => row.athlete_id === user.id);
    if (!mine?.challenge_attempt_id) {
      return { ok: false, error: "Finish this match before a rematch." };
    }
    return await issueChallengeFromAttempt({
      attemptId: mine.challenge_attempt_id,
      userId: user.id,
      supabase,
    });
  } catch {
    return { ok: false, error: "Could not start a rematch." };
  }
}

export type ArenaMatchView = {
  matchId: string;
  status: string;
  uiStatus: ArenaChallengeUiStatus;
  gameSlug: string;
  gameLabel: string;
  rulesLabel: string;
  measurementLabel: string | null;
  myScore: number | null;
  opponentScore: number | null;
  opponentLabel: string;
  outcome: ArenaDuelOutcome | null;
  canPlay: boolean;
  canCancel: boolean;
  isComplete: boolean;
  isCreator: boolean;
  play: {
    gameSlug: string;
    path: string;
    optionId: string | null;
    exerciseType: string;
    objective: string;
    loadClass: string;
    challengeId: string | null;
    targetBpm: number | null;
    matchId: string;
  } | null;
  shareText: string;
};

export async function getArenaMatchViewAction(
  matchId: string
): Promise<{ ok: true; view: ArenaMatchView } | { ok: false; error: string }> {
  try {
    const { supabase, user } = await getAuthenticatedUser();
    const match = await getArenaMatch(supabase, matchId);
    if (!match) return { ok: false, error: "Match not found." };
    const players = await listArenaMatchPlayers(supabase, match.id);
    const playerIds = players.map((row) => row.athlete_id);
    if (!canViewPrivateArenaMatch(user.id, playerIds)) {
      return { ok: false, error: "Match not found." };
    }
    const results = await listArenaMatchResults(supabase, match.id);
    const mine = results.find((row) => row.athlete_id === user.id) ?? null;
    const opponentId = playerIds.find((id) => id !== user.id) ?? null;
    const theirs = opponentId
      ? results.find((row) => row.athlete_id === opponentId) ?? null
      : null;
    const rules = sanitizeArenaRulesSnapshot(match.rules_snapshot);
    const isComplete = match.status === "complete";
    const opponentLabel = opponentId
      ? await displayLabel(supabase, opponentId)
      : "Waiting for a friend";
    const measurement =
      mine?.measurement_class ?? theirs?.measurement_class ?? null;
    const isCreator = match.created_by === user.id;
    const opponentJoined = Boolean(
      opponentId &&
        players.some((player) => player.athlete_id === opponentId && player.join_status === "joined")
    );
    const uiStatus = arenaChallengeUiStatus({
      matchStatus: match.status,
      opponentJoined,
      iHaveScore: mine != null,
      opponentHasScore: theirs != null,
    });
    const view: ArenaMatchView = {
      matchId: match.id,
      status: match.status,
      uiStatus,
      gameSlug: match.game_slug,
      gameLabel: gameLabelForArenaSlug(match.game_slug),
      rulesLabel: formatArenaRules(rules),
      measurementLabel: measurement ? justLiftMeasurementLabel(measurement) : null,
      myScore: mine?.score ?? null,
      opponentScore: theirs?.score ?? null,
      opponentLabel,
      outcome: isComplete ? asyncDuelOutcome(mine?.score ?? null, theirs?.score ?? null) : null,
      canPlay: mine == null && (match.status === "open" || match.status === "active"),
      canCancel: canCancelArenaChallenge({
        isCreator,
        matchStatus: match.status,
        opponentHasScore: theirs != null,
      }),
      isComplete,
      isCreator,
      play:
        mine == null && rules && (match.status === "open" || match.status === "active")
          ? {
              gameSlug: rules.gameSlug,
              path: rules.path,
              optionId: rules.optionId,
              exerciseType: rules.exerciseType,
              objective: rules.objective,
              loadClass: rules.loadClass,
              challengeId: rules.challengeId,
              targetBpm: rules.targetBpm,
              matchId: match.id,
            }
          : null,
      shareText: isComplete
        ? [
            "VANTA ARENA",
            arenaChallengeOutcomeCopy(asyncDuelOutcome(mine?.score ?? null, theirs?.score ?? null)),
            `You ${mine?.score ?? "—"} · ${opponentLabel} ${theirs?.score ?? "—"}`,
          ].join("\n")
        : `${opponentLabel} still has to post a score.`,
    };
    return { ok: true, view };
  } catch {
    return { ok: false, error: "Match not found." };
  }
}

export type ArenaRecentMatchItem = {
  matchId: string;
  opponentLabel: string;
  gameSlug: string;
  gameLabel: string;
  outcome: ArenaDuelOutcome | "pending";
  uiStatus: ArenaChallengeUiStatus;
  myScore: number | null;
  opponentScore: number | null;
};

export async function listRecentArenaMatchesAction(): Promise<ArenaRecentMatchItem[]> {
  if (FLAGS.demoMode) return [];
  try {
    const { supabase, user } = await getAuthenticatedUser();
    const matches = await listArenaMatchesForAthlete(supabase, {
      athleteId: user.id,
      limit: 8,
    });
    const items: ArenaRecentMatchItem[] = [];
    for (const match of matches) {
      const players = await listArenaMatchPlayers(supabase, match.id);
      if (!canViewPrivateArenaMatch(user.id, players.map((row) => row.athlete_id))) {
        continue;
      }
      const results = await listArenaMatchResults(supabase, match.id);
      const mine = results.find((row) => row.athlete_id === user.id);
      const opponentId = players.map((row) => row.athlete_id).find((id) => id !== user.id);
      const theirs = opponentId
        ? results.find((row) => row.athlete_id === opponentId)
        : undefined;
      const opponentJoined = Boolean(
        opponentId &&
          players.some((player) => player.athlete_id === opponentId && player.join_status === "joined")
      );
      items.push({
        matchId: match.id,
        opponentLabel: opponentId
          ? await displayLabel(supabase, opponentId)
          : "Invite sent",
        gameSlug: match.game_slug,
        gameLabel: gameLabelForArenaSlug(match.game_slug),
        outcome:
          match.status === "complete"
            ? asyncDuelOutcome(mine?.score ?? null, theirs?.score ?? null)
            : "pending",
        uiStatus: arenaChallengeUiStatus({
          matchStatus: match.status,
          opponentJoined,
          iHaveScore: mine != null,
          opponentHasScore: theirs != null,
        }),
        myScore: mine?.score ?? null,
        opponentScore: theirs?.score ?? null,
      });
    }
    return items;
  } catch {
    return [];
  }
}
