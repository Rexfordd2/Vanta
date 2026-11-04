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
  arenaEventChampion,
  arenaEventFormatCopy,
  arenaEventGameLabel,
  arenaEventPath,
  arenaEventPhaseLabel,
  arenaEventPodium,
  arenaEventResultShareText,
  arenaEventShareCard,
  arenaEventJoinAllowsEnter,
  buildArenaEventDisplayProjection,
  buildArenaEventRulesPayload,
  canJoinArenaEvent,
  canStartArenaEventGame,
  clampArenaEventCapacity,
  clampArenaEventFinalists,
  isArenaEventFormat,
  isSilentScoreRewriteAction,
  rankEventLeaderboard,
  readArenaEventRulesByGame,
  sanitizeArenaSponsorLabel,
  venueAudioCueCopy,
  type ArenaEventFormat,
  type ArenaEventShareCard,
  type ArenaEventStatus,
  type ArenaLeaderboardEntry,
} from "@/lib/arena/event";
import { justLiftMeasurementLabel } from "@/lib/arena/just-lift";
import { isLiveArenaPackGame } from "@/lib/arena/game-pack";
import { buildCanonicalAbsoluteUrl } from "@/lib/server/canonical-app-origin";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import {
  advanceArenaEventFinalists,
  cancelArenaEvent,
  closeArenaEventGame,
  createArenaEvent,
  endArenaEvent,
  flagArenaEventResult,
  getArenaEvent,
  getArenaEventDisplay,
  getArenaMatch,
  issueArenaEventSecrets,
  joinArenaEvent,
  leaveArenaEvent,
  listArenaEventFlags,
  listArenaEventMembers,
  listArenaEventsForAthlete,
  listArenaMatchResults,
  previewArenaEvent,
  rotateArenaEventCode,
  setArenaEventAudio,
  startArenaEventGame,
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

async function eventMemberLabel(
  supabase: Awaited<ReturnType<typeof createSupabaseServerComponentClient>>,
  eventId: string,
  athleteId: string
): Promise<string> {
  const { data } = await supabase.rpc("arena_event_member_label", {
    p_event_id: eventId,
    p_athlete_id: athleteId,
  });
  return typeof data === "string" && data.trim() ? data : "Athlete";
}

function joinError(status: string): string {
  switch (status) {
    case "rate_limited":
      return ARENA_CODE_RATE_LIMITED_ERROR;
    case "unauthenticated":
      return "Sign in to join this event.";
    case "closed":
      return "This event is closed.";
    case "started":
      return "The final already started.";
    case "full":
      return "This event is full.";
    default:
      return "That event code did not work.";
  }
}

function shareForCode(shortCode: string): ArenaEventShareCard {
  return arenaEventShareCard(
    shortCode,
    buildCanonicalAbsoluteUrl(arenaEventPath(shortCode))
  );
}

function rulesForGame(
  snapshot: unknown,
  gameSlug: string
): ArenaDuelRulesSnapshot | null {
  const byGame = readArenaEventRulesByGame(snapshot);
  return sanitizeArenaRulesSnapshot(byGame[gameSlug] ?? snapshot);
}

export type ArenaEventShare = ArenaEventShareCard;

export type ArenaEventPreviewView = {
  name: string;
  locationLabel: string;
  hostLabel: string;
  formatLabel: string;
  formatDetail: string;
  gamesLabel: string;
  memberCount: number;
  capacity: number;
  status: ArenaEventStatus;
  startsAt: string;
  endsAt: string;
  canJoin: boolean;
};

export type ArenaEventListItem = {
  eventId: string;
  name: string;
  locationLabel: string;
  status: ArenaEventStatus;
  formatLabel: string;
  isHost: boolean;
};

export type ArenaEventMemberView = {
  label: string;
  seedOrder: number;
  isYou: boolean;
  isUp: boolean;
  isFinalist: boolean;
  memberStatus: string;
  score: number | null;
  rank: number | null;
  resultId: string | null;
};

export type ArenaEventFlagView = {
  resultId: string | null;
  athleteLabel: string;
  kind: "flagged" | "disqualified";
  reason: string;
};

export type ArenaEventView = {
  eventId: string;
  matchId: string | null;
  name: string;
  locationLabel: string;
  status: ArenaEventStatus;
  format: ArenaEventFormat;
  formatLabel: string;
  formatDetail: string;
  phaseLabel: string;
  gameLabel: string;
  gamesOffered: string[];
  rulesLabel: string;
  measurementLabel: string;
  isHost: boolean;
  isYouUp: boolean;
  yourSeedOrder: number | null;
  yourScore: number | null;
  yourRank: number | null;
  currentLabel: string | null;
  nextLabel: string | null;
  members: ArenaEventMemberView[];
  leaderboard: ArenaLeaderboardEntry[];
  podium: ArenaLeaderboardEntry[];
  champion: ArenaLeaderboardEntry | null;
  flags: ArenaEventFlagView[];
  recordNotification: { label: string; score: number } | null;
  sponsorLabel: string | null;
  venueAudioCues: boolean;
  venueAudioLabel: string;
  venueAudioDetail: string;
  genericDisplay: boolean;
  capacity: number;
  finalistCount: number;
  canStart: boolean;
  canCloseGame: boolean;
  canAdvance: boolean;
  canStartFinal: boolean;
  canPlay: boolean;
  canEnd: boolean;
  isComplete: boolean;
  resultShareText: string;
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
    eventId: string;
  } | null;
};

