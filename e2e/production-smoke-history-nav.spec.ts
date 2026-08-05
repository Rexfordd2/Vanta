/**
 * Post-deployment navigation + access smoke for the controlled beta.
 *
 * Scoped to what the /app/history repair touches and the access boundaries
 * around it. Uses controlled fixture accounts (@vanta.test) and seeded rep
 * rows — never participant media — and deletes everything it created.
 *
 * Proves on the deployed beta:
 *   - /app/history requires auth and lands on /app/progress (no 404)
 *   - dashboard, progress, grade, and direct result links render
 *   - history states a truthful status instead of a score for ungraded reps
 *   - a repless athlete gets real empty-state guidance
 *   - the related coach reaches the athlete's rep for review
 *   - an unrelated coach and anonymous traffic are denied
 *   - no console-breaking error and no service-role key in the page
 */
import { expect, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Database } from "@/lib/supabase/database.types";
import {
  getPreviewEnv,
  loadProductionEnvFiles,
  resolveProductionBaseUrl,
} from "./helpers/load-preview-env";
import { blockVercelLiveRedirect } from "./helpers/block-vercel-live-redirect";

const mergedEnv = loadProductionEnvFiles();
const productionURL = resolveProductionBaseUrl(mergedEnv);

test.use({ baseURL: productionURL });

const supabaseUrl = getPreviewEnv(mergedEnv, "NEXT_PUBLIC_SUPABASE_URL");
const serviceRoleKey = getPreviewEnv(mergedEnv, "SUPABASE_SERVICE_ROLE_KEY");
const resultPath = path.resolve(process.cwd(), "tmp/history-nav-smoke-result.json");

const stamp = Date.now();
const MOVEMENT_ID = "first-step-acceleration";

type StepResult = "PASS" | "FAIL" | "BLOCKED" | "SKIP";

const report = {
  productionURL,
  startedAt: new Date().toISOString(),
  appVersion: null as string | null,
  steps: [] as Array<{ step: string; result: StepResult; detail?: string }>,
  consoleErrors: [] as string[],
  pageErrors: [] as string[],
  serverErrors: [] as string[],
  cleanedUp: false,
  finishedAt: undefined as string | undefined,
  verdict: "FAIL" as "PASS" | "FAIL",
};

function record(step: string, result: StepResult, detail?: string) {
  report.steps.push({ step, result, detail });
}

const accounts = {
  athlete: { email: `hist-athlete-${stamp}@vanta.test`, password: `VantaHist!a${stamp}`, id: "" },
  emptyAthlete: { email: `hist-empty-${stamp}@vanta.test`, password: `VantaHist!e${stamp}`, id: "" },
  coach: { email: `hist-coach-${stamp}@vanta.test`, password: `VantaHist!c${stamp}`, id: "" },
  otherCoach: { email: `hist-other-${stamp}@vanta.test`, password: `VantaHist!o${stamp}`, id: "" },
};

const seeded = {
  teamId: "",
  otherTeamId: "",
  sessionId: randomUUID(),
  gradedRepId: randomUUID(),
  reviewRepId: randomUUID(),
  pendingRepId: randomUUID(),
};

let admin: SupabaseClient<Database>;

async function createUser(
  email: string,
  password: string,
  role: "athlete" | "coach",
  firstName: string
) {
  const fullName = `${firstName} Fixture`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role, enrollment_complete: true },
    user_metadata: { role, full_name: fullName, first_name: firstName, last_name: "Fixture" },
  });
  if (error || !data.user?.id) {
    throw new Error(`createUser ${email}: ${error?.message ?? "no id"}`);
  }
  const userId = data.user.id;

  const { error: profileError } = await admin.from("profiles").upsert(
    {
      id: userId,
      role,
      email,
      full_name: fullName,
      onboarding_completed: true,
      metadata: { e2e_history_nav_smoke: true },
    },
    { onConflict: "id" }
  );
  if (profileError) throw new Error(`profiles ${email}: ${profileError.message}`);

  if (role === "athlete") {
    const { error: apError } = await admin
      .from("athlete_profiles")
      .upsert(
        { id: userId, display_name: fullName, first_name: firstName, last_name: "Fixture" },
        { onConflict: "id" }
      );
    if (apError) throw new Error(`athlete_profiles ${email}: ${apError.message}`);
  } else {
    const { error: cpError } = await admin
      .from("coach_profiles")
      .upsert({ id: userId, organization_name: "History Nav Smoke" }, { onConflict: "id" });
    if (cpError) throw new Error(`coach_profiles ${email}: ${cpError.message}`);
  }

  return userId;
}

