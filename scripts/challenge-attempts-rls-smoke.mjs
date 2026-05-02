#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const ROOT = process.cwd();
const ENV_FILES = [".env.preview.secure", ".env.production.secure", ".env.local", ".env"];
const PASSWORD = "Smoke!Lift2026#";

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const raw = fs.readFileSync(filePath, "utf8");
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function getEnv(mergedEnv, key) {
  const runtime = process.env[key]?.trim();
  if (runtime) return runtime;
  const fromFile = mergedEnv[key]?.trim();
  return fromFile || "";
}

function makeAttemptPayload(athleteId, tag) {
  return {
    athlete_id: athleteId,
    challenge_slug: "tempo-squat",
    challenge_name: "Tempo Squat",
    exercise_type: "squat",
    target_bpm: 92,
    rhythm_score: 80,
    tempo_accuracy: 79,
    movement_score: 81,
    velocity_avg_mps: 1.42,
    fatigue_drop_percent: 3.25,
    source: "heuristic",
    confidence: 0.84,
    raw_output: { smoke: true, tag, at: new Date().toISOString() },
  };
}

function printResult(ok, msg, detail = "") {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${msg}${detail ? ` — ${detail}` : ""}`);
}

async function main() {
  const loadedEnv = {};
  for (const rel of ENV_FILES) {
    Object.assign(loadedEnv, parseEnvFile(path.join(ROOT, rel)));
  }

  const supabaseUrl = getEnv(loadedEnv, "NEXT_PUBLIC_SUPABASE_URL");
  const anonKey = getEnv(loadedEnv, "NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const serviceRole = getEnv(loadedEnv, "SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRole) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY.");
  }

  const admin = createClient(supabaseUrl, serviceRole, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const users = [];
  let page = 1;
  while (true) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    users.push(...(data?.users ?? []));
    if ((data?.users?.length ?? 0) < 200) break;
    page += 1;
  }

  const userByEmail = (email) =>
    users.find((u) => (u.email ?? "").toLowerCase() === email.toLowerCase());

  const athleteA = userByEmail("athlete-smoke@vanta.test");
  const athleteB = userByEmail("athlete-unrelated-smoke@vanta.test");
  const coachA = userByEmail("coach-smoke@vanta.test");
  const coachB = userByEmail("coach-unrelated-smoke@vanta.test");

  if (!athleteA || !athleteB || !coachA || !coachB) {
    throw new Error("Smoke users not found. Run scripts/staging-auth-rls-smoke.mjs first.");
  }

  const signIn = async (email) => {
    const client = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
    if (error) throw error;
    return client;
  };

  const athleteClient = await signIn("athlete-smoke@vanta.test");
  const athleteUnrelatedClient = await signIn("athlete-unrelated-smoke@vanta.test");
  const coachClient = await signIn("coach-smoke@vanta.test");
  const coachUnrelatedClient = await signIn("coach-unrelated-smoke@vanta.test");

  console.log("\nChallenge attempts RLS smoke");

  // Seed one own-row and one other-row so read checks are deterministic.
  const ownInsert = await athleteClient
    .from("challenge_attempts")
    .insert(makeAttemptPayload(athleteA.id, "athlete-own-seed"))
    .select("id")
    .single();
  printResult(
    !ownInsert.error && Boolean(ownInsert.data?.id),
    "athlete can insert own challenge attempts",
    ownInsert.error?.message ?? ownInsert.data?.id ?? ""
  );

  const otherInsert = await athleteUnrelatedClient
    .from("challenge_attempts")
    .insert(makeAttemptPayload(athleteB.id, "athlete-other-seed"))
    .select("id")
    .single();
  if (otherInsert.error) {
    throw new Error(`Unable to seed unrelated athlete row: ${otherInsert.error.message}`);
  }

  const ownRead = await athleteClient
    .from("challenge_attempts")
    .select("id")
    .eq("athlete_id", athleteA.id)
    .limit(5);
  printResult(
    !ownRead.error && (ownRead.data?.length ?? 0) > 0,
    "athlete can read own challenge attempts",
    ownRead.error?.message ?? `${ownRead.data?.length ?? 0} row(s)`
  );

  const readOther = await athleteClient
    .from("challenge_attempts")
    .select("id")
    .eq("athlete_id", athleteB.id)
    .limit(5);
  printResult(
    !readOther.error && (readOther.data?.length ?? 0) === 0,
    "athlete cannot read another athlete attempts",
    readOther.error?.message ?? `${readOther.data?.length ?? 0} row(s)`
  );

  const insertOther = await athleteClient
    .from("challenge_attempts")
    .insert(makeAttemptPayload(athleteB.id, "athlete-forbidden-insert"));
  printResult(
    Boolean(insertOther.error),
    "athlete cannot insert attempts for another athlete",
    insertOther.error?.message ?? "unexpected insert success"
  );

  const assignedCoachRead = await coachClient
    .from("challenge_attempts")
    .select("id")
    .eq("athlete_id", athleteA.id)
    .limit(5);
  printResult(
    !assignedCoachRead.error && (assignedCoachRead.data?.length ?? 0) > 0,
    "assigned coach can read assigned athlete attempts",
    assignedCoachRead.error?.message ?? `${assignedCoachRead.data?.length ?? 0} row(s)`
  );

  const unrelatedCoachRead = await coachUnrelatedClient
    .from("challenge_attempts")
    .select("id")
    .eq("athlete_id", athleteA.id)
    .limit(5);
  printResult(
    !unrelatedCoachRead.error && (unrelatedCoachRead.data?.length ?? 0) === 0,
    "unrelated coach cannot read attempts",
    unrelatedCoachRead.error?.message ?? `${unrelatedCoachRead.data?.length ?? 0} row(s)`
  );
}

main().catch((error) => {
  console.error("\nFatal error:", error.message);
  process.exit(1);
});