function sanitizeEventGames(games: string[]): string[] {
  const unique = [...new Set(games.map((game) => game.trim()).filter(Boolean))];
  return unique.filter((game) => isLiveArenaPackGame(game)).slice(0, 8);
}

function sanitizeEventRules(
  games: string[],
  byGame: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  const next: Record<string, unknown> = {};
  for (const game of games) {
    const rules = sanitizeArenaRulesSnapshot(byGame?.[game] ?? null);
    if (!rules || rules.gameSlug !== game) return null;
    next[game] = rules;
  }
  return buildArenaEventRulesPayload(next);
}

export async function previewArenaEventAction(code: string): Promise<
  | { ok: true; preview: ArenaEventPreviewView }
  | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    if (!(await allowArenaCodePreview("event"))) {
      return { ok: false, error: ARENA_CODE_RATE_LIMITED_ERROR };
    }
    const preview = await previewArenaEvent(getSupabaseAdminClient(), hashArenaJoinSecret(code));
    if (!preview) return { ok: false, error: "That event code did not work." };
    const copy = arenaEventFormatCopy(preview.format);
    return {
      ok: true,
      preview: {
        name: preview.name,
        locationLabel: preview.locationLabel,
        hostLabel: preview.hostLabel,
        formatLabel: copy.label,
        formatDetail: copy.detail,
        gamesLabel: preview.gamesOffered.map(arenaEventGameLabel).join(" · "),
        memberCount: preview.memberCount,
        capacity: preview.capacity,
        status: preview.status,
        startsAt: preview.startsAt,
        endsAt: preview.endsAt,
        canJoin: canJoinArenaEvent({
          status: preview.status,
          format: preview.format,
          memberCount: preview.memberCount,
          capacity: preview.capacity,
        }),
      },
    };
  } catch {
    return { ok: false, error: "That event code did not work." };
  }
}

export async function createArenaEventAction(input: {
  name: string;
  locationLabel: string;
  startsAt: string;
  endsAt: string;
  format: string;
  games: string[];
  rulesByGame: Record<string, unknown>;
  capacity?: number;
  finalistCount?: number;
  genericDisplay?: boolean;
  sponsorLabel?: string | null;
  venueAudioCues?: boolean;
}): Promise<
  | { ok: true; eventId: string; issued: ArenaEventShare }
  | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  if (!isArenaEventFormat(input.format)) {
    return { ok: false, error: "Choose Open leaderboard or Qualifier + Final." };
  }
  const name = input.name.trim().slice(0, 80);
  const locationLabel = input.locationLabel.trim().slice(0, 80);
  if (!name || !locationLabel) {
    return { ok: false, error: "Name and location are required." };
  }
  const startsAt = Date.parse(input.startsAt);
  const endsAt = Date.parse(input.endsAt);
  if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt) {
    return { ok: false, error: "Set a valid event window." };
  }
  const games = sanitizeEventGames(input.games);
  if (games.length === 0) return { ok: false, error: "Choose at least one live Arena game." };
  const rulesSnapshot = sanitizeEventRules(games, input.rulesByGame);
  if (!rulesSnapshot) return { ok: false, error: "Choose a live Arena game." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const secrets = issueArenaEventSecrets();
    const eventId = await createArenaEvent(supabase, {
      codeHash: secrets.codeHash,
      name,
      locationLabel,
      startsAt: new Date(startsAt).toISOString(),
      endsAt: new Date(endsAt).toISOString(),
      format: input.format,
      games,
      capacity: clampArenaEventCapacity(input.capacity ?? 24),
      finalistCount: clampArenaEventFinalists(input.finalistCount ?? 4),
      genericDisplay: input.genericDisplay === true,
      sponsorLabel: sanitizeArenaSponsorLabel(input.sponsorLabel),
      venueAudioCues: input.venueAudioCues === true,
      rulesSnapshot,
    });
    return { ok: true, eventId, issued: shareForCode(secrets.shortCode) };
  } catch {
    return { ok: false, error: "Could not create the event." };
  }
}