async function login(page: Page, email: string, password: string) {
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL(/\/(app|coach|internal)/, { timeout: 60_000 });
}

async function logout(page: Page) {
  await page.context().clearCookies();
}

function attachDiagnostics(page: Page) {
  page.on("console", (msg) => {
    if (msg.type() === "error") report.consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => report.pageErrors.push(err.message));
  page.on("response", (res) => {
    if (res.status() >= 500) report.serverErrors.push(`${res.status()} ${res.url()}`);
  });
}

test.describe("@history-nav deployed beta navigation + access", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(240_000);

  test.beforeAll(async () => {
    if (!supabaseUrl || !serviceRoleKey) {
      record("bootstrap", "BLOCKED", "Supabase service role env missing");
      return;
    }

    const res = await fetch(`${productionURL}/api/health`);
    const json = (await res.json().catch(() => null)) as { appVersion?: string } | null;
    report.appVersion = json?.appVersion ?? null;
    record("health", res.ok ? "PASS" : "FAIL", `appVersion=${report.appVersion}`);

    admin = createClient<Database>(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    accounts.athlete.id = await createUser(
      accounts.athlete.email,
      accounts.athlete.password,
      "athlete",
      "Hist"
    );
    accounts.emptyAthlete.id = await createUser(
      accounts.emptyAthlete.email,
      accounts.emptyAthlete.password,
      "athlete",
      "Empty"
    );
    accounts.coach.id = await createUser(
      accounts.coach.email,
      accounts.coach.password,
      "coach",
      "Related"
    );
    accounts.otherCoach.id = await createUser(
      accounts.otherCoach.email,
      accounts.otherCoach.password,
      "coach",
      "Unrelated"
    );

    const { error: movementError } = await admin.from("movement_profiles").upsert(
      {
        id: MOVEMENT_ID,
        name: "First Step Acceleration",
        categories: ["speed"],
        description: "History nav smoke movement profile.",
        athlete_prompt: "Explode through the first step.",
        phase: 1,
        is_active: true,
        metadata: { e2e: true },
      },
      { onConflict: "id" }
    );
    if (movementError) throw new Error(`movement_profiles: ${movementError.message}`);

    const { data: team, error: teamError } = await admin
      .from("teams")
      .upsert(
        {
          slug: `history-nav-${stamp}`,
          name: "History Nav Team",
          sport: "football",
          owner_coach_id: accounts.coach.id,
        },
        { onConflict: "slug" }
      )
      .select("id")
      .single();
    if (teamError || !team?.id) throw new Error(`teams: ${teamError?.message}`);
    seeded.teamId = team.id;

    const { data: otherTeam, error: otherTeamError } = await admin
      .from("teams")
      .upsert(
        {
          slug: `history-nav-other-${stamp}`,
          name: "History Nav Unrelated Team",
          sport: "football",
          owner_coach_id: accounts.otherCoach.id,
        },
        { onConflict: "slug" }
      )
      .select("id")
      .single();
    if (otherTeamError || !otherTeam?.id) throw new Error(`teams(other): ${otherTeamError?.message}`);
    seeded.otherTeamId = otherTeam.id;

    for (const [teamId, coachId] of [
      [seeded.teamId, accounts.coach.id],
      [seeded.otherTeamId, accounts.otherCoach.id],
    ] as const) {
      const { error } = await admin
        .from("team_coaches")
        .upsert(
          { team_id: teamId, coach_id: coachId, role: "head", is_active: true },
          { onConflict: "team_id,coach_id" }
        );
      if (error) throw new Error(`team_coaches: ${error.message}`);
    }

    const { error: rosterError } = await admin
      .from("team_athletes")
      .upsert(
        { team_id: seeded.teamId, athlete_id: accounts.athlete.id, is_active: true },
        { onConflict: "team_id,athlete_id" }
      );
    if (rosterError) throw new Error(`team_athletes: ${rosterError.message}`);

    const { error: sessionError } = await admin.from("sessions").insert({
      id: seeded.sessionId,
      athlete_id: accounts.athlete.id,
      coach_id: accounts.coach.id,
      team_id: seeded.teamId,
      movement_id: MOVEMENT_ID,
      status: "active",
      source: "athlete_app",
      started_at: new Date().toISOString(),
    });
    if (sessionError) throw new Error(`sessions: ${sessionError.message}`);

    // Graded rep — a real score and high confidence.
    const { error: gradedError } = await admin.from("rep_captures").insert({
      id: seeded.gradedRepId,
      session_id: seeded.sessionId,
      athlete_id: accounts.athlete.id,
      movement_id: MOVEMENT_ID,
      camera_angle: "side",
      analysis_status: "published",
      primary_score: 84,
      rep_band: "solid",
      captured_at: new Date().toISOString(),
      upload_metadata: { source: "upload", e2e: "history-nav" },
    });
    if (gradedError) throw new Error(`rep_captures(graded): ${gradedError.message}`);

    const { error: gradedAnalysisError } = await admin.from("rep_analyses").insert({
      id: randomUUID(),
      rep_capture_id: seeded.gradedRepId,
      session_id: seeded.sessionId,
      athlete_id: accounts.athlete.id,
      movement_id: MOVEMENT_ID,
      status: "published",
      processor: "history-nav-e2e",
      processor_version: "1.0.0",
      primary_score: 84,
      rep_band: "solid",
      next_action: "Hold the standard",
      manual_review_required: false,
      published_to_athlete: true,
      confidence_summary: { level: "high", score: 88, requiresReview: false, reasons: [] },
      score_breakdown: { overall: 84 },
      raw_output: {
        e2e: true,
        feedbackItems: [
          {
            issueTitle: "Late first step",
            correctionCue: "Drive the lead knee sooner",
            severity: "medium",
          },
        ],
      },
      analyzed_at: new Date().toISOString(),
    });
    if (gradedAnalysisError) throw new Error(`rep_analyses(graded): ${gradedAnalysisError.message}`);

    // Low-confidence rep routed to the coach.
    const { error: reviewError } = await admin.from("rep_captures").insert({
      id: seeded.reviewRepId,
      session_id: seeded.sessionId,
      athlete_id: accounts.athlete.id,
      movement_id: MOVEMENT_ID,
      camera_angle: "side",
      analysis_status: "needs_review",
      primary_score: 61,
      rep_band: "developing",
      captured_at: new Date(Date.now() - 60_000).toISOString(),
      upload_metadata: { source: "upload", e2e: "history-nav" },
    });
    if (reviewError) throw new Error(`rep_captures(review): ${reviewError.message}`);

    const { error: reviewAnalysisError } = await admin.from("rep_analyses").insert({
      id: randomUUID(),
      rep_capture_id: seeded.reviewRepId,
      session_id: seeded.sessionId,
      athlete_id: accounts.athlete.id,
      movement_id: MOVEMENT_ID,
      status: "needs_review",
      processor: "history-nav-e2e",
      processor_version: "1.0.0",
      primary_score: 61,
      rep_band: "developing",
      next_action: "Coach review required",
      manual_review_required: true,
      published_to_athlete: false,
      confidence_summary: { level: "low", score: 38, requiresReview: true, reasons: ["e2e low"] },
      score_breakdown: { overall: 61 },
      raw_output: { e2e: true, feedbackItems: [] },
      analyzed_at: new Date(Date.now() - 30_000).toISOString(),
    });
    if (reviewAnalysisError) throw new Error(`rep_analyses(review): ${reviewAnalysisError.message}`);

    // Capture with no analysis at all — must never show a score.
    const { error: pendingError } = await admin.from("rep_captures").insert({
      id: seeded.pendingRepId,
      session_id: seeded.sessionId,
      athlete_id: accounts.athlete.id,
      movement_id: MOVEMENT_ID,
      camera_angle: "side",
      analysis_status: "processing",
      captured_at: new Date(Date.now() - 120_000).toISOString(),
      upload_metadata: { source: "upload", e2e: "history-nav" },
    });
    if (pendingError) throw new Error(`rep_captures(pending): ${pendingError.message}`);

    record("bootstrap", "PASS", `athlete/coach fixtures + 3 reps seeded`);
  });

  test.afterAll(async () => {
    if (admin) {
      const repIds = [seeded.gradedRepId, seeded.reviewRepId, seeded.pendingRepId];
      await admin.from("rep_analyses").delete().in("rep_capture_id", repIds);
      await admin.from("rep_captures").delete().in("id", repIds);
      await admin.from("session_scores").delete().eq("session_id", seeded.sessionId);
      await admin.from("sessions").delete().eq("id", seeded.sessionId);
      for (const teamId of [seeded.teamId, seeded.otherTeamId].filter(Boolean)) {
        await admin.from("team_athletes").delete().eq("team_id", teamId);
        await admin.from("team_coaches").delete().eq("team_id", teamId);
        await admin.from("teams").delete().eq("id", teamId);
      }
      for (const account of Object.values(accounts)) {
        if (!account.id) continue;
        await admin.from("athlete_profiles").delete().eq("id", account.id);
        await admin.from("coach_profiles").delete().eq("id", account.id);
        await admin.from("profiles").delete().eq("id", account.id);
        await admin.auth.admin.deleteUser(account.id);
      }
      report.cleanedUp = true;
    }

    const failed = report.steps.some((s) => s.result === "FAIL");
    report.verdict = failed ? "FAIL" : "PASS";
    report.finishedAt = new Date().toISOString();
    await fs.promises.mkdir(path.dirname(resultPath), { recursive: true });
    await fs.promises.writeFile(resultPath, JSON.stringify(report, null, 2), "utf8");
  });

  test("anonymous traffic is denied on history and result links", async ({ page }) => {
    test.skip(!accounts.athlete.id, "bootstrap skipped");
    await blockVercelLiveRedirect(page);

    await page.goto("/app/history");
    await expect(page).toHaveURL(/\/login/);
    expect(page.url()).toContain(`next=${encodeURIComponent("/app/history")}`);
    record("anonymous_history_denied", "PASS", page.url());

    await page.goto(`/app/result/${seeded.gradedRepId}`);
    await expect(page).toHaveURL(/\/login/);
    const body = await page.locator("body").innerText();
    expect(body).not.toMatch(/\b84\b/);
    record("anonymous_result_denied", "PASS", "result link requires sign-in");
  });

  test("athlete history resolves to the progress surface and is truthful", async ({ page }) => {
    test.skip(!accounts.athlete.id, "bootstrap skipped");
    await blockVercelLiveRedirect(page);
    attachDiagnostics(page);

    await login(page, accounts.athlete.email, accounts.athlete.password);
    await expect(page).toHaveURL(/\/app(\?|$|\/)/);
    await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible({
      timeout: 30_000,
    });
    record("athlete_dashboard", "PASS", page.url());

    const response = await page.goto("/app/history");
    await expect(page).toHaveURL(/\/app\/progress/, { timeout: 30_000 });
    const finalStatus = response?.status() ?? 0;
    expect(finalStatus).toBeLessThan(400);
    record(
      "history_route_resolves",
      "PASS",
      `/app/history → ${page.url()} (status ${finalStatus})`
    );

    await expect(page.getByText("Analysis history")).toBeVisible({ timeout: 30_000 });
    record("progress_renders", "PASS", "history surface rendered");

    // Populated: the graded rep shows its real score.
    await expect(page.getByText("84").first()).toBeVisible({ timeout: 30_000 });
    // Coach-review state is surfaced, not hidden.
    await expect(page.getByText(/Needs coach review/i).first()).toBeVisible();
    // The capture with no analysis states that instead of showing a score.
    await expect(page.getByText(/No score/i).first()).toBeVisible();
    const historyText = await page.locator("body").innerText();
    expect(historyText).toMatch(/Processing|No score/);
    record(
      "history_truthful_states",
      "PASS",
      "graded score, coach-review badge, and no-score row all present"
    );

    // Storage internals must not leak into the page.
    const html = await page.content();
    expect(html).not.toMatch(/rep-videos\/|storage\/v1\/object\/(?!public)/);
    record("history_no_storage_paths", "PASS", "no storage object paths in history markup");
  });

  test("direct result link renders and survives refresh", async ({ page }) => {
    test.skip(!accounts.athlete.id, "bootstrap skipped");
    await blockVercelLiveRedirect(page);
    attachDiagnostics(page);

    await login(page, accounts.athlete.email, accounts.athlete.password);
    await page.goto(`/app/result/${seeded.gradedRepId}`);
    await expect(page.getByRole("heading", { name: "Rep Result", exact: true })).toBeVisible({
      timeout: 60_000,
    });
    const url = page.url();

    await page.reload();
    await expect(page.getByRole("heading", { name: "Rep Result", exact: true })).toBeVisible({
      timeout: 30_000,
    });
    expect(page.url()).toBe(url);
    record("result_direct_link", "PASS", url);

    await page.goto("/app/grade");
    await expect(page).toHaveURL(/\/app\/grade/);
    await expect(page.getByLabel("Choose a video file to upload")).toBeAttached({
      timeout: 30_000,
    });
    record("upload_route_renders", "PASS", "grade upload control present");
  });

  test("history works on a mobile viewport", async ({ browser }) => {
    test.skip(!accounts.athlete.id, "bootstrap skipped");
    const context = await browser.newContext({
      baseURL: productionURL,
      viewport: { width: 375, height: 667 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await blockVercelLiveRedirect(page);
    attachDiagnostics(page);

    await login(page, accounts.athlete.email, accounts.athlete.password);
    await page.goto("/app/history");
    await expect(page).toHaveURL(/\/app\/progress/, { timeout: 30_000 });
    await expect(page.getByText("Analysis history")).toBeVisible({ timeout: 30_000 });
    // Bottom tab bar is the route back to the rest of the app.
    await expect(page.getByRole("navigation", { name: "Athlete navigation" })).toBeVisible();
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth).toBeLessThanOrEqual(400);
    record("history_mobile", "PASS", `375px viewport, scrollWidth=${scrollWidth}`);
    await context.close();
  });

  test("repless athlete sees real empty-state guidance", async ({ page }) => {
    test.skip(!accounts.emptyAthlete.id, "bootstrap skipped");
    await blockVercelLiveRedirect(page);
    attachDiagnostics(page);

    await login(page, accounts.emptyAthlete.email, accounts.emptyAthlete.password);
    await page.goto("/app/history");
    await expect(page).toHaveURL(/\/app\/progress/, { timeout: 30_000 });
    await expect(page.getByText(/No reps saved yet/i)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("link", { name: /Open Grade/i })).toBeVisible();
    record("history_empty_state", "PASS", "empty history offers Grade as the next step");
  });

  test("related coach reaches the athlete rep; unrelated coach does not", async ({ page }) => {
    test.skip(!accounts.coach.id, "bootstrap skipped");
    await blockVercelLiveRedirect(page);
    attachDiagnostics(page);

    await login(page, accounts.coach.email, accounts.coach.password);
    await expect(page).toHaveURL(/\/coach/);

    await page.goto("/coach/athletes");
    await expect(page.getByText(/Hist Fixture/i).first()).toBeVisible({ timeout: 60_000 });
    record("coach_roster_visible", "PASS", "related coach sees the authorized athlete");

    await page.goto(`/coach/review/${seeded.reviewRepId}`);
    await expect(
      page.getByRole("button", { name: /approve and publish/i })
    ).toBeVisible({ timeout: 60_000 });
    record("coach_result_access", "PASS", "related coach can open the rep for review");

    await logout(page);
    await login(page, accounts.otherCoach.email, accounts.otherCoach.password);
    await page.goto(`/coach/review/${seeded.reviewRepId}`);
    await page.waitForTimeout(3000);
    const deniedBody = await page.locator("body").innerText();
    const approveVisible = await page
      .getByRole("button", { name: /approve and publish/i })
      .isVisible()
      .catch(() => false);
    const leaksScore = /\b61\b/.test(deniedBody);
    expect(approveVisible).toBe(false);
    expect(leaksScore).toBe(false);
    record(
      "unrelated_coach_denied",
      "PASS",
      "unrelated coach sees no review control and no score"
    );
  });

  test("no console-breaking error and no secret in the delivered page", async ({ page }) => {
    test.skip(!accounts.athlete.id, "bootstrap skipped");
    await blockVercelLiveRedirect(page);
    attachDiagnostics(page);

    await login(page, accounts.athlete.email, accounts.athlete.password);
    for (const route of ["/app", "/app/history", "/app/progress", "/app/grade", "/app/settings"]) {
      await page.goto(route);
      await page.waitForLoadState("domcontentloaded");
      const html = await page.content();
      expect(html).not.toMatch(/service_role/i);
      expect(html).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
    }
    record("no_secret_in_page", "PASS", "no service-role material in delivered markup");

    const breaking = [...report.consoleErrors, ...report.pageErrors].filter(
      (line) =>
        !/favicon|ResizeObserver|Download the React DevTools|x-vercel-protection-bypass|vercel\.live|net::ERR_FAILED|net::ERR_ABORTED|\[pose\]|jsdelivr/i.test(
          line
        )
    );
    record(
      "console_clean",
      breaking.length === 0 ? "PASS" : "FAIL",
      breaking.slice(0, 5).join(" | ") || "no breaking console errors"
    );
    expect(breaking, breaking.slice(0, 5).join(" | ")).toHaveLength(0);

    record(
      "no_server_errors",
      report.serverErrors.length === 0 ? "PASS" : "FAIL",
      report.serverErrors.slice(0, 5).join(" | ") || "no 5xx responses"
    );
    expect(report.serverErrors).toHaveLength(0);
  });
});
