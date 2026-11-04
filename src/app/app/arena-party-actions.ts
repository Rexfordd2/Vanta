"use server";

import { readSupabaseUser } from "@/lib/auth/request-user";

import { FLAGS } from "@/config/feature-flags";
import { allowArenaCodePreview, ARENA_CODE_RATE_LIMITED_ERROR } from "@/lib/arena/code-lookup-guard";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  formatArenaRules,
  hashArenaJoinSecret,
  sanitizeArenaRulesSnapshot,
  type ArenaDuelRulesSnapshot,
} from "@/lib/arena/async-duel";
import {
  arenaJoinAllowsEnter,
  arenaMemberTurnCopy,
  arenaPartyPath,
  arenaPartyShareCard,
  arenaRoomFormatCopy,
  arenaRoomGameLabel,
  arenaRoomTurnRecovery,
  ARENA_ROOM_TURN_TIMEOUT_MS,
  buildArenaRoomDisplayProjection,
  canStartArenaRoom,
  isArenaRoomFormat,
  isPrivateArenaDisplayPayload,
  nextArenaRoomTurn,
  rankArenaLeaderboard,
  type ArenaPartyShareCard,
  type ArenaLeaderboardEntry,
  type ArenaMemberTurnCopy,
  type ArenaRoomDisplayView,
  type ArenaRoomFormat,
  type ArenaRoomStatus,
} from "@/lib/arena/party";
import { justLiftMeasurementLabel } from "@/lib/arena/just-lift";
import { roomRecordNotificationFromResults } from "@/lib/arena/records";
import { isLiveArenaPackGame } from "@/lib/arena/game-pack";
import { isArenaPartyGame } from "@/lib/arena/game-definition";
import { buildCanonicalAbsoluteUrl } from "@/lib/server/canonical-app-origin";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import {
  cancelArenaRoom,
  createArenaRoom,
  getArenaMatch,
  getArenaRoom,
  getArenaRoomDisplay,
  issueArenaRoomSecrets,
  joinArenaRoom,
  leaveArenaRoom,
  listArenaMatchResults,
  listArenaRoomMembers,
  listArenaRoomsForAthlete,
  playAgainArenaRoom,
  previewArenaRoom,
  rotateArenaRoomCode,
  startArenaRoom,
  hostCompleteArenaRoom,
  resolveArenaRoomTurn,
} from "@/lib/arena/match-service";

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

async function displayLabel(
  supabase: Awaited<ReturnType<typeof createSupabaseServerComponentClient>>,
  athleteId: string
): Promise<string> {
  const { data } = await supabase.rpc("arena_display_label", {
    p_athlete_id: athleteId,
  });
  return typeof data === "string" && data.trim() ? data : "Athlete";
}

function joinError(status: string): string {
  switch (status) {
    case "rate_limited":
      return ARENA_CODE_RATE_LIMITED_ERROR;
    case "unauthenticated":
      return "Sign in to join this room.";
    case "closed":
      return "This room is closed.";
    case "started":
      return "This room already started.";
    case "full":
      return "This room is full.";
    default:
      return "That room code did not work.";
  }
}

export type ArenaPartyShare = ArenaPartyShareCard;

export type ArenaPartyPreviewView = {
  hostLabel: string;
  gameLabel: string;
  formatLabel: string;
  formatDetail: string;
  rulesLabel: string;
  memberCount: number;
  capacity: number;
  status: ArenaRoomStatus;
  canJoin: boolean;
};

export type ArenaRoomMemberView = {
  label: string;
  seedOrder: number;
  isYou: boolean;
  isUp: boolean;
  isHost: boolean;
  turnCopy: ArenaMemberTurnCopy;
  score: number | null;
  rank: number | null;
};

