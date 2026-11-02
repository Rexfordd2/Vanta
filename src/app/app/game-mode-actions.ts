"use server";

import { readSupabaseUser } from "@/lib/auth/request-user";

import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getTrainingGameScoreForAthleteAction } from "@/app/app/actions";
import {
  buildPersistedChallengeSlug,
  getTrainingGameChallenge,
  getTrainingGameMode,
} from "@/lib/game/training-game-config";
import { mapTrainingGameScoreToResultViewModel } from "@/lib/scoring/training-game-result-mapper";
import type {
  TrainingGameAttempt,
  TrainingGameAttemptStatus,
  TrainingGameHistoryEntry,
  TrainingGameModeId,
  TrainingGameResultViewModel,
} from "@/types/training-games";
import type { ChallengeAttemptScoreStatus, Json } from "@/lib/supabase/database.types";
import { getServerScoreWriter } from "@/lib/supabase/server-writer";
import { resolveCaptureBindingAuthority } from "@/lib/game/attempt-provenance";

type ChallengeAttemptRow = {
  id: string;
  athlete_id: string;
  rep_analysis_id: string | null;
  challenge_slug: string;
  challenge_name: string;
  exercise_type: string;
  target_bpm: number;
  rhythm_score: number | null;
  tempo_accuracy: number | null;
  movement_score: number | null;
  velocity_avg_mps: number | null;
  source: "pose" | "velocity" | "heuristic" | "demo" | "unavailable";
  confidence: number;
  raw_output: Json;
  created_at: string;
  updated_at: string;
  rep_capture_id?: string | null;
  score_status?: ChallengeAttemptScoreStatus;
};

type PersistedTrainingGameRaw = {
  schema?: "training_game_attempt_v1";
  modeId?: TrainingGameModeId;
  challengeId?: string;
  challengeSlug?: string;
  movementId?: string;
  repCaptureId?: string;
  repAnalysisId?: string;
  status?: TrainingGameAttemptStatus;
  startedAt?: string;
  completedAt?: string;
  totalScore?: number;
  categoryScores?: Record<string, number>;
};

function parseRaw(raw: Json): PersistedTrainingGameRaw {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as PersistedTrainingGameRaw;
}

async function getAuthenticatedUser() {
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
    error,
  } = await readSupabaseUser(supabase);
  if (error || !user) {
    throw new Error("Not authenticated");
  }
  return { supabase, user };
}

function fromRowToAttempt(row: ChallengeAttemptRow): TrainingGameAttempt | null {
  const raw = parseRaw(row.raw_output);
  if (!raw.modeId || !raw.challengeId) return null;
  return {
    attemptId: row.id,
    userId: row.athlete_id,
    gameModeId: raw.modeId,
    challengeId: raw.challengeId,
    challengeSlug: raw.challengeSlug ?? row.challenge_slug,
    repCaptureId: raw.repCaptureId,
    repAnalysisId: raw.repAnalysisId ?? row.rep_analysis_id ?? undefined,
    totalScore: raw.totalScore ?? row.movement_score ?? undefined,
    categoryScores: raw.categoryScores as TrainingGameAttempt["categoryScores"],
    status: raw.status ?? "capturing",
    startedAt: raw.startedAt ?? row.created_at,
    completedAt: raw.completedAt,
    updatedAt: row.updated_at,
  };
}

export async function createTrainingGameAttemptAction(input: {
  modeId: string;
  challengeId: string;
}): Promise<
  | { ok: true; attemptId: string; captureHref: string }
  | { ok: false; error: string }
> {
  const mode = getTrainingGameMode(input.modeId);
  if (!mode) return { ok: false, error: "Unknown game mode." };
  const challenge = getTrainingGameChallenge(input.modeId, input.challengeId);
  if (!challenge) return { ok: false, error: "Unknown challenge." };

  const { supabase, user } = await getAuthenticatedUser();
  const startedAt = new Date().toISOString();
  const persistedSlug = buildPersistedChallengeSlug(mode.id, challenge.id);

  const { data, error } = await getServerScoreWriter(supabase)
    .from("challenge_attempts")
    .insert({
      athlete_id: user.id,
      rep_analysis_id: null,
      challenge_slug: persistedSlug,
      challenge_name: challenge.name,
      exercise_type: challenge.exerciseType,
      target_bpm: challenge.targetBpm ?? 60,
      source: "heuristic",
      confidence: 0,
      raw_output: {
        schema: "training_game_attempt_v1",
        modeId: mode.id,
        challengeId: challenge.id,
        challengeSlug: challenge.slug,
        movementId: challenge.movementId,
        status: "capturing",
        startedAt,
      },
    })
    .select("*")
    .single<ChallengeAttemptRow>();

  if (error || !data) {
    return { ok: false, error: "Could not start attempt." };
  }

  const captureHref =
    `/app/grade?movement=${encodeURIComponent(challenge.movementId)}&gameModeId=${encodeURIComponent(mode.id)}&challengeId=${encodeURIComponent(challenge.id)}&attemptId=${encodeURIComponent(data.id)}`;

  return { ok: true, attemptId: data.id, captureHref };
}

