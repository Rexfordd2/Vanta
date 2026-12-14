"use server";

/**
 * Read-only data for Vanta V2 performance reports (Phase 6). Reports are built and
 * rendered on the person's device from records they can already see; these actions
 * only fill in what the result screens don't carry. Nothing here writes, and each
 * read is scoped to the signed-in athlete's own rows.
 */

import { FLAGS } from "@/config/feature-flags";
import type { ReactRoundOutcome } from "@/lib/arena/react-game";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { compareReactRounds, pickPreviousReactAttempt, type ReactComparison } from "@/lib/game-results/react-compare";

type Fail = { ok: false; reason: "unauthenticated" | "not_found" | "unsupported" };

async function signedIn() {
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return null;
  return { supabase, user };
}

/** The name a report may print: the athlete's chosen display name, else their account name. Never an email. */
export async function getAthleteReportNameAction(): Promise<{ ok: true; name: string } | Fail> {
  if (!FLAGS.v2MotionCapture) return { ok: false, reason: "unsupported" };
  const auth = await signedIn();
  if (!auth) return { ok: false, reason: "unauthenticated" };
  const { supabase, user } = auth;
  const [athleteProfile, profile] = await Promise.all([
    supabase.from("athlete_profiles").select("display_name").eq("id", user.id).maybeSingle(),
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
  ]);
  const pick = (v: unknown) => (typeof v === "string" && v.trim() && !v.includes("@") ? v.trim() : null);
  const name = pick(athleteProfile.data?.display_name) ?? pick(profile.data?.full_name) ?? "Athlete";
  return { ok: true, name };
}

export interface ArenaReportData {
  createdAt: string;
  scoringVersion: string | null;
  rulesVersion: string | null;
  /** React only: the adjudicated rounds saved with the attempt. */
  reactRounds: ReactRoundOutcome[] | null;
}

function isRound(v: unknown): v is ReactRoundOutcome {
  if (!v || typeof v !== "object") return false;
  const r = v as Record<string, unknown>;
  if (typeof r.delayMs !== "number" || !Number.isFinite(r.delayMs)) return false;
  if (r.status === "false_start") return true;
  return r.status === "valid" && typeof r.reactionMs === "number" && Number.isFinite(r.reactionMs);
}

/** Saved details of one of the athlete's own Arena attempts that the result view doesn't carry. */
export async function getArenaReportDataAction(attemptId: string): Promise<{ ok: true; data: ArenaReportData } | Fail> {
  if (!FLAGS.v2MotionCapture) return { ok: false, reason: "unsupported" };
  if (typeof attemptId !== "string" || !attemptId) return { ok: false, reason: "not_found" };
  const auth = await signedIn();
  if (!auth) return { ok: false, reason: "unauthenticated" };
  const { supabase, user } = auth;
  const { data: row } = await supabase
    .from("challenge_attempts")
    .select("id, athlete_id, created_at, raw_output")
    .eq("id", attemptId)
    .eq("athlete_id", user.id)
    .maybeSingle();
  if (!row || row.athlete_id !== user.id) return { ok: false, reason: "not_found" };
  const raw = row.raw_output && typeof row.raw_output === "object" && !Array.isArray(row.raw_output) ? (row.raw_output as Record<string, unknown>) : {};
  const arena = raw.arena && typeof raw.arena === "object" ? (raw.arena as Record<string, unknown>) : {};
  const react = arena.react && typeof arena.react === "object" ? (arena.react as Record<string, unknown>) : null;
  const rounds = react && Array.isArray(react.rounds) && react.rounds.every(isRound) ? (react.rounds as ReactRoundOutcome[]) : null;
  return {
    ok: true,
    data: {
      createdAt: row.created_at,
      scoringVersion: typeof arena.scoringVersion === "string" ? arena.scoringVersion : null,
      rulesVersion: typeof arena.rulesVersion === "string" ? arena.rulesVersion : null,
      reactRounds: rounds,
    },
  };
}

function roundsOf(raw: unknown): { comparableKey: string | null; rounds: ReactRoundOutcome[] | null } {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const arena = r.arena && typeof r.arena === "object" ? (r.arena as Record<string, unknown>) : {};
  const react = arena.react && typeof arena.react === "object" ? (arena.react as Record<string, unknown>) : null;
  const rounds = react && Array.isArray(react.rounds) && react.rounds.every(isRound) ? (react.rounds as ReactRoundOutcome[]) : null;
  return { comparableKey: typeof arena.comparableKey === "string" ? arena.comparableKey : null, rounds };
}

/** A React attempt's rounds beside the athlete's previous React attempt (read-only, own attempts only). */
export async function getReactRoundComparisonAction(attemptId: string): Promise<{ ok: true; comparison: ReactComparison } | Fail> {
  if (!FLAGS.v2MotionCapture) return { ok: false, reason: "unsupported" };
  if (typeof attemptId !== "string" || !attemptId) return { ok: false, reason: "not_found" };
  const auth = await signedIn();
  if (!auth) return { ok: false, reason: "unauthenticated" };
  const { supabase, user } = auth;
  const { data: row } = await supabase
    .from("challenge_attempts")
    .select("id, athlete_id, created_at, raw_output")
    .eq("id", attemptId)
    .eq("athlete_id", user.id)
    .maybeSingle();
  if (!row || row.athlete_id !== user.id) return { ok: false, reason: "not_found" };
  const cur = roundsOf(row.raw_output);
  if (!cur.rounds) return { ok: false, reason: "not_found" };
  const { data: peers } = await supabase
    .from("challenge_attempts")
    .select("id, athlete_id, created_at, raw_output")
    .eq("athlete_id", user.id)
    .lt("created_at", row.created_at)
    .order("created_at", { ascending: false })
    .limit(50);
  const prev = pickPreviousReactAttempt(
    (peers ?? [])
      .filter((p) => p.athlete_id === user.id)
      .map((p) => ({ id: p.id, createdAt: p.created_at, ...roundsOf(p.raw_output) })),
    { id: row.id, createdAt: row.created_at, comparableKey: cur.comparableKey }
  );
  return { ok: true, comparison: compareReactRounds(cur.rounds, prev?.rounds ? { rounds: prev.rounds, at: prev.createdAt } : null) };
}
