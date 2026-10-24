#!/usr/bin/env node
/**
 * Local-only Arena prize-integrity proof. Talks to 127.0.0.1 — never production.
 * Uses synthetic @vanta.local athletes. Every probe goes through the real
 * PostgREST + RLS path with the athlete's own JWT.
 */
import { createHash, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const LOCAL_URL = "http://127.0.0.1:54321";
const ANON =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";
const SERVICE =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU";
const PASSWORD = "PartyPhase4!2026#";
const SCORES = { rex: 718, alex: 640, jordan: 774, malik: 681 };
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

let passed = 0;
let failed = 0;

function hashCode(code) {
  return createHash("sha256").update(code.trim().toLowerCase(), "utf8").digest("hex");
}

function shortCode() {
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const bytes = randomBytes(8);
  let out = "";
  for (let i = 0; i < 8; i += 1) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

function fail(message) {
  failed += 1;
  console.error(`FAIL  ${message}`);
  process.exitCode = 1;
}

function pass(message, detail = "") {
  passed += 1;
  console.log(`PASS  ${message}${detail ? ` — ${detail}` : ""}`);
}

function check(condition, message, detail = "") {
  if (condition) pass(message, detail);
  else fail(`${message}${detail ? ` — ${detail}` : ""}`);
}

const reactRounds = Array.from({ length: 5 }, () => ({ status: "valid", delayMs: 2000, reactionMs: 260 }));

async function ensureAthlete(admin, email) {
  const existing = await admin.auth.admin.listUsers({ perPage: 500 });
  let user =
    existing.data?.users?.find((u) => (u.email ?? "").toLowerCase() === email.toLowerCase()) ?? null;
  if (user) {
    await admin.auth.admin.updateUserById(user.id, {
      password: PASSWORD,
      email_confirm: true,
      app_metadata: { ...(user.app_metadata ?? {}), role: "athlete" },
    });
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
      app_metadata: { role: "athlete" },
      user_metadata: { display_name: email.split("@")[0] },
    });
    if (error || !data?.user) throw error ?? new Error(`createUser ${email}`);
    user = data.user;
  }
  const label = email.split("@")[0].replace("party-", "");
  const profile = await admin.from("profiles").upsert({
    id: user.id,
    role: "athlete",
    email,
    full_name: label,
    onboarding_completed: true,
  });
  if (profile.error) throw profile.error;
  const athlete = await admin.from("athlete_profiles").upsert({ id: user.id, display_name: label });
  if (athlete.error) throw athlete.error;
  return user;
}

