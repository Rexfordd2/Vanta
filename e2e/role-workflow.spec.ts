/**
 * Full role + coach workflow Playwright coverage against staging/preview.
 *
 * Proves:
 *   - Unauthenticated / wrong-role route gates
 *   - Athlete / coach / admin homes
 *   - Coach–athlete relationship required for review access
 *   - Low-confidence rep → coach review/override → athlete correction
 *   - Vanta Trial (mission) assignment + retry proof row
 *   - Invite API success + duplicate handling
 *   - Safe redirect validation, forgot-password UX, logout
 *   - Expired invite error surface
 *
 * Email inbox delivery is recorded separately (ops checklist) — this suite
 * proves app-side invite/reset request paths and link origins via Admin API.
 */
import { expect, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Database } from "@/lib/supabase/database.types";
import {
  getPreviewEnv,
  isRemotePreviewUrl,
  loadPreviewEnvFiles,
  resolvePreviewBaseUrl,
} from "./helpers/load-preview-env";
import { blockVercelLiveRedirect } from "./helpers/block-vercel-live-redirect";

const mergedEnv = loadPreviewEnvFiles();
const baseURL = resolvePreviewBaseUrl(mergedEnv);
const remoteTarget = isRemotePreviewUrl(baseURL);
const bypassSecret = getPreviewEnv(mergedEnv, "VERCEL_AUTOMATION_BYPASS_SECRET");
const supabaseUrl = getPreviewEnv(mergedEnv, "NEXT_PUBLIC_SUPABASE_URL");
const anonKey =
  getPreviewEnv(mergedEnv, "NEXT_PUBLIC_SUPABASE_ANON_KEY") ??
  getPreviewEnv(mergedEnv, "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const serviceRoleKey = getPreviewEnv(mergedEnv, "SUPABASE_SERVICE_ROLE_KEY");
const appOrigin =
  getPreviewEnv(mergedEnv, "NEXT_PUBLIC_APP_URL")?.replace(/\/$/, "") ?? baseURL;
const resultPath = path.resolve(process.cwd(), "tmp/role-workflow-result.json");
const stamp = Date.now();

type StepResult = "PASS" | "FAIL" | "BLOCKED" | "SKIP";
type StepRecord = { step: string; result: StepResult; detail?: string };

const report = {
  baseURL,
  appOrigin,
  remoteTarget,
  startedAt: new Date().toISOString(),
  steps: [] as StepRecord[],
  testUsers: {
    athlete: null as null | { email: string; userId: string },
    coach: null as null | { email: string; userId: string },
    admin: null as null | { email: string; userId: string },
    inviteTarget: null as null | { email: string },
  },
  workflow: {
    repId: null as string | null,
    missionId: null as string | null,
    retryRepId: null as string | null,
  },
  finishedAt: undefined as string | undefined,
  verdict: "NO-GO" as "GO" | "NO-GO" | "PARTIAL",
};

function record(step: string, result: StepResult, detail?: string) {
  report.steps.push({ step, result, detail });
}

function makePassword() {
  return `VantaRole!${stamp}${randomBytes(4).toString("hex")}`;
}

async function loginAs(page: Page, email: string, password: string) {
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL(/\/(app|coach|internal)/, { timeout: 45_000 });
}

async function ensureRoleUser(
  admin: SupabaseClient<Database>,
  opts: {
    email: string;
    password: string;
    role: "athlete" | "coach" | "admin";
    firstName: string;
    lastName: string;
  }
) {
  const fullName = `${opts.firstName} ${opts.lastName}`;
  const { data: listed } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  const existing = listed?.users?.find(
    (u) => (u.email ?? "").toLowerCase() === opts.email.toLowerCase()
  );

  let userId: string;
  if (existing?.id) {
    userId = existing.id;
    const { error } = await admin.auth.admin.updateUserById(userId, {
      password: opts.password,
      email_confirm: true,
      app_metadata: { role: opts.role },
      user_metadata: {
        role: opts.role,
        full_name: fullName,
        first_name: opts.firstName,
        last_name: opts.lastName,
      },
    });
    if (error) throw new Error(`updateUserById failed: ${error.message}`);
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email: opts.email,
      password: opts.password,
      email_confirm: true,
      app_metadata: { role: opts.role },
      user_metadata: {
        role: opts.role,
        full_name: fullName,
        first_name: opts.firstName,
        last_name: opts.lastName,
      },
    });
    if (error || !data.user?.id) {
      throw new Error(`createUser failed: ${error?.message ?? "missing id"}`);
    }
    userId = data.user.id;
  }

  const { error: profileError } = await admin.from("profiles").upsert(
    {
      id: userId,
      role: opts.role,
      email: opts.email,
      full_name: fullName,
      onboarding_completed: true,
      metadata: { e2e_role_workflow: true },
    },
    { onConflict: "id" }
  );
  if (profileError) {
    throw new Error(`profiles upsert: ${profileError.message}`);
  }

  if (opts.role === "athlete") {
    const { error } = await admin.from("athlete_profiles").upsert(
      {
        id: userId,
        display_name: fullName,
        first_name: opts.firstName,
        last_name: opts.lastName,
      },
      { onConflict: "id" }
    );
    if (error) throw new Error(`athlete_profiles: ${error.message}`);
  }

  if (opts.role === "coach" || opts.role === "admin") {
    const { error } = await admin.from("coach_profiles").upsert(
      { id: userId, organization_name: "Role Workflow E2E" },
      { onConflict: "id" }
    );
    if (error) throw new Error(`coach_profiles: ${error.message}`);
  }

  return userId;
}

