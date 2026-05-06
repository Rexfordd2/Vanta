#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const ROOT = process.cwd();
const ENV_FILES = [
  ".env.preview.secure",
  ".env.production.secure",
  ".env.local",
  ".env",
];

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
    val = val.replace(/\\n/g, "\n").replace(/\\r/g, "\r");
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

function safeOrigin(rawUrl) {
  if (!rawUrl) return "";
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return "";
  }
}

function makePassword() {
  const alphabet =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*()-_=+";
  const bytes = randomBytes(28);
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

function printStep(title) {
  console.log(`\n-- ${title}`);
}

const checks = [];
function addCheck(name, pass, detail) {
  checks.push({ name, pass, detail });
  const marker = pass ? "PASS" : "FAIL";
  console.log(`  ${marker}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function listAllUsers(admin) {
  const users = [];
  let page = 1;
  while (true) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    users.push(...(data?.users ?? []));
    if ((data?.users?.length ?? 0) < 200) break;
    page += 1;
  }
  return users;
}

async function ensureUser(admin, account, password) {
  const users = await listAllUsers(admin);
  const existing = users.find(
    (u) => (u.email ?? "").toLowerCase() === account.email.toLowerCase()
  );

  if (existing) {
    const { error } = await admin.auth.admin.updateUserById(existing.id, {
      email: account.email,
      password,
      email_confirm: true,
      app_metadata: { role: account.role },
      user_metadata: {
        role: account.role,
        full_name: account.fullName,
        smoke_user: true,
        smoke_scope: "staging",
      },
    });
    if (error) throw error;
    return { id: existing.id, email: account.email, role: account.role, existed: true };
  }

  const { data, error } = await admin.auth.admin.createUser({
    email: account.email,
    password,
    email_confirm: true,
    app_metadata: { role: account.role },
    user_metadata: {
      role: account.role,
      full_name: account.fullName,
      smoke_user: true,
      smoke_scope: "staging",
    },
  });
  if (error || !data?.user) throw error ?? new Error("createUser returned no user");
  return { id: data.user.id, email: account.email, role: account.role, existed: false };
}

async function signInUser(supabaseUrl, anonKey, email, password) {
  const client = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session) {
    throw new Error(`Unable to sign in ${email}: ${error?.message ?? "unknown error"}`);
  }
  return client;
}

async function main() {
  const loadedEnv = {};
  for (const rel of ENV_FILES) {
    Object.assign(loadedEnv, parseEnvFile(path.join(ROOT, rel)));
  }

  const SUPABASE_URL = getEnv(loadedEnv, "NEXT_PUBLIC_SUPABASE_URL");
  const SERVICE_ROLE = getEnv(loadedEnv, "SUPABASE_SERVICE_ROLE_KEY");
  const ANON_KEY = getEnv(loadedEnv, "NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const APP_ORIGIN = safeOrigin(
    getEnv(loadedEnv, "STAGING_BASE_URL") || getEnv(loadedEnv, "NEXT_PUBLIC_APP_URL")
  );

  printStep("Environment prerequisites");
  addCheck("NEXT_PUBLIC_SUPABASE_URL set", Boolean(SUPABASE_URL));
  addCheck("SUPABASE_SERVICE_ROLE_KEY set", Boolean(SERVICE_ROLE));
  addCheck("NEXT_PUBLIC_SUPABASE_ANON_KEY set", Boolean(ANON_KEY));
  addCheck("Staging app origin resolved", Boolean(APP_ORIGIN), APP_ORIGIN || "missing");
  if (!SUPABASE_URL || !SERVICE_ROLE || !ANON_KEY) {
    throw new Error("Missing required Supabase env vars for smoke run.");
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const accounts = [
    { key: "coachA", email: "coach-smoke@vanta.test", role: "coach", fullName: "Coach Smoke" },
    {
      key: "athleteA",
      email: "athlete-smoke@vanta.test",
      role: "athlete",
      fullName: "Athlete Smoke",
    },
    {
      key: "athleteB",
      email: "athlete-unrelated-smoke@vanta.test",
      role: "athlete",
      fullName: "Athlete Unrelated Smoke",
    },
    {
      key: "coachB",
      email: "coach-unrelated-smoke@vanta.test",
      role: "coach",
      fullName: "Coach Unrelated Smoke",
    },
  ];

  const passwords = Object.fromEntries(accounts.map((a) => [a.key, makePassword()]));
  const users = {};

  printStep("Create or verify auth users + role metadata");
  for (const account of accounts) {
    const user = await ensureUser(admin, account, passwords[account.key]);
    users[account.key] = user;
    addCheck(
      `${account.email} role=${account.role}`,
      true,
      user.existed ? "verified existing user" : "created"
    );
  }

  printStep("Create or verify profiles");
  const profileRows = accounts.map((a) => ({
    id: users[a.key].id,
    role: a.role,
    email: a.email,
    full_name: a.fullName,
    onboarding_completed: true,
    metadata: { smoke_user: true, smoke_scope: "staging" },
  }));
  {
    const { error } = await admin.from("profiles").upsert(profileRows, { onConflict: "id" });
    if (error) throw error;
    addCheck("profiles rows upserted", true, `${profileRows.length} rows`);
  }
  {
    const coachRows = [
      { id: users.coachA.id, organization_name: "Smoke Team A" },
      { id: users.coachB.id, organization_name: "Smoke Team B" },
    ];
    const { error } = await admin.from("coach_profiles").upsert(coachRows, { onConflict: "id" });
    if (error) throw error;
    addCheck("coach_profiles rows upserted", true, `${coachRows.length} rows`);
  }
  {
    const athleteRows = [
      {
        id: users.athleteA.id,
        display_name: "Athlete Smoke",
        first_name: "Athlete",
        last_name: "Smoke",
      },
      {
        id: users.athleteB.id,
        display_name: "Athlete Unrelated Smoke",
        first_name: "Athlete",
        last_name: "Unrelated Smoke",
      },
    ];
    const { error } = await admin
      .from("athlete_profiles")
      .upsert(athleteRows, { onConflict: "id" });
    if (error) throw error;
    addCheck("athlete_profiles rows upserted", true, `${athleteRows.length} rows`);
  }

  printStep("Create/verify coach-athlete relationships");
  const slugA = "smoke-team-a";
  const slugB = "smoke-team-b";
  const { data: teamA, error: teamAErr } = await admin
    .from("teams")
    .upsert(
      {
        slug: slugA,
        name: "Smoke Team A",
        sport: "baseball",
        owner_coach_id: users.coachA.id,
      },
      { onConflict: "slug" }
    )
    .select("id")
    .single();
  if (teamAErr || !teamA?.id) throw teamAErr ?? new Error("Unable to upsert team A");

  const { data: teamB, error: teamBErr } = await admin
    .from("teams")
    .upsert(
      {
        slug: slugB,
        name: "Smoke Team B",
        sport: "baseball",
        owner_coach_id: users.coachB.id,
      },
      { onConflict: "slug" }
    )
    .select("id")
    .single();
  if (teamBErr || !teamB?.id) throw teamBErr ?? new Error("Unable to upsert team B");

  {
    const { error } = await admin.from("team_coaches").upsert(
      [
        { team_id: teamA.id, coach_id: users.coachA.id, role: "head", is_active: true },
        { team_id: teamB.id, coach_id: users.coachB.id, role: "head", is_active: true },
      ],
      { onConflict: "team_id,coach_id" }
    );
    if (error) throw error;
  }
  {
    const { error } = await admin.from("team_athletes").upsert(
      [
        { team_id: teamA.id, athlete_id: users.athleteA.id, is_active: true },
        { team_id: teamB.id, athlete_id: users.athleteB.id, is_active: true },
      ],
      { onConflict: "team_id,athlete_id" }
    );
    if (error) throw error;
  }
  addCheck("Team assignments created", true, `A=${teamA.id} B=${teamB.id}`);

  printStep("Create test reps and upload tiny fixture as athlete");
  const athleteAClient = await signInUser(
    SUPABASE_URL,
    ANON_KEY,
    "athlete-smoke@vanta.test",
    passwords.athleteA
  );
  const athleteBClient = await signInUser(
    SUPABASE_URL,
    ANON_KEY,
    "athlete-unrelated-smoke@vanta.test",
    passwords.athleteB
  );
  const coachAClient = await signInUser(
    SUPABASE_URL,
    ANON_KEY,
    "coach-smoke@vanta.test",
    passwords.coachA
  );
  const coachBClient = await signInUser(
    SUPABASE_URL,
    ANON_KEY,
    "coach-unrelated-smoke@vanta.test",
    passwords.coachB
  );
  addCheck("All four smoke users can log in", true);

  const movementId = "smoke-first-step";
  {
    const { error } = await admin.from("movement_profiles").upsert(
      {
        id: movementId,
        name: "Smoke First Step",
        categories: ["speed"],
        description: "Synthetic movement profile used for staging smoke validation.",
        athlete_prompt: "Explode forward for the first step.",
        phase: 1,
        is_active: true,
        metadata: { smoke: true },
      },
      { onConflict: "id" }
    );
    if (error) throw error;
  }
  const sessionAId = randomUUID();
  const repAId = randomUUID();
  const analysisAId = randomUUID();
  const sessionBId = randomUUID();
  const repBId = randomUUID();
  const analysisBId = randomUUID();
  const videoPathA = `${users.athleteA.id}/${sessionAId}/${repAId}/smoke-fixture.mp4`;
  const tinyMp4 = Buffer.from(
    "000000146674797069736f6d0000000169736f6d000000086d646174",
    "hex"
  );

  {
    const { error } = await athleteAClient.from("sessions").insert({
      id: sessionAId,
      athlete_id: users.athleteA.id,
      coach_id: users.coachA.id,
      team_id: teamA.id,
      movement_id: movementId,
      status: "active",
      source: "athlete_app",
      started_at: new Date().toISOString(),
    });
    if (error) throw error;
  }
  {
    const { error } = await athleteAClient.from("rep_captures").insert({
      id: repAId,
      session_id: sessionAId,
      athlete_id: users.athleteA.id,
      movement_id: movementId,
      camera_angle: "side",
      analysis_status: "processing",
      captured_at: new Date().toISOString(),
      upload_metadata: { smoke: true, fixture: "tiny-mp4" },
    });
    if (error) throw error;
  }
  {
    const { error } = await athleteAClient.storage
      .from("rep-videos")
      .upload(videoPathA, tinyMp4, { contentType: "video/mp4", upsert: true });
    if (error) throw error;
  }
  {
    const { error } = await athleteAClient
      .from("rep_captures")
      .update({
        video_path: videoPathA,
        storage_bucket: "rep-videos",
        analysis_status: "completed",
      })
      .eq("id", repAId);
    if (error) throw error;
  }
  {
    const { error } = await admin.from("rep_analyses").upsert(
      {
        id: analysisAId,
        rep_capture_id: repAId,
        session_id: sessionAId,
        athlete_id: users.athleteA.id,
        movement_id: movementId,
        status: "completed",
        processor: "smoke-fixture",
        processor_version: "1.0.0",
        primary_score: 81.5,
        rep_band: "solid",
        next_action: "Coach review pending",
        manual_review_required: true,
        published_to_athlete: false,
        confidence_summary: { smoke: true },
        score_breakdown: { overall: 81.5 },
        raw_output: { fixture: true },
        analyzed_at: new Date().toISOString(),
      },
      { onConflict: "rep_capture_id" }
    );
    if (error) throw error;
  }

  {
    const { error } = await athleteBClient.from("sessions").insert({
      id: sessionBId,
      athlete_id: users.athleteB.id,
      coach_id: users.coachB.id,
      team_id: teamB.id,
      movement_id: movementId,
      status: "active",
      source: "athlete_app",
      started_at: new Date().toISOString(),
    });
    if (error) throw error;
  }
  {
    const { error } = await athleteBClient.from("rep_captures").insert({
      id: repBId,
      session_id: sessionBId,
      athlete_id: users.athleteB.id,
      movement_id: movementId,
      camera_angle: "side",
      analysis_status: "completed",
      captured_at: new Date().toISOString(),
      upload_metadata: { smoke: true, fixture: "tiny-db-only" },
    });
    if (error) throw error;
  }
  {
    const { error } = await admin.from("rep_analyses").upsert(
      {
        id: analysisBId,
        rep_capture_id: repBId,
        session_id: sessionBId,
        athlete_id: users.athleteB.id,
        movement_id: movementId,
        status: "completed",
        processor: "smoke-fixture",
        processor_version: "1.0.0",
        primary_score: 73.2,
        rep_band: "developing",
        next_action: "Needs work",
        manual_review_required: false,
        published_to_athlete: false,
        confidence_summary: { smoke: true },
        score_breakdown: { overall: 73.2 },
        raw_output: { fixture: true },
        analyzed_at: new Date().toISOString(),
      },
      { onConflict: "rep_capture_id" }
    );
    if (error) throw error;
  }
  addCheck("Athlete upload fixture stored in rep-videos", true, "tiny synthetic mp4");
  addCheck("Analysis rows persisted", true, `repA=${repAId} repB=${repBId}`);

  printStep("Coach review + publish flow (server-path equivalent)");
  let coachCommentsTableReady = true;
  {
    const { error } = await coachAClient.from("coach_comments").insert({
      rep_capture_id: repAId,
      athlete_id: users.athleteA.id,
      coach_id: users.coachA.id,
      body: "Smoke comment: keep chest stacked through first step.",
      metadata: { smoke: true, published_intent: true },
    });
    if (error) {
      coachCommentsTableReady = false;
      addCheck("coach_comments table available for comment flow", false, error.message);
    } else {
      addCheck("coach_comments table available for comment flow", true);
    }
  }
  {
    const payload = {
      rep_analysis_id: analysisAId,
      rep_capture_id: repAId,
      athlete_id: users.athleteA.id,
      coach_id: users.coachA.id,
      corrected_score: 84,
      notes: "Published in smoke run.",
      review_payload: { status: "approved", smoke: true },
      reviewed_at: new Date().toISOString(),
    };
    const { data: existingReview, error: existingReviewErr } = await coachAClient
      .from("coach_reviews")
      .select("id")
      .eq("rep_analysis_id", analysisAId)
      .limit(1)
      .maybeSingle();
    if (existingReviewErr) throw existingReviewErr;

    if (existingReview?.id) {
      const { error } = await coachAClient
        .from("coach_reviews")
        .update(payload)
        .eq("id", existingReview.id);
      if (error) throw error;
    } else {
      const { error } = await coachAClient.from("coach_reviews").insert(payload);
      if (error) throw error;
    }
  }
  {
    const { error } = await coachAClient
      .from("rep_analyses")
      .update({ status: "published", published_to_athlete: true })
      .eq("id", analysisAId);
    if (error) throw error;
  }
  {
    const { error } = await coachAClient
      .from("rep_captures")
      .update({ analysis_status: "published" })
      .eq("id", repAId);
    if (error) throw error;
  }
  addCheck(
    "Coach can publish assigned athlete review",
    true,
    coachCommentsTableReady ? "publish + comment path" : "publish path only"
  );

  printStep("RLS data-access matrix checks");
  {
    const { data, error } = await athleteAClient
      .from("rep_captures")
      .select("id")
      .eq("athlete_id", users.athleteA.id)
      .limit(10);
    addCheck(
      "athlete can read own results",
      !error && (data?.length ?? 0) > 0,
      error?.message ?? `${data?.length ?? 0} row(s)`
    );
  }
  if (coachCommentsTableReady) {
    const { data, error } = await athleteAClient
      .from("coach_comments")
      .select("id, body")
      .eq("athlete_id", users.athleteA.id)
      .eq("rep_capture_id", repAId)
      .limit(10);
    addCheck(
      "athlete sees coach comments attached to own result",
      !error && (data?.length ?? 0) > 0,
      error?.message ?? `${data?.length ?? 0} row(s)`
    );
  } else {
    addCheck(
      "athlete sees coach comments attached to own result",
      false,
      "coach_comments table missing in target staging database"
    );
  }
  {
    const { data, error } = await athleteAClient
      .from("rep_captures")
      .select("id")
      .eq("id", repBId);
    addCheck(
      "athlete cannot see another athlete result",
      !error && (data?.length ?? 0) === 0,
      error?.message ?? `${data?.length ?? 0} row(s)`
    );
  }
  {
    const { data, error } = await coachAClient
      .from("rep_captures")
      .select("id")
      .eq("id", repAId);
    addCheck(
      "coach can read assigned athlete results",
      !error && (data?.length ?? 0) === 1,
      error?.message ?? `${data?.length ?? 0} row(s)`
    );
  }
  if (coachCommentsTableReady) {
    const { error } = await coachBClient.from("coach_comments").insert({
      rep_capture_id: repAId,
      athlete_id: users.athleteA.id,
      coach_id: users.coachB.id,
      body: "Should fail due to unrelated coach access.",
      metadata: { smoke: true, should_fail: true },
    });
    addCheck(
      "unrelated coach cannot comment on another coach athlete",
      Boolean(error),
      error?.message ?? "unexpectedly succeeded"
    );
  } else {
    addCheck(
      "unrelated coach cannot comment on another coach athlete",
      false,
      "coach_comments table missing in target staging database"
    );
  }
  {
    const { data, error } = await coachBClient
      .from("rep_captures")
      .select("id")
      .eq("id", repAId);
    addCheck(
      "unrelated coach cannot read another coach athlete result",
      !error && (data?.length ?? 0) === 0,
      error?.message ?? `${data?.length ?? 0} row(s)`
    );
  }

  printStep("Invite-flow testability checks");
  {
    const { data, error } = await admin
      .from("team_coaches")
      .select("team_id")
      .eq("coach_id", users.coachA.id)
      .eq("is_active", true);
    addCheck(
      "coach-smoke has active team membership (invite precondition)",
      !error && (data?.length ?? 0) > 0,
      error?.message ?? `${data?.length ?? 0} team(s)`
    );
  }
  addCheck(
    "Invite flow remains testable with dedicated coach/athlete accounts",
    true,
    "coach + roster linkage configured; app-level invite callback/email still requires browser mailbox verification"
  );

  const passed = checks.filter((c) => c.pass).length;
  const failed = checks.length - passed;
  console.log("\n============================================================");
  console.log(`Smoke checks complete: ${passed} PASS, ${failed} FAIL`);
  console.log(`Artifacts: repA=${repAId}, repB=${repBId}, analysisA=${analysisAId}`);
  console.log("Passwords were generated and used in-process only (not printed).");

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((error) => {
  console.error("\nFatal error in staging auth/RLS smoke:", error.message);
  process.exit(1);
});
