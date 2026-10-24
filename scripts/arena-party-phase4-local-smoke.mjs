#!/usr/bin/env node
/**
 * Local-only Phase 4 Party proof. Talks to 127.0.0.1 — never production.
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
  console.error(`FAIL  ${message}`);
  process.exitCode = 1;
}

function pass(message, detail = "") {
  console.log(`PASS  ${message}${detail ? ` — ${detail}` : ""}`);
}

async function ensureAthlete(admin, email) {
  const existing = await admin.auth.admin.listUsers({ perPage: 200 });
  const found = existing.data?.users?.find(
    (u) => (u.email ?? "").toLowerCase() === email.toLowerCase()
  );
  let user = found ?? null;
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
  const athlete = await admin.from("athlete_profiles").upsert({
    id: user.id,
    display_name: label,
  });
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

async function main() {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && !process.env.NEXT_PUBLIC_SUPABASE_URL.includes("127.0.0.1")) {
    console.log("Forcing local 127.0.0.1 — production untouched.");
  }
  const admin = createClient(LOCAL_URL, SERVICE, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const rex = await ensureAthlete(admin, "party-rex@vanta.local");
  const alex = await ensureAthlete(admin, "party-alex@vanta.local");
  const jordan = await ensureAthlete(admin, "party-jordan@vanta.local");
  const malik = await ensureAthlete(admin, "party-malik@vanta.local");
  const outsider = await ensureAthlete(admin, "party-outsider@vanta.local");

  const host = await signIn("party-rex@vanta.local");
  const players = {
    rex: host,
    alex: await signIn("party-alex@vanta.local"),
    jordan: await signIn("party-jordan@vanta.local"),
    malik: await signIn("party-malik@vanta.local"),
  };
  const stranger = await signIn("party-outsider@vanta.local");

  const code = shortCode();
  const created = await host.rpc("arena_create_room", {
    p_code_hash: hashCode(code),
    p_format: "score_attack",
    p_game_slug: "react",
    p_capacity: 12,
    p_rules_snapshot: rules,
  });
  if (created.error || typeof created.data !== "string") {
    fail(`create room: ${created.error?.message ?? "no id"}`);
    return;
  }
  const roomId = created.data;
  pass("host created React Score Attack room", roomId);

  for (const [name, client] of Object.entries(players)) {
    if (name === "rex") continue;
    const joined = await client.rpc("arena_join_room", { p_code_hash: hashCode(code) });
    const row = Array.isArray(joined.data) ? joined.data[0] : joined.data;
    if (joined.error || (row?.result !== "ok" && row?.result !== "already_joined")) {
      fail(`${name} join: ${joined.error?.message ?? row?.result}`);
      return;
    }
    pass(`${name} joined`, row.result);
  }

  const started = await host.rpc("arena_start_room", { p_room_id: roomId });
  if (started.error || typeof started.data !== "string") {
    fail(`start: ${started.error?.message ?? "no match"}`);
    return;
  }
  const matchId = started.data;
  pass("host started room; rules locked", matchId);

  const late = await stranger.rpc("arena_join_room", { p_code_hash: hashCode(code) });
  const lateRow = Array.isArray(late.data) ? late.data[0] : late.data;
  if (lateRow?.result === "started" || lateRow?.result === "closed") {
    pass("late join blocked after start", lateRow.result);
  } else {
    fail(`late join expected started, got ${lateRow?.result ?? late.error?.message}`);
  }

  const hidden = await stranger.from("arena_rooms").select("id, rules_snapshot").eq("id", roomId);
  if ((hidden.data?.length ?? 0) === 0) {
    pass("unrelated athlete cannot read private room rows");
  } else {
    fail(`cross-room read leaked: ${JSON.stringify(hidden.data)}`);
  }

  const fakeFinalize = await host.rpc("arena_finalize_match_result", {
    p_match_id: matchId,
    p_challenge_attempt_id: null,
    p_score: 9999,
  });
  if (fakeFinalize.error) {
    pass("client-claimed score argument rejected", fakeFinalize.error.message);
  } else {
    fail("fake score RPC unexpectedly succeeded");
  }

  const ids = { rex: rex.id, alex: alex.id, jordan: jordan.id, malik: malik.id };
  for (const [name, client] of Object.entries(players)) {
    // Attempts are written by the server after it adjudicates the phone's rounds.
    const inserted = await admin
      .from("challenge_attempts")
      .insert({
        athlete_id: ids[name],
        challenge_slug: "react",
        challenge_name: "React",
        exercise_type: "reaction",
        target_bpm: 0,
        movement_score: SCORES[name],
        source: "heuristic",
        confidence: 1,
        raw_output: {
          arena: {
            gameSlug: "react",
            rankingScore: SCORES[name],
            scoringVersion: "arena-scoring-v1",
            react: {
              rounds: Array.from({ length: 5 }, () => ({ status: "valid", delayMs: 2000, reactionMs: 260 })),
            },
          },
        },
        score_authority: "server_local_device",
        score_status: "finalized",
        arena_match_id: matchId,
      })
      .select("id")
      .single();
    if (inserted.error || !inserted.data?.id) {
      fail(`${name} canonical attempt: ${inserted.error?.message}`);
      return;
    }
    const finalized = await client.rpc("arena_finalize_match_result", {
      p_match_id: matchId,
      p_challenge_attempt_id: inserted.data.id,
    });
    if (finalized.error) {
      fail(`${name} finalize: ${finalized.error.message}`);
      return;
    }
    const row = Array.isArray(finalized.data) ? finalized.data[0] : finalized.data;
    if (Number(row?.score) !== SCORES[name]) {
      fail(`${name} trusted score ${row?.score} != ${SCORES[name]}`);
      return;
    }
    pass(`${name} trusted score persisted`, String(row.score));
  }

  const results = await host
    .from("arena_match_results")
    .select("athlete_id, score")
    .eq("match_id", matchId);
  const byScore = [...(results.data ?? [])].sort((a, b) => Number(b.score) - Number(a.score));
  if (byScore[0]?.score != 774) {
    fail(`winner score ${byScore[0]?.score}`);
    return;
  }
  pass("standings winner is Jordan at 774");

  const room = await host.from("arena_rooms").select("status, match_id").eq("id", roomId).single();
  if (room.data?.status !== "complete") {
    fail(`room status ${room.data?.status}`);
    return;
  }
  pass("room completed");

  const replayCode = shortCode();
  const again = await host.rpc("arena_play_again", {
    p_room_id: roomId,
    p_code_hash: hashCode(replayCode),
  });
  if (again.error || typeof again.data !== "string" || again.data === roomId) {
    fail(`play again: ${again.error?.message ?? again.data}`);
    return;
  }
  const originalStill = await host
    .from("arena_match_results")
    .select("score")
    .eq("match_id", matchId);
  if ((originalStill.data ?? []).length !== 4) {
    fail("original results mutated");
    return;
  }
  pass("Play Again created a new room; original scores immutable", again.data);

  const mutate = await host
    .from("arena_match_results")
    .update({ score: 1 })
    .eq("match_id", matchId)
    .eq("athlete_id", rex.id);
  if (mutate.error || (mutate.data && mutate.data.length)) {
    pass("host cannot overwrite accepted scores", mutate.error?.message ?? "blocked");
  } else {
    const check = await host
      .from("arena_match_results")
      .select("score")
      .eq("match_id", matchId)
      .eq("athlete_id", rex.id)
      .single();
    if (Number(check.data?.score) === 718) {
      pass("accepted scores remain 718 after host update attempt");
    } else {
      fail(`score mutated to ${check.data?.score}`);
    }
  }

  console.log("\nLocal four-athlete Party proof complete.");
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