export async function joinArenaEventAction(code: string): Promise<
  | { ok: true; eventId: string }
  | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const joined = await joinArenaEvent(supabase, hashArenaJoinSecret(code));
    if (!arenaEventJoinAllowsEnter(joined.result) || !joined.eventId) {
      return { ok: false, error: joinError(joined.result) };
    }
    return { ok: true, eventId: joined.eventId };
  } catch {
    return { ok: false, error: "Could not join that event." };
  }
}

export async function listArenaEventsAction(): Promise<ArenaEventListItem[]> {
  if (!FLAGS.gameMode) return [];
  try {
    const { supabase, user } = await getAuthenticatedUser();
    const rows = await listArenaEventsForAthlete(supabase, { athleteId: user.id, limit: 12 });
    return rows.map((row) => ({
      eventId: row.id,
      name: row.name,
      locationLabel: row.location_label,
      status: row.status,
      formatLabel: arenaEventFormatCopy(row.format).label,
      isHost: row.created_by === user.id,
    }));
  } catch {
    return [];
  }
}

export async function startArenaEventGameAction(input: {
  eventId: string;
  gameSlug: string;
}): Promise<{ ok: true; matchId: string } | { ok: false; error: string }> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  if (!isLiveArenaPackGame(input.gameSlug)) {
    return { ok: false, error: "Choose a live Arena game." };
  }
  try {
    const { supabase } = await getAuthenticatedUser();
    const matchId = await startArenaEventGame(supabase, input.eventId, input.gameSlug);
    return { ok: true, matchId };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("two athletes")) {
      return { ok: false, error: "Events need at least two athletes." };
    }
    if (message.includes("advance finalists")) {
      return { ok: false, error: "Advance finalists before starting the final." };
    }
    if (message.includes("already live")) {
      return { ok: false, error: "Close the current game first." };
    }
    return { ok: false, error: "Could not start the game." };
  }
}

export async function closeArenaEventGameAction(
  eventId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { supabase } = await getAuthenticatedUser();
    const result = await closeArenaEventGame(supabase, eventId);
    if (result !== "ok") return { ok: false, error: "Could not close the game." };
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not close the game." };
  }
}

export async function flagArenaEventAttemptAction(input: {
  eventId: string;
  resultId: string;
  kind: "flagged" | "disqualified";
  reason: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (isSilentScoreRewriteAction(input.kind)) {
    return { ok: false, error: "Hosts cannot rewrite scores." };
  }
  if (input.reason.trim().length < 3) {
    return { ok: false, error: "Give a reason so the correction is auditable." };
  }
  try {
    const { supabase } = await getAuthenticatedUser();
    const result = await flagArenaEventResult(supabase, {
      eventId: input.eventId,
      resultId: input.resultId,
      kind: input.kind,
      reason: input.reason.trim(),
    });
    if (result !== "ok") {
      return { ok: false, error: "Could not flag that attempt." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not flag that attempt." };
  }
}

export async function advanceArenaEventFinalistsAction(
  eventId: string
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  try {
    const { supabase } = await getAuthenticatedUser();
    const count = await advanceArenaEventFinalists(supabase, eventId);
    return { ok: true, count };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("two eligible")) {
      return { ok: false, error: "Need two eligible qualifier scores." };
    }
    return { ok: false, error: "Could not advance finalists." };
  }
}

export async function endArenaEventAction(
  eventId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { supabase } = await getAuthenticatedUser();
    const result = await endArenaEvent(supabase, eventId);
    if (result !== "ok") return { ok: false, error: "Could not end the event." };
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not end the event." };
  }
}

export async function setArenaEventAudioAction(input: {
  eventId: string;
  enabled: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { supabase } = await getAuthenticatedUser();
    const result = await setArenaEventAudio(supabase, input.eventId, input.enabled);
    if (result !== "ok") return { ok: false, error: "Could not update venue audio." };
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not update venue audio." };
  }
}

export async function rotateArenaEventCodeAction(eventId: string): Promise<
  | { ok: true; issued: ArenaEventShare }
  | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const secrets = issueArenaEventSecrets();
    await rotateArenaEventCode(supabase, {
      eventId,
      codeHash: secrets.codeHash,
    });
    return { ok: true, issued: shareForCode(secrets.shortCode) };
  } catch {
    return { ok: false, error: "Could not refresh the event code." };
  }
}