export type ArenaRoomView = {
  roomId: string;
  matchId: string | null;
  status: ArenaRoomStatus;
  format: ArenaRoomFormat;
  formatLabel: string;
  formatDetail: string;
  gameSlug: string;
  gameLabel: string;
  rulesLabel: string;
  measurementLabel: string;
  isHost: boolean;
  isYouUp: boolean;
  yourSeedOrder: number | null;
  yourScore: number | null;
  yourRank: number | null;
  currentLabel: string | null;
  nextLabel: string | null;
  /** When the open turn auto-closes as No score. */
  turnDeadlineAt: string | null;
  canTakeNoScore: boolean;
  canHostSkip: boolean;
  members: ArenaRoomMemberView[];
  leaderboard: ArenaLeaderboardEntry[];
  recordNotification: { label: string; score: number; headline: string } | null;
  canStart: boolean;
  canPlay: boolean;
  canPlayAgain: boolean;
  canHostComplete: boolean;
  isComplete: boolean;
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
    roomId: string;
  } | null;
};

function shareForCode(shortCode: string): ArenaPartyShare {
  return arenaPartyShareCard(
    shortCode,
    buildCanonicalAbsoluteUrl(arenaPartyPath(shortCode))
  );
}

export async function previewArenaPartyAction(code: string): Promise<
  | { ok: true; preview: ArenaPartyPreviewView }
  | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    if (!(await allowArenaCodePreview("party"))) {
      return { ok: false, error: ARENA_CODE_RATE_LIMITED_ERROR };
    }
    const preview = await previewArenaRoom(getSupabaseAdminClient(), hashArenaJoinSecret(code));
    if (!preview) return { ok: false, error: "That room code did not work." };
    const copy = arenaRoomFormatCopy(preview.format);
    const rules = sanitizeArenaRulesSnapshot(preview.rulesSnapshot);
    return {
      ok: true,
      preview: {
        hostLabel: preview.hostLabel,
        gameLabel: arenaRoomGameLabel(preview.gameSlug),
        formatLabel: copy.label,
        formatDetail: copy.detail,
        rulesLabel: rules ? formatArenaRules(rules) : copy.detail,
        memberCount: preview.memberCount,
        capacity: preview.capacity,
        status: preview.status,
        canJoin: preview.status === "lobby" && preview.memberCount < preview.capacity,
      },
    };
  } catch {
    return { ok: false, error: "That room code did not work." };
  }
}

export async function createArenaPartyAction(input: {
  format: string;
  rules: ArenaDuelRulesSnapshot;
}): Promise<
  | { ok: true; roomId: string; issued: ArenaPartyShare }
  | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  if (!isArenaRoomFormat(input.format)) {
    return { ok: false, error: "Choose Score Attack or Head to Head." };
  }
  const rules = sanitizeArenaRulesSnapshot(input.rules);
  if (!rules || !isLiveArenaPackGame(rules.gameSlug) || !isArenaPartyGame(rules.gameSlug)) {
    return { ok: false, error: "Choose a live Arena game." };
  }
  try {
    const { supabase } = await getAuthenticatedUser();
    const secrets = issueArenaRoomSecrets();
    const roomId = await createArenaRoom(supabase, {
      codeHash: secrets.codeHash,
      format: input.format,
      gameSlug: rules.gameSlug,
      rulesSnapshot: rules,
    });
    return { ok: true, roomId, issued: shareForCode(secrets.shortCode) };
  } catch {
    return { ok: false, error: "Could not create the room." };
  }
}

export async function joinArenaPartyAction(code: string): Promise<
  | { ok: true; roomId: string }
  | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const joined = await joinArenaRoom(supabase, hashArenaJoinSecret(code));
    if (!arenaJoinAllowsEnter(joined.result) || !joined.roomId) {
      return { ok: false, error: joinError(joined.result) };
    }
    return { ok: true, roomId: joined.roomId };
  } catch {
    return { ok: false, error: "Could not join that room." };
  }
}

export async function startArenaPartyAction(roomId: string): Promise<
  | { ok: true; matchId: string }
  | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const matchId = await startArenaRoom(supabase, roomId);
    return { ok: true, matchId };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("two athletes")) {
      return { ok: false, error: "Head to Head needs two athletes." };
    }
    if (message.includes("2 to 12")) {
      return { ok: false, error: "Score Attack needs 2 to 12 athletes." };
    }
    return { ok: false, error: "Could not start the session." };
  }
}