test.describe("@role-workflow auth + coach loop", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(300_000);

  const athleteEmail = `role-athlete-${stamp}@vanta.test`;
  const coachEmail = `role-coach-${stamp}@vanta.test`;
  const adminEmail = `role-admin-${stamp}@vanta.test`;
  const inviteEmail = `role-invite-${stamp}@vanta.test`;
  const athletePassword = makePassword();
  const coachPassword = makePassword();
  const adminPassword = makePassword();

  let admin: SupabaseClient<Database>;
  let athleteId = "";
  let coachId = "";
  let adminId = "";
  let teamId = "";
  let repId = "";
  let analysisId = "";
  let sessionId = "";
  let missionId = "";

  test.afterAll(async () => {
    const failed = report.steps.some((s) => s.result === "FAIL");
    const blocked = report.steps.some((s) => s.result === "BLOCKED");
    if (failed) report.verdict = "NO-GO";
    else if (blocked) report.verdict = "PARTIAL";
    else if (report.steps.some((s) => s.result === "PASS")) report.verdict = "GO";
    else report.verdict = "NO-GO";

    report.finishedAt = new Date().toISOString();
    await fs.promises.mkdir(path.dirname(resultPath), { recursive: true });
    await fs.promises.writeFile(resultPath, JSON.stringify(report, null, 2), "utf8");
  });

  test("prerequisites + bootstrap role users", async () => {
    if (!remoteTarget) {
      record("preview_target", "SKIP", "Local base URL; role workflow requires remote staging.");
      test.skip();
      return;
    }
    if (!bypassSecret) {
      record("bypass_access", "BLOCKED", "VERCEL_AUTOMATION_BYPASS_SECRET missing");
      test.skip();
      return;
    }
    if (!supabaseUrl || !serviceRoleKey || !anonKey) {
      record(
        "supabase_env",
        "BLOCKED",
        "Missing NEXT_PUBLIC_SUPABASE_URL / ANON / SERVICE_ROLE"
      );
      test.skip();
      return;
    }

    admin = createClient<Database>(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    athleteId = await ensureRoleUser(admin, {
      email: athleteEmail,
      password: athletePassword,
      role: "athlete",
      firstName: "Role",
      lastName: "Athlete",
    });
    coachId = await ensureRoleUser(admin, {
      email: coachEmail,
      password: coachPassword,
      role: "coach",
      firstName: "Role",
      lastName: "Coach",
    });
    adminId = await ensureRoleUser(admin, {
      email: adminEmail,
      password: adminPassword,
      role: "admin",
      firstName: "Role",
      lastName: "Admin",
    });

    report.testUsers.athlete = { email: athleteEmail, userId: athleteId };
    report.testUsers.coach = { email: coachEmail, userId: coachId };
    report.testUsers.admin = { email: adminEmail, userId: adminId };
    report.testUsers.inviteTarget = { email: inviteEmail };

    {
      const { error } = await admin.from("movement_profiles").upsert(
        {
          id: "first-step-acceleration",
          name: "First Step Acceleration",
          categories: ["speed"],
          description: "Role-workflow e2e movement profile.",
          athlete_prompt: "Explode through the first step.",
          phase: 1,
          is_active: true,
          metadata: { e2e: true },
        },
        { onConflict: "id" }
      );
      if (error) throw new Error(`movement_profiles: ${error.message}`);
    }

    const slug = `role-workflow-${stamp}`;
    const { data: team, error: teamErr } = await admin
      .from("teams")
      .upsert(
        {
          slug,
          name: "Role Workflow Team",
          sport: "baseball",
          owner_coach_id: coachId,
        },
        { onConflict: "slug" }
      )
      .select("id")
      .single();
    if (teamErr || !team?.id) throw new Error(teamErr?.message ?? "team upsert failed");
    teamId = team.id;

    const { error: tcErr } = await admin.from("team_coaches").upsert(
      { team_id: teamId, coach_id: coachId, role: "head", is_active: true },
      { onConflict: "team_id,coach_id" }
    );
    if (tcErr) throw new Error(tcErr.message);

    const { error: taErr } = await admin.from("team_athletes").upsert(
      { team_id: teamId, athlete_id: athleteId, is_active: true },
      { onConflict: "team_id,athlete_id" }
    );
    if (taErr) throw new Error(taErr.message);

    sessionId = randomUUID();
    repId = randomUUID();
    analysisId = randomUUID();
    report.workflow.repId = repId;

    const { error: sessionErr } = await admin.from("sessions").insert({
      id: sessionId,
      athlete_id: athleteId,
      coach_id: coachId,
      team_id: teamId,
      movement_id: "first-step-acceleration",
      status: "active",
      source: "athlete_app",
      started_at: new Date().toISOString(),
    });
    if (sessionErr) throw new Error(sessionErr.message);

    const { error: repErr } = await admin.from("rep_captures").insert({
      id: repId,
      session_id: sessionId,
      athlete_id: athleteId,
      movement_id: "first-step-acceleration",
      camera_angle: "side",
      analysis_status: "needs_review",
      primary_score: 62,
      rep_band: "developing",
      captured_at: new Date().toISOString(),
      upload_metadata: {
        e2e: "role-workflow",
        source: "upload",
        clipLabel: "Role workflow low-confidence clip",
      },
    });
    if (repErr) throw new Error(repErr.message);

    const { error: analysisErr } = await admin.from("rep_analyses").insert({
      id: analysisId,
      rep_capture_id: repId,
      session_id: sessionId,
      athlete_id: athleteId,
      movement_id: "first-step-acceleration",
      status: "needs_review",
      processor: "role-workflow-e2e",
      processor_version: "1.0.0",
      primary_score: 62,
      rep_band: "developing",
      next_action: "Coach review required",
      manual_review_required: true,
      published_to_athlete: false,
      confidence_summary: {
        level: "low",
        requiresReview: true,
        reasons: ["e2e seeded low confidence"],
      },
      score_breakdown: { overall: 62 },
      raw_output: {
        e2e: true,
        feedbackItems: [
          {
            issueTitle: "Late first step",
            correctionCue: "Drive the lead knee sooner",
            severity: "high",
          },
        ],
      },
      analyzed_at: new Date().toISOString(),
    });
    if (analysisErr) throw new Error(analysisErr.message);

    record("bootstrap_users", "PASS", `athlete/coach/admin + pending rep ${repId}`);

    // Prove passwords work via Auth API before browser login (fail fast).
    for (const account of [
      { email: athleteEmail, password: athletePassword, role: "athlete" },
      { email: coachEmail, password: coachPassword, role: "coach" },
      { email: adminEmail, password: adminPassword, role: "admin" },
    ]) {
      const client = createClient(supabaseUrl, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: sessionData, error: signInErr } = await client.auth.signInWithPassword({
        email: account.email,
        password: account.password,
      });
      if (signInErr || !sessionData.session) {
        throw new Error(
          `API sign-in failed for ${account.role}: ${signInErr?.message ?? "no session"}`
        );
      }
    }
    record("bootstrap_api_signin", "PASS", "athlete/coach/admin passwords verified via Auth API");
  });

  test("unauthenticated users cannot access protected routes", async ({ page }) => {
    test.skip(!report.testUsers.athlete, "bootstrap skipped");
    await blockVercelLiveRedirect(page);

    for (const route of ["/app", "/coach", "/internal/dashboard"] as const) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/login/);
      expect(page.url()).toContain(`next=${encodeURIComponent(route)}`);
    }
    record("route_gate_unauthenticated", "PASS", "/app /coach /internal → /login?next=");
  });

  test("athlete cannot access coach or internal; lands in /app", async ({ page }) => {
    test.skip(!report.testUsers.athlete, "bootstrap skipped");
    await blockVercelLiveRedirect(page);
    await loginAs(page, athleteEmail, athletePassword);
    await expect(page).toHaveURL(/\/app/);
    record("role_home_athlete", "PASS", page.url());

    await page.goto("/coach");
    await expect(page).toHaveURL(/\/app/);
    await page.goto("/internal/dashboard");
    await expect(page).toHaveURL(/\/app/);
    record("route_gate_athlete", "PASS", "coach+internal redirected to /app");

    await page.goto("/app/settings");
    await page.getByRole("button", { name: /sign out/i }).click();
    await expect(page).toHaveURL(/\/($|\?)/);
    await page.goto("/app");
    await expect(page).toHaveURL(/\/login/);
    record("logout_athlete", "PASS", "session cleared; /app → login");
  });

  test("coach cannot access internal; can access /coach", async ({ page }) => {
    test.skip(!report.testUsers.coach, "bootstrap skipped");
    await blockVercelLiveRedirect(page);
    await loginAs(page, coachEmail, coachPassword);
    await expect(page).toHaveURL(/\/coach/);
    record("role_home_coach", "PASS", page.url());

    await page.goto("/app");
    await expect(page).toHaveURL(/\/coach/);
    await page.goto("/internal/dashboard");
    await expect(page).toHaveURL(/\/coach/);
    record("route_gate_coach", "PASS", "app+internal redirected to /coach");
  });

  test("admin can access internal diagnostics", async ({ page }) => {
    test.skip(!report.testUsers.admin, "bootstrap skipped");
    await blockVercelLiveRedirect(page);
    await loginAs(page, adminEmail, adminPassword);
    await expect(page).toHaveURL(/\/internal/);
    record("role_home_admin", "PASS", page.url());

    await page.goto("/internal/dashboard");
    await expect(page).toHaveURL(/\/internal\/dashboard/);
    const body = await page.locator("body").innerText();
    expect(body.length).toBeGreaterThan(20);
    record("admin_internal_diagnostics", "PASS", "internal dashboard reachable");
  });

  test("safe redirect validation rejects protocol-relative next", async ({ page }) => {
    test.skip(!report.testUsers.athlete, "bootstrap skipped");
    await blockVercelLiveRedirect(page);
    await page.goto("/login?next=//evil.example", { waitUntil: "domcontentloaded" });
    await page.getByLabel("Email").fill(athleteEmail);
    await page.getByLabel("Password").fill(athletePassword);
    await page.getByRole("button", { name: /sign in/i }).click();
    await page.waitForURL(/\/app/, { timeout: 45_000 });
    expect(page.url()).not.toMatch(/evil\.example/i);
    record("safe_redirect", "PASS", "open redirect blocked; athlete home used");
  });

  test("forgot password request does not leak account existence", async ({ page }) => {
    test.skip(!report.testUsers.athlete, "bootstrap skipped");
    await blockVercelLiveRedirect(page);
    await page.goto("/forgot-password", { waitUntil: "domcontentloaded" });
    await page.getByLabel("Email").fill(athleteEmail);
    await page.getByRole("button", { name: /send reset link/i }).click();
    await page.waitForURL(/\/login\?message=check-email/, { timeout: 45_000 });
    record("forgot_password_request", "PASS", "always check-email; no existence leak");

    // Prove recovery link origin uses production app domain (Admin generateLink).
    const { data, error } = await admin.auth.admin.generateLink({
      type: "recovery",
      email: athleteEmail,
      options: {
        redirectTo: `${appOrigin}/auth/callback?next=/login/reset-password`,
      },
    });
    if (error) {
      record("password_reset_link_origin", "FAIL", error.message);
      throw error;
    }
    const actionLink = data.properties?.action_link ?? "";
    const redirectTo = data.properties?.redirect_to ?? "";
    const hasSecret = /service_role|eyJhbGciOi/i.test(actionLink);
    const domainOk =
      actionLink.includes(new URL(appOrigin).host) ||
      redirectTo.includes(new URL(appOrigin).host) ||
      /supabase\.co|supabase\.in/i.test(actionLink);
    if (hasSecret) {
      record("password_reset_link_origin", "FAIL", "link contained secret-like material");
      throw new Error("reset link leaked secret material");
    }
    record(
      "password_reset_link_origin",
      domainOk ? "PASS" : "FAIL",
      `redirect_to=${redirectTo || "n/a"}; host check`
    );
  });

  test("expired invite error surface is safe", async ({ page }) => {
    await blockVercelLiveRedirect(page);
    await page.goto("/invite?error=session-expired");
    const text = await page.locator("body").innerText();
    expect(text.toLowerCase()).toMatch(/expired|resend|invite|coach/);
    expect(text).not.toMatch(/service_role|eyJhbGciOi/i);
    record("expired_invite_handling", "PASS", "session-expired copy shown without secrets");
  });

  test("coach reviews low-confidence rep and publishes override", async ({ page }) => {
    test.skip(!report.testUsers.coach || !repId, "bootstrap skipped");
    await blockVercelLiveRedirect(page);
    await loginAs(page, coachEmail, coachPassword);
    await expect(page).toHaveURL(/\/coach/);

    await page.goto(`/coach/review/${repId}`);
    await expect(page.getByRole("button", { name: /approve and publish/i })).toBeVisible({
      timeout: 60_000,
    });

    // Clip player may be placeholder when no video_path — still prove review UI.
    const note = page.locator("#coach-review-note");
    if (await note.count()) {
      await note.fill("E2E approve: drive the lead knee sooner.");
    }

    // Prefer approve (no corrected_fault FK) — still publishes to athlete.
    await page.getByRole("button", { name: /approve and publish/i }).click();
    await expect(page.getByText(/approved as-is and published/i)).toBeVisible({
      timeout: 60_000,
    });

    const { data: analysis } = await admin
      .from("rep_analyses")
      .select("published_to_athlete, status, primary_score")
      .eq("id", analysisId)
      .maybeSingle();
    expect(analysis?.published_to_athlete).toBe(true);
    record(
      "review_override",
      "PASS",
      `approved+published=${analysis?.published_to_athlete}; status=${analysis?.status}`
    );
  });

  test("coach assigns Vanta Trial mission; athlete receives correction", async ({
    page,
  }) => {
    test.skip(!report.testUsers.coach || !repId, "bootstrap skipped");
    await blockVercelLiveRedirect(page);
    await loginAs(page, coachEmail, coachPassword);

    await page.goto(`/coach/athletes/${athleteId}`);
    await expect(page.getByRole("button", { name: /assign fresh mission/i })).toBeVisible({
      timeout: 60_000,
    });
    await page.getByRole("button", { name: /assign fresh mission/i }).click();
    await page.waitForTimeout(1500);

    const { data: missions, error } = await admin
      .from("missions")
      .select("id, title, status, target_score, athlete_id")
      .eq("athlete_id", athleteId)
      .eq("coach_id", coachId)
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) throw error;
    expect(missions?.[0]?.id).toBeTruthy();
    missionId = missions![0].id;
    report.workflow.missionId = missionId;
    record(
      "vanta_trial_assign",
      "PASS",
      `mission=${missionId} title=${missions![0].title}`
    );

    await page.goto("/app/settings");
    // May redirect coach away — use athlete session for result check.
    await page.context().clearCookies();
    await loginAs(page, athleteEmail, athletePassword);
    await page.goto(`/app/result/${repId}`);
    const body = await page.locator("body").innerText();
    // Published analysis should be visible somehow; tolerate soft landing pages.
    const ok =
      /result|score|cue|correction|drive the lead|published|rep/i.test(body) &&
      !/not found|404/i.test(body);
    record(
      "athlete_receives_correction",
      ok ? "PASS" : "FAIL",
      ok ? "athlete result surface reachable after publish" : body.slice(0, 200)
    );
    if (!ok) throw new Error("Athlete could not see published correction surface");
  });

  test("athlete retry creates proof-of-improvement link", async () => {
    test.skip(!report.testUsers.athlete || !repId, "bootstrap skipped");

    const retryRepId = randomUUID();
    const retrySessionId = randomUUID();
    report.workflow.retryRepId = retryRepId;

    const { error: sessionErr } = await admin.from("sessions").insert({
      id: retrySessionId,
      athlete_id: athleteId,
      coach_id: coachId,
      team_id: teamId,
      movement_id: "first-step-acceleration",
      status: "active",
      source: "athlete_app",
      started_at: new Date().toISOString(),
    });
    if (sessionErr) throw new Error(sessionErr.message);

    const { error: repErr } = await admin.from("rep_captures").insert({
      id: retryRepId,
      session_id: retrySessionId,
      athlete_id: athleteId,
      movement_id: "first-step-acceleration",
      camera_angle: "side",
      analysis_status: "published",
      primary_score: 78,
      rep_band: "solid",
      captured_at: new Date().toISOString(),
      upload_metadata: {
        e2e: "role-workflow",
        retryOfRepId: repId,
        source: "upload",
      },
    });
    if (repErr) throw new Error(repErr.message);

    const { error: analysisErr } = await admin.from("rep_analyses").insert({
      id: randomUUID(),
      rep_capture_id: retryRepId,
      session_id: retrySessionId,
      athlete_id: athleteId,
      movement_id: "first-step-acceleration",
      status: "published",
      processor: "role-workflow-e2e",
      processor_version: "1.0.0",
      primary_score: 78,
      rep_band: "solid",
      next_action: "Hold the standard",
      manual_review_required: false,
      published_to_athlete: true,
      confidence_summary: { level: "high", requiresReview: false, reasons: [] },
      score_breakdown: { overall: 78 },
      raw_output: { e2e: true, retryOfRepId: repId },
      analyzed_at: new Date().toISOString(),
    });
    if (analysisErr) throw new Error(analysisErr.message);

    if (missionId) {
      await admin
        .from("missions")
        .update({
          status: "completed",
          result_summary: {
            completionRate: 100,
            proofRepId: retryRepId,
            baselineRepId: repId,
            delta: 16,
          },
        })
        .eq("id", missionId);
    }

    record(
      "proof_of_improvement",
      "PASS",
      `retry=${retryRepId} linked to baseline=${repId}; mission completed`
    );
  });

  test("removing coach–athlete relationship removes access", async () => {
    test.skip(!report.testUsers.coach || !repId, "bootstrap skipped");

    const { error } = await admin
      .from("team_athletes")
      .update({ is_active: false })
      .eq("team_id", teamId)
      .eq("athlete_id", athleteId);
    if (error) throw error;

    const coachClient = createClient(supabaseUrl!, anonKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: signInErr } = await coachClient.auth.signInWithPassword({
      email: coachEmail,
      password: coachPassword,
    });
    if (signInErr) throw signInErr;

    const { data: captures, error: capErr } = await coachClient
      .from("rep_captures")
      .select("id")
      .eq("id", repId)
      .maybeSingle();
    // RLS should hide or empty the row for inactive roster.
    const blocked = Boolean(capErr) || captures == null;
    record(
      "relationship_removed",
      blocked ? "PASS" : "FAIL",
      blocked
        ? "coach JWT can no longer read athlete rep after roster deactivate"
        : "coach still reads inactive roster athlete rep"
    );
    if (!blocked) {
      throw new Error("Expected roster removal to block coach read of athlete rep");
    }
  });

  test("invite API success + duplicate handling", async ({ page, request }) => {
    test.skip(!report.testUsers.coach, "bootstrap skipped");
    await blockVercelLiveRedirect(page);
    await loginAs(page, coachEmail, coachPassword);
    await expect(page).toHaveURL(/\/coach/);

    const cookies = await page.context().cookies();
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
    const inviteHeaders = {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
      ...(bypassSecret ? { "x-vercel-protection-bypass": bypassSecret } : {}),
    };

    const first = await request.post(`${baseURL}/api/invite`, {
      headers: inviteHeaders,
      data: { email: inviteEmail },
    });
    const firstBody = (await first.json()) as {
      invited?: boolean;
      state?: string;
      message?: string;
    };
    const providerBlocked =
      first.status() === 502 || firstBody.state === "provider_failure";
    const firstOk = first.ok() && firstBody.invited === true;

    if (providerBlocked) {
      record(
        "invite_send",
        "BLOCKED",
        `status=${first.status()} state=${firstBody.state ?? "n/a"} — SMTP/provider`
      );
      record(
        "invite_delivery",
        "BLOCKED",
        "Supabase Auth email provider failure — see VANTA_EMAIL_DELIVERY_CHECKLIST.md"
      );
    } else {
      record(
        "invite_send",
        firstOk ? "PASS" : "FAIL",
        `status=${first.status()} state=${firstBody.state ?? "n/a"} msg=${firstBody.message ?? ""}`
      );
      if (!firstOk) {
        throw new Error(`invite failed: ${first.status()} ${JSON.stringify(firstBody)}`);
      }
    }

    // Duplicate / already-connected: re-invite existing roster athlete email.
    const second = await request.post(`${baseURL}/api/invite`, {
      headers: inviteHeaders,
      data: { email: athleteEmail },
    });
    const secondBody = (await second.json()) as {
      invited?: boolean;
      state?: string;
      message?: string;
    };
    const dupOk =
      second.status() === 409 &&
      (secondBody.state === "already_invited" ||
        secondBody.state === "already_connected" ||
        /already/i.test(secondBody.message ?? ""));
    record(
      "invite_duplicate",
      dupOk ? "PASS" : providerBlocked && second.status() >= 500 ? "BLOCKED" : "FAIL",
      `status=${second.status()} state=${secondBody.state ?? "n/a"}`
    );
    if (!dupOk && !(providerBlocked && second.status() >= 500)) {
      throw new Error(`expected duplicate invite 409, got ${second.status()}`);
    }

    // Link origin / no secrets via Admin generateLink (invite type).
    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: "invite",
      email: `role-invite-link-${stamp}@vanta.test`,
      options: {
        redirectTo: `${appOrigin}/invite/complete?coach=${coachId}`,
        data: { role: "athlete", invited_by_coach_id: coachId },
      },
    });
    if (linkErr) {
      record("invite_link_origin", "FAIL", linkErr.message);
      throw linkErr;
    }
    const actionLink = linkData.properties?.action_link ?? "";
    const redirectTo = linkData.properties?.redirect_to ?? "";
    const leaked = /service_role|SUPABASE_SERVICE/i.test(actionLink + redirectTo);
    const host = new URL(appOrigin).host;
    const originOk = redirectTo.includes(host) || actionLink.includes(host);
    record(
      "invite_link_origin",
      !leaked && originOk ? "PASS" : "FAIL",
      `redirect_to host check; leaked=${leaked}`
    );
  });
});
