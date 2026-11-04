"use server";

import { readSupabaseUser } from "@/lib/auth/request-user";

import { FLAGS } from "@/config/feature-flags";
import { allowArenaCodePreview, ARENA_CODE_RATE_LIMITED_ERROR } from "@/lib/arena/code-lookup-guard";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { arenaCrewSeatKey } from "@/lib/arena/season-keys";
import { hashArenaJoinSecret } from "@/lib/arena/async-duel";
import {
  aggregateArenaCrewScore,
  arenaCrewFairnessCopy,
  arenaCrewJoinAllowsEnter,
  arenaCrewPath,
  arenaCrewShareCard,
  canJoinArenaCrew,
  type ArenaCrewShareCard,
  type ArenaCrewStatus,
} from "@/lib/arena/crew";
import { buildCanonicalAbsoluteUrl } from "@/lib/server/canonical-app-origin";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import {
  createArenaCrew,
  disbandArenaCrew,
  getArenaCrew,
  issueArenaCrewSecrets,
  joinArenaCrew,
  leaveArenaCrew,
  listArenaCrewMembers,
  listArenaCrewsForAthlete,
  previewArenaCrew,
  rotateArenaCrewCode,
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

function shareForCode(shortCode: string): ArenaCrewShareCard {
  return arenaCrewShareCard(
    shortCode,
    buildCanonicalAbsoluteUrl(arenaCrewPath(shortCode))
  );
}

function joinError(status: string): string {
  switch (status) {
    case "rate_limited":
      return ARENA_CODE_RATE_LIMITED_ERROR;
    case "unauthenticated":
      return "Sign in to join this crew.";
    case "closed":
      return "This crew is closed.";
    case "full":
      return "This crew is full.";
    case "in_other_crew":
      return "Leave your current crew first.";
    default:
      return "That crew code did not work.";
  }
}

export type ArenaCrewShare = ArenaCrewShareCard;

export type ArenaCrewPreviewView = {
  name: string;
  hostLabel: string;
  memberCount: number;
  capacity: number;
  status: ArenaCrewStatus;
  canJoin: boolean;
};

export type ArenaCrewMemberView = {
  memberKey: string;
  label: string;
  seedOrder: number;
  isYou: boolean;
  isCaptain: boolean;
};

export type ArenaCrewView = {
  crewId: string;
  name: string;
  status: ArenaCrewStatus;
  isCaptain: boolean;
  members: ArenaCrewMemberView[];
  fairnessLabel: string;
  fairnessDetail: string;
  contribution: ReturnType<typeof aggregateArenaCrewScore> | null;
};

export async function previewArenaCrewAction(code: string): Promise<
  | { ok: true; preview: ArenaCrewPreviewView }
  | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    if (!(await allowArenaCodePreview("crew"))) {
      return { ok: false, error: ARENA_CODE_RATE_LIMITED_ERROR };
    }
    const preview = await previewArenaCrew(getSupabaseAdminClient(), hashArenaJoinSecret(code));
    if (!preview) return { ok: false, error: "That crew code did not work." };
    return {
      ok: true,
      preview: {
        name: preview.name,
        hostLabel: preview.hostLabel,
        memberCount: preview.memberCount,
        capacity: preview.capacity,
        status: preview.status,
        canJoin: canJoinArenaCrew({
          status: preview.status,
          memberCount: preview.memberCount,
        }),
      },
    };
  } catch {
    return { ok: false, error: "That crew code did not work." };
  }
}

export async function createArenaCrewAction(input: { name: string }): Promise<
  | { ok: true; crewId: string; issued: ArenaCrewShare }
  | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  const name = input.name.trim().slice(0, 40);
  if (!name) return { ok: false, error: "Name your crew." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const secrets = issueArenaCrewSecrets();
    const crewId = await createArenaCrew(supabase, {
      codeHash: secrets.codeHash,
      name,
    });
    return { ok: true, crewId, issued: shareForCode(secrets.shortCode) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("already in a crew")) {
      return { ok: false, error: "Leave your current crew first." };
    }
    return { ok: false, error: "Could not create the crew." };
  }
}