export async function attachTrainingGameAttemptToRepAction(input: {
  attemptId: string;
  repCaptureId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { supabase, user } = await getAuthenticatedUser();
  const { data: attempt } = await supabase
    .from("challenge_attempts")
    .select("*")
    .eq("id", input.attemptId)
    .eq("athlete_id", user.id)
    .maybeSingle<ChallengeAttemptRow>();
  if (!attempt) return { ok: false, error: "Attempt not found." };
  if (attempt.score_status === "finalized" || attempt.score_status === "failed") {
    return { ok: false, error: "This attempt is already scored. Start a new attempt." };
  }

  const { data: rep } = await supabase
    .from("rep_captures")
    .select("id, athlete_id")
    .eq("id", input.repCaptureId)
    .eq("athlete_id", user.id)
    .maybeSingle();
  if (!rep) return { ok: false, error: "Rep does not belong to this athlete." };

  const raw = parseRaw(attempt.raw_output);
  const next: PersistedTrainingGameRaw = {
    ...raw,
    schema: "training_game_attempt_v1",
    repCaptureId: input.repCaptureId,
    status: "processing",
  };

  const { error } = await getServerScoreWriter(supabase)
    .from("challenge_attempts")
    .update({
      raw_output: next as Json,
      rep_capture_id: input.repCaptureId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.attemptId)
    .eq("athlete_id", user.id);
  if (error) return { ok: false, error: "Could not attach rep to attempt." };

  await supabase
    .from("rep_captures")
    .update({ challenge_attempt_id: input.attemptId })
    .eq("id", input.repCaptureId)
    .eq("athlete_id", user.id);

  return { ok: true };
}

export async function getTrainingGameAttemptAction(
  attemptId: string
): Promise<TrainingGameAttempt | null> {
  const { supabase, user } = await getAuthenticatedUser();
  const { data: attempt } = await supabase
    .from("challenge_attempts")
    .select("*")
    .eq("id", attemptId)
    .eq("athlete_id", user.id)
    .maybeSingle<ChallengeAttemptRow>();
  if (!attempt) return null;
  return fromRowToAttempt(attempt);
}

function extractAttemptScore(row: ChallengeAttemptRow): number | null {
  const raw = parseRaw(row.raw_output);
  if (typeof raw.totalScore === "number") return raw.totalScore;
  if (typeof row.movement_score === "number") return row.movement_score;
  return null;
}

function toHistoryRows(
  athleteId: string,
  rows: ChallengeAttemptRow[]
): TrainingGameHistoryEntry[] {
  const scoredRows: Array<TrainingGameHistoryEntry & { _createdAt: string }> = [];
  for (const row of rows) {
    const raw = parseRaw(row.raw_output);
    if (raw.status === "failed") continue;
    if (row.confidence === 0) continue;
    const score = extractAttemptScore(row);
    if (!raw.modeId || !raw.challengeId || score == null) continue;
    scoredRows.push({
      userId: athleteId,
      attemptId: row.id,
      totalScore: score,
      challengeId: raw.challengeId,
      gameModeId: raw.modeId,
      completedAt: raw.completedAt ?? row.updated_at,
      isPersonalBest: false,
      _createdAt: row.created_at,
    });
  }
  scoredRows.sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (b.completedAt !== a.completedAt) return b.completedAt.localeCompare(a.completedAt);
    if (b._createdAt !== a._createdAt) return b._createdAt.localeCompare(a._createdAt);
    return a.attemptId.localeCompare(b.attemptId);
  });
  return scoredRows.map((row, idx) => ({
    userId: row.userId,
    attemptId: row.attemptId,
    totalScore: row.totalScore,
    challengeId: row.challengeId,
    gameModeId: row.gameModeId,
    completedAt: row.completedAt,
    isPersonalBest: idx === 0,
  }));
}

function deriveChallengeCategoryScores(
  result: TrainingGameResultViewModel
): Record<string, number> {
  return result.categoryBreakdown.reduce<Record<string, number>>((acc, row) => {
    if (typeof row.value === "number") {
      acc[row.id] = row.value;
    }
    return acc;
  }, {});
}