export async function rotateArenaPartyCodeAction(roomId: string): Promise<
  | { ok: true; issued: ArenaPartyShare }
  | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const secrets = issueArenaRoomSecrets();
    await rotateArenaRoomCode(supabase, {
      roomId,
      codeHash: secrets.codeHash,
    });
    return { ok: true, issued: shareForCode(secrets.shortCode) };
  } catch {
    return { ok: false, error: "Could not refresh the room code." };
  }
}

export async function leaveArenaPartyAction(
  roomId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { supabase } = await getAuthenticatedUser();
    const result = await leaveArenaRoom(supabase, roomId);
    if (result !== "ok") {
      return { ok: false, error: "You can only leave before the session starts." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not leave the room." };
  }
}

export async function cancelArenaPartyAction(
  roomId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { supabase } = await getAuthenticatedUser();
    const result = await cancelArenaRoom(supabase, roomId);
    if (result !== "ok") {
      return { ok: false, error: "Could not close the room." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not close the room." };
  }
}

export async function playAgainArenaPartyAction(
  roomId: string
): Promise<
  | { ok: true; roomId: string; issued: ArenaPartyShare }
  | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const secrets = issueArenaRoomSecrets();
    const nextId = await playAgainArenaRoom(supabase, {
      roomId,
      codeHash: secrets.codeHash,
    });
    return { ok: true, roomId: nextId, issued: shareForCode(secrets.shortCode) };
  } catch {
    return { ok: false, error: "Could not start a new round." };
  }
}

export async function hostCompleteArenaPartyAction(
  roomId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { supabase } = await getAuthenticatedUser();
    const result = await hostCompleteArenaRoom(supabase, roomId);
    if (result !== "ok") {
      return { ok: false, error: "Could not end the room." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not end the room." };
  }
}

export type ArenaRoomTurnChoice = "take_no_score" | "host_skip";

function resolveTurnError(status: string): string {
  switch (status) {
    case "already_scored":
      return "That score is already in.";
    case "not_live":
    case "no_turn":
      return "This turn is already closed.";
    case "too_early":
      return "The turn clock is still running.";
    case "forbidden":
      return "Only the athlete up or the host can close this turn.";
    default:
      return "Could not close the turn.";
  }
}

/**
 * Close a stalled turn as No score. Never fabricates a result; the room moves on
 * and the athlete simply has no score for this round.
 */
export async function resolveArenaRoomTurnAction(
  roomId: string,
  choice: ArenaRoomTurnChoice
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const status = await resolveArenaRoomTurn(supabase, {
      roomId,
      reason: choice === "host_skip" ? "host_skipped" : "no_score_taken",
    });
    if (status !== "ok") return { ok: false, error: resolveTurnError(status) };
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not close the turn." };
  }
}

export async function getArenaRoomViewAction(
  roomId: string
): Promise<{ ok: true; view: ArenaRoomView } | { ok: false; error: string }> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  return loadArenaRoomView(roomId, true);
}