export async function joinArenaCrewAction(code: string): Promise<
  | { ok: true; crewId: string }
  | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const joined = await joinArenaCrew(supabase, hashArenaJoinSecret(code));
    if (!arenaCrewJoinAllowsEnter(joined.result) || !joined.crewId) {
      return { ok: false, error: joinError(joined.result) };
    }
    return { ok: true, crewId: joined.crewId };
  } catch {
    return { ok: false, error: "Could not join that crew." };
  }
}

export type ArenaCrewListItem = {
  crewId: string;
  name: string;
  status: ArenaCrewStatus;
  isCaptain: boolean;
};

export async function getMyArenaCrewAction(): Promise<
  { ok: true; crew: ArenaCrewListItem | null } | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase, user } = await getAuthenticatedUser();
    const crews = await listArenaCrewsForAthlete(supabase, { athleteId: user.id });
    const active = crews.find((row) => row.status === "active") ?? null;
    return {
      ok: true,
      crew: active
        ? {
            crewId: active.id,
            name: active.name,
            status: active.status,
            isCaptain: active.created_by === user.id,
          }
        : null,
    };
  } catch {
    return { ok: false, error: "Could not load your crew." };
  }
}

export async function getArenaCrewViewAction(
  crewId: string
): Promise<{ ok: true; view: ArenaCrewView } | { ok: false; error: string }> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase, user } = await getAuthenticatedUser();
    const crew = await getArenaCrew(supabase, crewId);
    if (!crew) return { ok: false, error: "Crew not found." };
    const members = await listArenaCrewMembers(supabase, crewId);
    if (!members.some((member) => member.athlete_id === user.id) && crew.created_by !== user.id) {
      return { ok: false, error: "Crew not found." };
    }
    const memberViews: ArenaCrewMemberView[] = [];
    for (const member of members) {
      memberViews.push({
        memberKey: arenaCrewSeatKey(member.seed_order),
        label: await displayLabel(supabase, member.athlete_id),
        seedOrder: member.seed_order,
        isYou: member.athlete_id === user.id,
        isCaptain: crew.created_by === member.athlete_id,
      });
    }
    const fairness = arenaCrewFairnessCopy();
    return {
      ok: true,
      view: {
        crewId: crew.id,
        name: crew.name,
        status: crew.status,
        isCaptain: crew.created_by === user.id,
        members: memberViews,
        fairnessLabel: fairness.label,
        fairnessDetail: fairness.detail,
        contribution: aggregateArenaCrewScore(
          memberViews.map((member) => ({
            memberKey: member.memberKey,
            label: member.label,
            points: 0,
          }))
        ),
      },
    };
  } catch {
    return { ok: false, error: "Crew not found." };
  }
}

export async function rotateArenaCrewCodeAction(crewId: string): Promise<
  | { ok: true; issued: ArenaCrewShare }
  | { ok: false; error: string }
> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const secrets = issueArenaCrewSecrets();
    await rotateArenaCrewCode(supabase, { crewId, codeHash: secrets.codeHash });
    return { ok: true, issued: shareForCode(secrets.shortCode) };
  } catch {
    return { ok: false, error: "Could not refresh the crew code." };
  }
}

export async function leaveArenaCrewAction(
  crewId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const result = await leaveArenaCrew(supabase, crewId);
    if (result === "captain") {
      return { ok: false, error: "Disband the crew or stay until it is empty." };
    }
    if (result !== "ok") return { ok: false, error: "Could not leave the crew." };
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not leave the crew." };
  }
}

export async function disbandArenaCrewAction(
  crewId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!FLAGS.gameMode) return { ok: false, error: "Arena is not available." };
  try {
    const { supabase } = await getAuthenticatedUser();
    const result = await disbandArenaCrew(supabase, crewId);
    if (result !== "ok") return { ok: false, error: "Could not disband the crew." };
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not disband the crew." };
  }
}