export async function listTrainingGameHistoryAction(input: {
  modeId: string;
  challengeId: string;
  limit?: number;
}): Promise<TrainingGameHistoryEntry[]> {
  const { supabase, user } = await getAuthenticatedUser();
  const persistedSlug = buildPersistedChallengeSlug(input.modeId, input.challengeId);
  const limit = Math.min(Math.max(input.limit ?? 10, 1), 50);
  const { data } = await supabase
    .from("challenge_attempts")
    .select("*")
    .eq("athlete_id", user.id)
    .eq("challenge_slug", persistedSlug)
    .order("created_at", { ascending: false })
    .limit(200);
  return toHistoryRows(user.id, (data ?? []) as ChallengeAttemptRow[]).slice(0, limit);
}

export async function finalizeTrainingGameAttemptAction(
  attemptId: string
): Promise<
  | { ok: true; status: "pending"; attempt: TrainingGameAttempt }
  | { ok: true; status: "complete"; result: TrainingGameResultViewModel }
  | { ok: true; status: "failed"; attempt: TrainingGameAttempt; message: string }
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

  const attempt = fromRowToAttempt(row);
  if (!attempt) return { ok: false, error: "Attempt payload is invalid." };
  const mode = getTrainingGameMode(attempt.gameModeId);
  const challenge = getTrainingGameChallenge(attempt.gameModeId, attempt.challengeId);
  if (!mode || !challenge) return { ok: false, error: "Attempt references unknown challenge." };

  if (!attempt.repCaptureId) {
    return { ok: true, status: "pending", attempt };
  }

  const score = await getTrainingGameScoreForAthleteAction(attempt.repCaptureId);
  if (!score) {
    return { ok: true, status: "pending", attempt };
  }

  if (score.status !== "complete" && score.status !== "failed") {
    return { ok: true, status: "pending", attempt: { ...attempt, status: "processing" } };
  }

  const closed = row.score_status === "finalized" || row.score_status === "failed";
  const raw = parseRaw(row.raw_output);
  const nowIso = closed ? raw.completedAt ?? row.updated_at : new Date().toISOString();
  const scoreStatus: TrainingGameAttemptStatus =
    score.status === "failed" ? "failed" : "complete";
  const mergedRaw: PersistedTrainingGameRaw = {
    ...raw,
    schema: "training_game_attempt_v1",
    status: scoreStatus,
    completedAt: nowIso,
    totalScore: score.metrics.totalScore,
  };

  const refreshedAttempt: TrainingGameAttempt = {
    ...attempt,
    score,
    status: scoreStatus,
    totalScore: score.metrics.totalScore,
    completedAt: nowIso,
    updatedAt: nowIso,
  };

  const writer = getServerScoreWriter(supabase);
  if (scoreStatus === "failed") {
    if (!closed) {
      const { error: failError } = await writer
        .from("challenge_attempts")
        .update({
          confidence: 0,
          raw_output: mergedRaw as Json,
          score_authority: "server_analysis",
          score_status: "failed",
          updated_at: nowIso,
        })
        .eq("id", attemptId)
        .eq("athlete_id", user.id);
      if (failError) return { ok: false, error: "Failed to finalize attempt." };
    }
    return {
      ok: true,
      status: "failed",
      attempt: refreshedAttempt,
      message: score.feedback.summary,
    };
  }

  const attemptHistory = await listTrainingGameHistoryAction({
    modeId: attempt.gameModeId,
    challengeId: attempt.challengeId,
    limit: 50,
  });
  const personalBest =
    attemptHistory.find((entry) => entry.attemptId !== attemptId)?.totalScore ?? null;
  const result = mapTrainingGameScoreToResultViewModel({
    mode,
    challenge,
    attempt: refreshedAttempt,
    score,
    personalBest,
  });
  if (closed) return { ok: true, status: "complete", result };

  const categoryScores = deriveChallengeCategoryScores(result);
  const authority = row.rep_capture_id
    ? await resolveCaptureBindingAuthority(supabase, {
        attemptId,
        athleteId: user.id,
        attemptCreatedAt: row.created_at,
        repCaptureId: row.rep_capture_id,
      })
    : "practice";
  const { error: updateError } = await writer
    .from("challenge_attempts")
    .update({
      movement_score: score.metrics.totalScore,
      rhythm_score: score.metrics.rhythmScore ?? null,
      tempo_accuracy: score.metrics.tempoScore ?? null,
      velocity_avg_mps: score.metrics.averageVelocity ?? null,
      confidence: 1,
      raw_output: { ...mergedRaw, categoryScores } as Json,
      score_authority: authority,
      score_status: "finalized",
      updated_at: nowIso,
    })
    .eq("id", attemptId)
    .eq("athlete_id", user.id);
  if (updateError) return { ok: false, error: "Failed to finalize attempt." };
  return { ok: true, status: "complete", result };
}