async function loadArenaRoomView(
  roomId: string,
  allowTimeoutResolve: boolean
): Promise<{ ok: true; view: ArenaRoomView } | { ok: false; error: string }> {
  try {
    const { supabase, user } = await getAuthenticatedUser();
    const room = await getArenaRoom(supabase, roomId);
    if (!room) return { ok: false, error: "Room not found." };
    const members = await listArenaRoomMembers(supabase, roomId);
    if (!members.some((member) => member.athlete_id === user.id) && room.created_by !== user.id) {
      return { ok: false, error: "Room not found." };
    }
    const results = room.match_id
      ? await listArenaMatchResults(supabase, room.match_id)
      : [];
    const resultByAthlete = new Map(results.map((row) => [row.athlete_id, row]));
    const closedIds = new Set(
      members.filter((member) => member.turn_outcome != null).map((member) => member.athlete_id)
    );
    const currentTurnId = room.current_turn_athlete_id;
    const turnPending =
      room.status === "live" &&
      currentTurnId != null &&
      !resultByAthlete.has(currentTurnId) &&
      !closedIds.has(currentTurnId);
    if (
      allowTimeoutResolve &&
      turnPending &&
      room.turn_started_at &&
      Date.now() - Date.parse(room.turn_started_at) >= ARENA_ROOM_TURN_TIMEOUT_MS
    ) {
      const status = await resolveArenaRoomTurn(supabase, { roomId, reason: "turn_timeout" });
      if (status === "ok" || status === "already_scored") {
        return loadArenaRoomView(roomId, false);
      }
    }
    const labels = new Map<string, string>();
    for (const member of members) {
      labels.set(member.athlete_id, await displayLabel(supabase, member.athlete_id));
    }
    const ranked = rankArenaLeaderboard(
      members.map((member) => {
        const result = resultByAthlete.get(member.athlete_id);
        return {
          label: labels.get(member.athlete_id) ?? "Athlete",
          score: result?.score ?? null,
          completedAt: result?.completed_at ?? null,
          isYou: member.athlete_id === user.id,
          seedOrder: member.seed_order,
        };
      })
    );
    const you = members.find((member) => member.athlete_id === user.id);
    const youResult = resultByAthlete.get(user.id);
    const currentId = room.current_turn_athlete_id;
    const scoredIds = new Set([...results.map((row) => row.athlete_id), ...closedIds]);
    const nextId = nextArenaRoomTurn({
      members: members.map((member) => ({
        athleteId: member.athlete_id,
        seedOrder: member.seed_order,
      })),
      scoredAthleteIds: new Set(
        currentId ? [...scoredIds, currentId] : [...scoredIds]
      ),
    });
    const next = members.find((member) => member.athlete_id === nextId);
    const rules = sanitizeArenaRulesSnapshot(room.rules_snapshot);
    const copy = arenaRoomFormatCopy(room.format);
    const isYouUp =
      room.status === "live" &&
      currentId === user.id &&
      youResult == null &&
      !closedIds.has(user.id) &&
      Boolean(room.match_id);
    const match = room.match_id ? await getArenaMatch(supabase, room.match_id) : null;
    const matchOpen = match?.status === "open" || match?.status === "active";
    const isComplete = room.status === "complete" || match?.status === "complete";
    const recovery = arenaRoomTurnRecovery({
      roomStatus: isComplete ? "complete" : room.status,
      hasCurrentTurn: currentId != null && Boolean(room.match_id),
      currentTurnClosed: !turnPending,
      isYouUp,
      isHost: room.created_by === user.id,
      turnStartedAt: room.turn_started_at,
      nowMs: Date.now(),
    });
    const recordNotification = roomRecordNotificationFromResults({
      results: results.map((row) => ({
        athleteId: row.athlete_id,
        score: row.score,
        completedAt: row.completed_at,
        comparableKey: row.comparable_key,
        measurementClass: row.measurement_class,
        leaderboardEligible: row.leaderboard_eligible,
      })),
      labels,
    });
    const memberViews: ArenaRoomMemberView[] = members.map((member) => {
      const board = ranked.find(
        (row) => row.isYou === (member.athlete_id === user.id) && row.seedOrder === member.seed_order
      );
      const hasScore = resultByAthlete.has(member.athlete_id);
      return {
        label: labels.get(member.athlete_id) ?? "Athlete",
        seedOrder: member.seed_order,
        isYou: member.athlete_id === user.id,
        isUp: room.current_turn_athlete_id === member.athlete_id && room.status === "live",
        isHost: member.athlete_id === room.created_by,
        turnCopy: arenaMemberTurnCopy({
          isUp: room.current_turn_athlete_id === member.athlete_id && room.status === "live",
          hasScore,
          isComplete,
          isNext: member.athlete_id === nextId,
          hasNoScoreOutcome: member.turn_outcome != null,
        }),
        score: resultByAthlete.get(member.athlete_id)?.score ?? null,
        rank: board?.rank ?? null,
      };
    });
    return {
      ok: true,
      view: {
        roomId: room.id,
        matchId: room.match_id,
        status: room.status,
        format: room.format,
        formatLabel: copy.label,
        formatDetail: copy.detail,
        gameSlug: room.game_slug,
        gameLabel: arenaRoomGameLabel(room.game_slug),
        rulesLabel: rules ? formatArenaRules(rules) : copy.detail,
        measurementLabel:
          room.game_slug === "react"
            ? justLiftMeasurementLabel("local_device")
            : justLiftMeasurementLabel("camera_estimated"),
        isHost: room.created_by === user.id,
        isYouUp,
        yourSeedOrder: you?.seed_order ?? null,
        yourScore: youResult?.score ?? null,
        yourRank: ranked.find((row) => row.isYou)?.rank ?? null,
        currentLabel: currentId && !isComplete ? (labels.get(currentId) ?? "Athlete") : null,
        nextLabel: next && !isComplete ? (labels.get(next.athlete_id) ?? "Athlete") : null,
        turnDeadlineAt: recovery.deadlineAt,
        canTakeNoScore: recovery.canTakeNoScore,
        canHostSkip: recovery.canHostSkip,
        members: memberViews,
        leaderboard: ranked,
        recordNotification,
        canStart:
          room.created_by === user.id &&
          canStartArenaRoom({
            format: room.format,
            memberCount: members.length,
          }) &&
          room.status === "lobby",
        canPlay: isYouUp && matchOpen,
        canPlayAgain: room.created_by === user.id && room.status === "complete",
        canHostComplete: room.created_by === user.id && room.status === "live",
        isComplete,
        play:
          isYouUp && matchOpen && rules && room.match_id
            ? {
                gameSlug: rules.gameSlug,
                path: rules.path,
                optionId: rules.optionId,
                exerciseType: rules.exerciseType,
                objective: rules.objective,
                loadClass: rules.loadClass,
                challengeId: rules.challengeId,
                targetBpm: rules.targetBpm,
                matchId: room.match_id,
                roomId: room.id,
              }
            : null,
      },
    };
  } catch {
    return { ok: false, error: "Room not found." };
  }
}