export async function leaveArenaEventAction(
  eventId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { supabase } = await getAuthenticatedUser();
    const result = await leaveArenaEvent(supabase, eventId);
    if (result !== "ok") {
      return { ok: false, error: "You can only leave before the event starts." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not leave the event." };
  }
}

export async function cancelArenaEventAction(
  eventId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { supabase } = await getAuthenticatedUser();
    const result = await cancelArenaEvent(supabase, eventId);
    if (result !== "ok") {
      return { ok: false, error: "Could not cancel the event." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not cancel the event." };
  }
}

export async function getArenaEventViewAction(
  eventId: string
): Promise<{ ok: true; view: ArenaEventView } | { ok: false; error: string }> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase, user } = await getAuthenticatedUser();
    const event = await getArenaEvent(supabase, eventId);
    if (!event) return { ok: false, error: "Event not found." };
    const members = await listArenaEventMembers(supabase, eventId);
    if (!members.some((member) => member.athlete_id === user.id) && event.created_by !== user.id) {
      return { ok: false, error: "Event not found." };
    }
    const boardMatchId =
      event.status === "final" || event.final_match_id
        ? (event.final_match_id ?? event.current_match_id)
        : (event.current_match_id ?? event.qualifier_match_id);
    const results = boardMatchId ? await listArenaMatchResults(supabase, boardMatchId) : [];
    const resultByAthlete = new Map(results.map((row) => [row.athlete_id, row]));
    const flags = await listArenaEventFlags(supabase, eventId);
    const dqIds = new Set(
      flags.filter((row) => row.kind === "disqualified").map((row) => row.athlete_id)
    );
    const labels = new Map<string, string>();
    for (const member of members) {
      labels.set(member.athlete_id, await eventMemberLabel(supabase, eventId, member.athlete_id));
    }
    const ranked = rankEventLeaderboard(
      members.map((member) => {
        const result = resultByAthlete.get(member.athlete_id);
        return {
          label: labels.get(member.athlete_id) ?? "Athlete",
          score: result?.score ?? null,
          completedAt: result?.completed_at ?? null,
          isYou: member.athlete_id === user.id,
          seedOrder: member.seed_order,
          disqualified: dqIds.has(member.athlete_id) || member.member_status === "disqualified",
        };
      })
    );
    const memberViews: ArenaEventMemberView[] = members.map((member) => {
      const result = resultByAthlete.get(member.athlete_id);
      const board = ranked.find(
        (row) => row.isYou === (member.athlete_id === user.id) && row.seedOrder === member.seed_order
      );
      return {
        label: labels.get(member.athlete_id) ?? "Athlete",
        seedOrder: member.seed_order,
        isYou: member.athlete_id === user.id,
        isUp:
          event.current_turn_athlete_id === member.athlete_id &&
          (event.status === "live" || event.status === "final"),
        isFinalist: member.is_finalist,
        memberStatus: member.member_status,
        score: result?.score ?? null,
        rank: board?.rank ?? null,
        resultId: result?.id ?? null,
      };
    });
    const you = members.find((member) => member.athlete_id === user.id);
    const youResult = resultByAthlete.get(user.id);
    const currentId = event.current_turn_athlete_id;
    const next = members.find(
      (member) =>
        member.athlete_id !== currentId &&
        member.member_status === "joined" &&
        (event.status !== "final" || member.is_finalist) &&
        !resultByAthlete.has(member.athlete_id)
    );
    const gameSlug = event.current_game_slug ?? event.games_offered[0] ?? "just-lift";
    const rules = rulesForGame(event.rules_snapshot, gameSlug);
    const copy = arenaEventFormatCopy(event.format);
    const match = event.current_match_id ? await getArenaMatch(supabase, event.current_match_id) : null;
    const matchOpen = match?.status === "open" || match?.status === "active";
    const isYouUp =
      (event.status === "live" || event.status === "final") &&
      currentId === user.id &&
      youResult == null &&
      Boolean(event.current_match_id);
    const isHost = event.created_by === user.id;
    const finalistsReady = members.some((member) => member.is_finalist);
    const youRank = ranked.find((row) => row.isYou)?.rank ?? null;
    const podium = arenaEventPodium(ranked);
    const champion = arenaEventChampion(ranked);
    const audio = venueAudioCueCopy(event.venue_audio_cues);
    const display = await getArenaEventDisplay(supabase, eventId);
    return {
      ok: true,
      view: {
        eventId: event.id,
        matchId: event.current_match_id,
        name: event.name,
        locationLabel: event.location_label,
        status: event.status,
        format: event.format,
        formatLabel: copy.label,
        formatDetail: copy.detail,
        phaseLabel: arenaEventPhaseLabel({ format: event.format, status: event.status }),
        gameLabel: arenaEventGameLabel(gameSlug),
        gamesOffered: event.games_offered,
        rulesLabel: rules ? formatArenaRules(rules) : copy.detail,
        measurementLabel: justLiftMeasurementLabel("camera_estimated"),
        isHost,
        isYouUp,
        yourSeedOrder: you?.seed_order ?? null,
        yourScore: youResult?.score ?? null,
        yourRank: youRank,
        currentLabel: currentId ? (labels.get(currentId) ?? "Athlete") : null,
        nextLabel: next ? (labels.get(next.athlete_id) ?? "Athlete") : null,
        members: memberViews,
        leaderboard: ranked,
        podium,
        champion,
        flags: flags.map((row) => ({
          resultId: row.result_id,
          athleteLabel: labels.get(row.athlete_id) ?? "Athlete",
          kind: row.kind === "disqualified" ? "disqualified" : "flagged",
          reason: row.reason,
        })),
        recordNotification: display?.recordNotification ?? null,
        sponsorLabel: event.sponsor_label,
        venueAudioCues: event.venue_audio_cues,
        venueAudioLabel: audio.label,
        venueAudioDetail: audio.detail,
        genericDisplay: event.generic_display,
        capacity: event.capacity,
        finalistCount: event.finalist_count,
        canStart:
          isHost &&
          canStartArenaEventGame({
            memberCount: members.filter((member) => member.member_status !== "withdrawn").length,
            status: event.status,
          }) &&
          !matchOpen &&
          event.status !== "complete" &&
          event.status !== "cancelled" &&
          !(
            event.format === "qualifier_final" &&
            Boolean(event.qualifier_match_id) &&
            !event.final_match_id &&
            !finalistsReady
          ),
        canCloseGame: isHost && matchOpen,
        canAdvance:
          isHost &&
          event.format === "qualifier_final" &&
          Boolean(event.qualifier_match_id) &&
          !event.final_match_id &&
          event.status === "live" &&
          !matchOpen,
        canStartFinal:
          isHost &&
          event.format === "qualifier_final" &&
          finalistsReady &&
          !event.final_match_id &&
          !matchOpen &&
          event.status !== "complete" &&
          event.status !== "cancelled",
        canPlay: isYouUp && matchOpen,
        canEnd: isHost && event.status !== "complete" && event.status !== "cancelled",
        isComplete: event.status === "complete",
        resultShareText: arenaEventResultShareText({
          eventName: event.name,
          championLabel: champion?.label ?? null,
          yourPlace: youRank,
          yourScoreLabel: youResult?.score != null ? String(youResult.score) : null,
        }),
        play:
          isYouUp && matchOpen && rules && event.current_match_id
            ? {
                gameSlug: rules.gameSlug,
                path: rules.path,
                optionId: rules.optionId,
                exerciseType: rules.exerciseType,
                objective: rules.objective,
                loadClass: rules.loadClass,
                challengeId: rules.challengeId,
                targetBpm: rules.targetBpm,
                matchId: event.current_match_id,
                eventId: event.id,
              }
            : null,
      },
    };
  } catch {
    return { ok: false, error: "Event not found." };
  }
}

export async function getArenaEventDisplayAction(eventId: string): Promise<
  | { ok: true; view: ReturnType<typeof buildArenaEventDisplayProjection> }
  | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const display = await getArenaEventDisplay(supabase, eventId);
    if (!display) return { ok: false, error: "Display not available." };
    const view = buildArenaEventDisplayProjection({
      eventName: display.eventName,
      locationLabel: display.locationLabel,
      format: display.format,
      status: display.status,
      game: arenaEventGameLabel(display.game),
      phaseLabel: display.phaseLabel,
      currentAthlete: display.currentAthlete,
      currentScore: display.currentScore,
      nextAthlete: display.nextAthlete,
      leaderboard: display.leaderboard,
      recordNotification: display.recordNotification,
      sponsorLabel: display.sponsorLabel,
      venueAudioCues: display.venueAudioCues,
    });
    return { ok: true, view };
  } catch {
    return { ok: false, error: "Display not available." };
  }
}