async function signIn(email) {
  const client = createClient(LOCAL_URL, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw error;
  return client;
}

const rules = {
  gameSlug: "react",
  path: "quick",
  optionId: "react-standard",
  exerciseType: "reaction",
  objective: "react",
  loadClass: "bodyweight",
  challengeId: null,
  targetBpm: null,
  comparableKey: "react|rounds:5",
};

async function createLiveRoom(host, joiners) {
  const code = shortCode();
  const created = await host.rpc("arena_create_room", {
    p_code_hash: hashCode(code),
    p_format: "score_attack",
    p_game_slug: "react",
    p_capacity: 12,
    p_rules_snapshot: rules,
  });
  if (created.error || typeof created.data !== "string") {
    throw new Error(`create room: ${created.error?.message ?? "no id"}`);
  }
  for (const client of joiners) {
    const joined = await client.rpc("arena_join_room", { p_code_hash: hashCode(code) });
    const row = Array.isArray(joined.data) ? joined.data[0] : joined.data;
    if (joined.error || (row?.result !== "ok" && row?.result !== "already_joined")) {
      throw new Error(`join: ${joined.error?.message ?? row?.result}`);
    }
  }
  const started = await host.rpc("arena_start_room", { p_room_id: created.data });
  if (started.error || typeof started.data !== "string") {
    throw new Error(`start: ${started.error?.message ?? "no match"}`);
  }
  return { roomId: created.data, matchId: started.data, code };
}

function serverReactAttempt(admin, athleteId, matchId, score, overrides = {}) {
  return admin
    .from("challenge_attempts")
    .insert({
      athlete_id: athleteId,
      challenge_slug: "react",
      challenge_name: "React",
      exercise_type: "reaction",
      target_bpm: 0,
      movement_score: score,
      source: "heuristic",
      confidence: 1,
      raw_output: {
        arena: {
          gameSlug: "react",
          rankingScore: score,
          scoringVersion: "arena-scoring-v1",
          react: { rounds: reactRounds },
        },
      },
      score_authority: "server_local_device",
      score_status: "finalized",
      arena_match_id: matchId,
      ...overrides,
    })
    .select("id")
    .single();
}

function blocked(result) {
  return Boolean(result.error) || (Array.isArray(result.data) && result.data.length === 0);
}

function rpcRow(result) {
  return Array.isArray(result.data) ? result.data[0] : result.data;
}

async function main() {
  const admin = createClient(LOCAL_URL, SERVICE, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const anon = createClient(LOCAL_URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });

  const rex = await ensureAthlete(admin, "party-rex@vanta.local");
  const alex = await ensureAthlete(admin, "party-alex@vanta.local");
  const jordan = await ensureAthlete(admin, "party-jordan@vanta.local");
  const malik = await ensureAthlete(admin, "party-malik@vanta.local");
  const outsider = await ensureAthlete(admin, "party-outsider@vanta.local");
  const limiterEmail = `party-limit-${Date.now()}@vanta.local`;
  await ensureAthlete(admin, limiterEmail);
  const allIds = [rex.id, alex.id, jordan.id, malik.id, outsider.id];

  const c = {
    rex: await signIn("party-rex@vanta.local"),
    alex: await signIn("party-alex@vanta.local"),
    jordan: await signIn("party-jordan@vanta.local"),
    malik: await signIn("party-malik@vanta.local"),
    outsider: await signIn("party-outsider@vanta.local"),
    limiter: await signIn(limiterEmail),
  };
  const ids = { rex: rex.id, alex: alex.id, jordan: jordan.id, malik: malik.id };
  const seasonId = await c.rex.rpc("arena_ensure_active_season");
  if (seasonId.error) throw new Error(`season: ${seasonId.error.message}`);

  console.log("\n— Score tampering (athlete JWT over PostgREST) —");

  const t1 = await c.rex
    .from("challenge_attempts")
    .insert({
      athlete_id: rex.id,
      challenge_slug: "react",
      challenge_name: "React",
      exercise_type: "reaction",
      target_bpm: 0,
      movement_score: 999,
      source: "heuristic",
      confidence: 1,
      score_authority: "server_local_device",
      score_status: "finalized",
    })
    .select("id");
  check(blocked(t1), "T1 athlete cannot insert a challenge attempt", t1.error?.message ?? "");

  const seed = await serverReactAttempt(admin, rex.id, null, 500, { score_status: "finalized" });
  if (seed.error) throw new Error(`seed attempt: ${seed.error.message}`);
  const t2 = await c.rex
    .from("challenge_attempts")
    .update({ movement_score: 999 })
    .eq("id", seed.data.id)
    .select("id");
  const t2check = await admin.from("challenge_attempts").select("movement_score").eq("id", seed.data.id).single();
  check(
    blocked(t2) && Number(t2check.data?.movement_score) === 500,
    "T2 athlete cannot update their own attempt score",
    t2.error?.message ?? "0 rows"
  );
  const t3 = await c.rex.from("challenge_attempts").delete().eq("id", seed.data.id).select("id");
  const t3check = await admin.from("challenge_attempts").select("id").eq("id", seed.data.id);
  check(blocked(t3) && (t3check.data?.length ?? 0) === 1, "T3 athlete cannot delete an attempt");

  const t4 = await admin
    .from("challenge_attempts")
    .update({ movement_score: 999 })
    .eq("id", seed.data.id)
    .select("id");
  check(Boolean(t4.error), "T4 even the server cannot rewrite a finalized attempt", t4.error?.message ?? "");

  const session = await admin
    .from("sessions")
    .insert({ athlete_id: rex.id, movement_id: "landing-mechanics" })
    .select("id")
    .single();
  if (session.error) throw new Error(`session: ${session.error.message}`);
  const capture = await admin
    .from("rep_captures")
    .insert({ session_id: session.data.id, athlete_id: rex.id, movement_id: "landing-mechanics" })
    .select("id")
    .single();
  if (capture.error) throw new Error(`capture: ${capture.error.message}`);
  const analysis = await admin
    .from("rep_analyses")
    .insert({
      rep_capture_id: capture.data.id,
      session_id: session.data.id,
      athlete_id: rex.id,
      movement_id: "landing-mechanics",
      status: "completed",
      primary_score: 50,
      score_provenance: "server_pose",
    })
    .select("id")
    .single();
  if (analysis.error) throw new Error(`analysis: ${analysis.error.message}`);

  const t5 = await c.rex
    .from("rep_analyses")
    .insert({
      rep_capture_id: capture.data.id,
      session_id: session.data.id,
      athlete_id: rex.id,
      movement_id: "landing-mechanics",
      primary_score: 99,
      score_provenance: "server_pose",
    })
    .select("id");
  check(blocked(t5), "T5 athlete cannot insert a rep analysis", t5.error?.message ?? "");

  const t6 = await c.rex
    .from("rep_analyses")
    .update({ primary_score: 99, score_provenance: "server_pose" })
    .eq("id", analysis.data.id)
    .select("id");
  const t6check = await admin.from("rep_analyses").select("primary_score").eq("id", analysis.data.id).single();
  check(
    blocked(t6) && Number(t6check.data?.primary_score) === 50,
    "T6 athlete cannot change their analysis score",
    t6.error?.message ?? "0 rows"
  );

  const t7 = await c.rex
    .from("metric_scores")
    .insert({
      rep_analysis_id: analysis.data.id,
      metric_key: "depth",
      metric_label: "Depth",
      score: 100,
      weight: 1,
      details: {},
    })
    .select("id");
  check(blocked(t7), "T7 athlete cannot insert metric scores", t7.error?.message ?? "");

  const t8 = await c.rex
    .from("rep_captures")
    .update({ primary_score: 99 })
    .eq("id", capture.data.id)
    .select("id");
  const t8check = await admin.from("rep_captures").select("primary_score").eq("id", capture.data.id).single();
  check(
    blocked(t8) && t8check.data?.primary_score == null,
    "T8 athlete cannot set the capture score mirror",
    t8.error?.message ?? "0 rows"
  );

  const noRounds = await serverReactAttempt(admin, rex.id, null, 500, {
    raw_output: { arena: { gameSlug: "react" } },
  });
  check(Boolean(noRounds.error), "T9a server cannot finalize React without recorded rounds", noRounds.error?.message ?? "");
  const noCapture = await admin
    .from("challenge_attempts")
    .insert({
      athlete_id: rex.id,
      challenge_slug: "just-lift",
      challenge_name: "Just Lift",
      exercise_type: "squat",
      target_bpm: 0,
      movement_score: 90,
      source: "pose",
      confidence: 1,
      score_authority: "server_analysis",
      score_status: "finalized",
    })
    .select("id");
  check(Boolean(noCapture.error), "T9b server analysis requires a bound, server-scored capture", noCapture.error?.message ?? "");
  const legacy = await serverReactAttempt(admin, rex.id, null, 500, {
    score_authority: "legacy",
    score_status: "legacy",
  });
  check(Boolean(legacy.error), "T9c legacy provenance cannot be newly assigned", legacy.error?.message ?? "");

  console.log("\n— Party room: four athletes, server-scored, turn-ordered —");

  const recovery = await createLiveRoom(c.rex, [c.alex, c.jordan]);
  pass("recovery room started", recovery.roomId);

  const party = await createLiveRoom(c.rex, [c.alex, c.jordan, c.malik]);
  pass("host created and started React Score Attack", party.matchId);

  const late = await c.outsider.rpc("arena_join_room", { p_code_hash: hashCode(party.code) });
  const lateRow = rpcRow(late);
  check(lateRow?.result === "started" || lateRow?.result === "closed", "late join blocked after start", lateRow?.result);

  const hidden = await c.outsider.from("arena_rooms").select("id").eq("id", party.roomId);
  check((hidden.data?.length ?? 0) === 0, "outsider cannot read the private room");

  const selfJoin = await c.outsider
    .from("arena_match_players")
    .insert({ match_id: party.matchId, athlete_id: outsider.id, join_status: "joined" })
    .select("id");
  check(blocked(selfJoin), "T10 outsider cannot self-join the group match", selfJoin.error?.message ?? "");

  const completeMatch = await c.rex
    .from("arena_matches")
    .update({ status: "complete" })
    .eq("id", party.matchId)
    .select("id");
  const matchState = await admin.from("arena_matches").select("status").eq("id", party.matchId).single();
  check(
    blocked(completeMatch) && matchState.data?.status !== "complete",
    "T11 host cannot complete a room match by direct write",
    completeMatch.error?.message ?? "0 rows"
  );

  const forgedMatch = await c.rex
    .from("arena_matches")
    .insert({
      created_by: rex.id,
      match_type: "group",
      game_slug: "react",
      status: "complete",
      room_id: party.roomId,
      rules_version: "x",
      scoring_version: "arena-scoring-v1",
    })
    .select("id");
  check(blocked(forgedMatch), "T12 athlete cannot insert a match tied to a room", forgedMatch.error?.message ?? "");

  const fakeScoreArg = await c.rex.rpc("arena_finalize_match_result", {
    p_match_id: party.matchId,
    p_challenge_attempt_id: null,
    p_score: 9999,
  });
  check(Boolean(fakeScoreArg.error), "client-claimed score argument rejected", fakeScoreArg.error?.message ?? "");

  const pending = await admin
    .from("challenge_attempts")
    .insert({
      athlete_id: rex.id,
      challenge_slug: "react",
      challenge_name: "React",
      exercise_type: "reaction",
      target_bpm: 0,
      movement_score: 999,
      source: "heuristic",
      confidence: 1,
      score_authority: "pending",
      score_status: "pending",
      arena_match_id: party.matchId,
    })
    .select("id")
    .single();
  const finPending = await c.rex.rpc("arena_finalize_match_result", {
    p_match_id: party.matchId,
    p_challenge_attempt_id: pending.data?.id,
  });
  check(
    /attempt_not_finalized/.test(finPending.error?.message ?? ""),
    "T13 a pending attempt cannot enter standings",
    finPending.error?.message ?? "accepted"
  );

  const practice = await serverReactAttempt(admin, rex.id, party.matchId, 999, { score_authority: "practice" });
  const finPractice = await c.rex.rpc("arena_finalize_match_result", {
    p_match_id: party.matchId,
    p_challenge_attempt_id: practice.data?.id,
  });
  check(
    /attempt_not_server_scored/.test(finPractice.error?.message ?? ""),
    "T14 a practice attempt cannot enter standings",
    finPractice.error?.message ?? "accepted"
  );

  const otherMatch = await serverReactAttempt(admin, rex.id, recovery.matchId, 999);
  const finOther = await c.rex.rpc("arena_finalize_match_result", {
    p_match_id: party.matchId,
    p_challenge_attempt_id: otherMatch.data?.id,
  });
  check(
    /attempt_not_for_match/.test(finOther.error?.message ?? ""),
    "T15 an attempt from another match is rejected",
    finOther.error?.message ?? "accepted"
  );

  const alexEarly = await serverReactAttempt(admin, alex.id, party.matchId, SCORES.alex);
  const outOfTurn = await c.alex.rpc("arena_finalize_match_result", {
    p_match_id: party.matchId,
    p_challenge_attempt_id: alexEarly.data?.id,
  });
  check(
    /not_your_turn/.test(outOfTurn.error?.message ?? ""),
    "T16 out-of-turn finalize rejected",
    outOfTurn.error?.message ?? "accepted"
  );

  const attemptIds = { alex: alexEarly.data?.id };
  for (const name of ["rex", "alex", "jordan", "malik"]) {
    if (!attemptIds[name]) {
      const created = await serverReactAttempt(admin, ids[name], party.matchId, SCORES[name]);
      if (created.error) {
        fail(`${name} server attempt: ${created.error.message}`);
        return;
      }
      attemptIds[name] = created.data.id;
    }
    const finalized = await c[name].rpc("arena_finalize_match_result", {
      p_match_id: party.matchId,
      p_challenge_attempt_id: attemptIds[name],
    });
    const row = rpcRow(finalized);
    if (finalized.error || Number(row?.score) !== SCORES[name]) {
      fail(`${name} finalize: ${finalized.error?.message ?? row?.score}`);
      return;
    }
    check(row?.score_authority === "server_local_device", `${name} trusted score persisted`, `${row.score} · ${row.score_authority}`);
  }

  const results = await c.rex.from("arena_match_results").select("score").eq("match_id", party.matchId);
  const top = [...(results.data ?? [])].sort((a, b) => Number(b.score) - Number(a.score))[0];
  check(Number(top?.score) === 774, "standings winner is Jordan at 774");

  const room = await c.rex.from("arena_rooms").select("status").eq("id", party.roomId).single();
  check(room.data?.status === "complete", "room completed");

  const mutate = await c.rex
    .from("arena_match_results")
    .update({ score: 1 })
    .eq("match_id", party.matchId)
    .eq("athlete_id", rex.id)
    .select("score");
  const kept = await admin
    .from("arena_match_results")
    .select("score")
    .eq("match_id", party.matchId)
    .eq("athlete_id", rex.id)
    .single();
  check(blocked(mutate) && Number(kept.data?.score) === 718, "host cannot overwrite accepted scores");

  const reuse = await c.rex.rpc("arena_finalize_match_result", {
    p_match_id: recovery.matchId,
    p_challenge_attempt_id: attemptIds.rex,
  });
  check(Boolean(reuse.error), "T17 a used attempt cannot be replayed into another match", reuse.error?.message ?? "");

  const again = await c.rex.rpc("arena_play_again", {
    p_room_id: party.roomId,
    p_code_hash: hashCode(shortCode()),
  });
  const original = await c.rex.from("arena_match_results").select("score").eq("match_id", party.matchId);
  check(
    !again.error && typeof again.data === "string" && (original.data ?? []).length === 4,
    "Play Again opens a new room; original results immutable",
    again.error?.message ?? ""
  );

  console.log("\n— Stalled room recovery —");

  const strangerResolve = await c.outsider.rpc("arena_room_resolve_turn", {
    p_room_id: recovery.roomId,
    p_reason: "turn_timeout",
  });
  check(strangerResolve.data === "forbidden", "outsider cannot close a turn", String(strangerResolve.data ?? strangerResolve.error?.message));

  const anonResolve = await anon.rpc("arena_room_resolve_turn", {
    p_room_id: recovery.roomId,
    p_reason: "turn_timeout",
  });
  check(Boolean(anonResolve.error) || anonResolve.data === "unauthenticated", "anon cannot close a turn");

  const notYours = await c.alex.rpc("arena_room_resolve_turn", {
    p_room_id: recovery.roomId,
    p_reason: "no_score_taken",
  });
  check(notYours.data === "forbidden", "only the athlete up can take No Score", String(notYours.data));

  const early = await c.alex.rpc("arena_room_resolve_turn", {
    p_room_id: recovery.roomId,
    p_reason: "turn_timeout",
  });
  check(early.data === "too_early", "timeout cannot fire before five minutes", String(early.data));

  const tookNoScore = await c.rex.rpc("arena_room_resolve_turn", {
    p_room_id: recovery.roomId,
    p_reason: "no_score_taken",
  });
  check(tookNoScore.data === "ok", "athlete up takes No Score", String(tookNoScore.data));

  const afterNoScore = await admin
    .from("arena_rooms")
    .select("current_turn_athlete_id, status")
    .eq("id", recovery.roomId)
    .single();
  check(afterNoScore.data?.current_turn_athlete_id === alex.id, "turn moves forward to the next athlete");

  const rexLate = await serverReactAttempt(admin, rex.id, recovery.matchId, 900);
  const closedFinalize = await c.rex.rpc("arena_finalize_match_result", {
    p_match_id: recovery.matchId,
    p_challenge_attempt_id: rexLate.data?.id,
  });
  check(/turn_closed/.test(closedFinalize.error?.message ?? ""), "a closed turn cannot be reopened with a score", closedFinalize.error?.message ?? "accepted");

  const alexScore = await serverReactAttempt(admin, alex.id, recovery.matchId, 610);
  const alexFin = await c.alex.rpc("arena_finalize_match_result", {
    p_match_id: recovery.matchId,
    p_challenge_attempt_id: alexScore.data?.id,
  });
  check(!alexFin.error, "next athlete still scores normally", alexFin.error?.message ?? "");

  await admin
    .from("arena_rooms")
    .update({ turn_started_at: new Date(Date.now() - 6 * 60_000).toISOString() })
    .eq("id", recovery.roomId);
  const timedOut = await c.alex.rpc("arena_room_resolve_turn", {
    p_room_id: recovery.roomId,
    p_reason: "turn_timeout",
  });
  check(timedOut.data === "ok", "a stalled turn times out to No Score", String(timedOut.data));

  const finalRoom = await admin.from("arena_rooms").select("status, current_turn_athlete_id").eq("id", recovery.roomId).single();
  check(finalRoom.data?.status === "complete" && finalRoom.data?.current_turn_athlete_id == null, "room finishes instead of freezing");

  const recResults = await admin.from("arena_match_results").select("athlete_id, score").eq("match_id", recovery.matchId);
  check(
    (recResults.data ?? []).length === 1 && recResults.data?.[0]?.athlete_id === alex.id,
    "no score was fabricated for No Score athletes",
    JSON.stringify((recResults.data ?? []).map((r) => r.score))
  );

  const reopen = await admin
    .from("arena_room_members")
    .update({ turn_outcome: null, turn_outcome_reason: null, turn_outcome_at: null })
    .eq("room_id", recovery.roomId)
    .eq("athlete_id", rex.id)
    .select("athlete_id");
  check(Boolean(reopen.error), "turns never move backwards", reopen.error?.message ?? "reopened");

  const skipFinished = await c.rex.rpc("arena_room_resolve_turn", {
    p_room_id: recovery.roomId,
    p_reason: "host_skipped",
  });
  check(skipFinished.data === "not_live", "no recovery actions on a finished room", String(skipFinished.data));

  console.log("\n— Public lookup hardening —");

  const anonPreview = await anon.rpc("arena_preview_room", { p_code_hash: hashCode(party.code) });
  check(Boolean(anonPreview.error), "anon cannot call the room preview RPC", anonPreview.error?.message ?? "");
  const authPreview = await c.outsider.rpc("arena_preview_room", { p_code_hash: hashCode(party.code) });
  check(Boolean(authPreview.error), "athletes cannot call the preview RPC directly", authPreview.error?.message ?? "");
  for (const fn of ["arena_preview_event", "arena_preview_crew", "arena_preview_invite"]) {
    const res = await anon.rpc(fn, { p_code_hash: hashCode("NOPE1234") });
    check(Boolean(res.error), `anon cannot call ${fn}`);
  }
  const serverPreview = await admin.rpc("arena_preview_room", { p_code_hash: hashCode(party.code) });
  const previewText = JSON.stringify(serverPreview.data ?? []);
  check(
    !serverPreview.error && !allIds.some((id) => previewText.includes(id)),
    "server-side preview returns labels, never athlete ids"
  );

  let lastResult = null;
  for (let i = 0; i < 21; i += 1) {
    const res = await c.limiter.rpc("arena_join_room", { p_code_hash: hashCode(`BAD${i}XYZ`) });
    lastResult = rpcRow(res)?.result ?? res.error?.message;
    if (i === 19) check(lastResult === "invalid", "join attempts under the limit get a generic error", lastResult);
  }
  check(lastResult === "rate_limited", "join attempts over the limit are rate limited", lastResult);
  const otherBucket = await c.limiter.rpc("arena_join_crew", { p_code_hash: hashCode("BADCREW1") });
  check(rpcRow(otherBucket)?.result === "invalid", "rate limits are keyed per code type", rpcRow(otherBucket)?.result);
  const otherUser = await c.outsider.rpc("arena_join_event", { p_code_hash: hashCode("BADEVNT1") });
  check(rpcRow(otherUser)?.result !== "rate_limited", "rate limits are keyed per athlete");

  console.log("\n— Identity masking —");

  const seasonRows = await c.rex.rpc("arena_season_competition_rows", { p_season_id: seasonId.data });
  const seasonText = JSON.stringify(seasonRows.data ?? []);
  check(
    !seasonRows.error && (seasonRows.data ?? []).length > 0,
    "season rows load with this run's results",
    seasonRows.error?.message ?? `${(seasonRows.data ?? []).length} rows`
  );
  check(!allIds.some((id) => seasonText.includes(id)), "season rows contain no athlete ids");
  const stray = (seasonText.match(UUID_RE) ?? []).filter(
    (value) => !(seasonRows.data ?? []).some((row) => row.crew_id === value)
  );
  check(stray.length === 0, "season rows carry no ids beyond crew routing", stray.slice(0, 2).join(","));
  const mine = (seasonRows.data ?? []).filter((row) => row.is_you);
  const expectedKey = createHash("sha256")
    .update(`athlete:${seasonId.data}:${rex.id}`, "utf8")
    .digest("hex")
    .slice(0, 24);
  check(
    mine.length > 0 && mine.every((row) => row.competitor_key === expectedKey),
    "viewer's rows are flagged is_you with the app-derived key"
  );
  check(
    (seasonRows.data ?? []).every((row) => row.label === "Athlete" || typeof row.label === "string"),
    "labels are display labels only"
  );

  console.log(`\n${passed} passed, ${failed} failed.`);
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
  console.log(`\n${passed} passed, ${failed} failed.`);
});