export async function getArenaRoomDisplayAction(
  roomId: string
): Promise<{ ok: true; view: ArenaRoomDisplayView } | { ok: false; error: string }> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const room = await getArenaRoom(supabase, roomId);
    const display = await getArenaRoomDisplay(supabase, roomId);
    if (!room || !display) return { ok: false, error: "Display not available." };
    const view = buildArenaRoomDisplayProjection({
      gameSlug: room.game_slug,
      format: room.format,
      status: room.status,
      rules: sanitizeArenaRulesSnapshot(room.rules_snapshot),
      currentAthlete: display.currentAthlete,
      currentScore: display.currentScore,
      nextAthlete: display.nextAthlete,
      leaderboard: display.leaderboard,
      recordNotification: display.recordNotification,
    });
    if (isPrivateArenaDisplayPayload(view as unknown as Record<string, unknown>)) {
      return { ok: false, error: "Display not available." };
    }
    return { ok: true, view };
  } catch {
    return { ok: false, error: "Display not available." };
  }
}

export type ArenaRecentPartyItem = {
  roomId: string;
  gameLabel: string;
  gameSlug: string;
  placement: number | null;
  fieldSize: number;
  myScore: number | null;
  status: ArenaRoomStatus;
};

export async function listRecentArenaPartyAction(): Promise<ArenaRecentPartyItem[]> {
  if (FLAGS.demoMode) return [];
  try {
    const { supabase, user } = await getAuthenticatedUser();
    const rooms = await listArenaRoomsForAthlete(supabase, {
      athleteId: user.id,
      limit: 6,
    });
    const items: ArenaRecentPartyItem[] = [];
    for (const room of rooms) {
      if (room.status !== "complete") continue;
      const members = await listArenaRoomMembers(supabase, room.id);
      const results = room.match_id
        ? await listArenaMatchResults(supabase, room.match_id)
        : [];
      const ranked = rankArenaLeaderboard(
        members.map((member) => {
          const result = results.find((row) => row.athlete_id === member.athlete_id);
          return {
            label: "Athlete",
            score: result?.score ?? null,
            completedAt: result?.completed_at ?? null,
            isYou: member.athlete_id === user.id,
            seedOrder: member.seed_order,
          };
        })
      );
      const you = ranked.find((row) => row.isYou);
      items.push({
        roomId: room.id,
        gameLabel: arenaRoomGameLabel(room.game_slug),
        gameSlug: room.game_slug,
        placement: you?.rank ?? null,
        fieldSize: members.length,
        myScore: you?.score ?? null,
        status: room.status,
      });
      if (items.length >= 3) break;
    }
    return items;
  } catch {
    return [];
  }
}
