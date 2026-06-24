import { expect, test } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Database } from "@/lib/supabase/database.types";
import {
  getPreviewEnv,
  loadProductionEnvFiles,
  resolveProductionBaseUrl,
} from "./helpers/load-preview-env";
import { assertCanonicalHost, expectCanonicalHost } from "./helpers/canonical-host";
import { blockVercelLiveRedirect } from "./helpers/block-vercel-live-redirect";

const mergedEnv = loadProductionEnvFiles();
const productionURL = resolveProductionBaseUrl(mergedEnv);
const canonicalHost = new URL(productionURL).host;

test.use({ baseURL: productionURL });

const supabaseUrl = getPreviewEnv(mergedEnv, "NEXT_PUBLIC_SUPABASE_URL");
const serviceRoleKey = getPreviewEnv(mergedEnv, "SUPABASE_SERVICE_ROLE_KEY");
const readinessSecret = getPreviewEnv(mergedEnv, "INTERNAL_READINESS_SECRET");
const validVideoPath = path.resolve(process.cwd(), "tmp/e2e-valid-short.mp4");
const resultPath = path.resolve(process.cwd(), "tmp/production-smoke-result.json");

function ensureVideoFixture(): string {
  if (fs.existsSync(validVideoPath) && fs.statSync(validVideoPath).size > 0) {
    return validVideoPath;
  }
  execSync("node scripts/ensure-e2e-video-fixture.mjs", { stdio: "inherit", cwd: process.cwd() });
  if (!fs.existsSync(validVideoPath)) {
    throw new Error(
      "Add a short non-private test video at tmp/e2e-valid-short.mp4 (or run: npm run test:e2e:fixture)."
    );
  }
  return validVideoPath;
}

type StepResult = "PASS" | "FAIL" | "BLOCKED" | "SKIP";
type StepRecord = { step: string; result: StepResult; detail?: string };

const report = {
  productionURL,
  startedAt: new Date().toISOString(),
  steps: [] as StepRecord[],
  consoleErrors: [] as string[],
  pageErrors: [] as string[],
  networkFailures: [] as string[],
  testUser: null as null | { email: string; userId?: string; role?: string },
  repId: null as string | null,
  gameModeAttemptId: null as string | null,
  gameModeRepId: null as string | null,
  crossUserRepId: null as string | null,
  serverLogs: {
    vercelReadiness: null as unknown,
    spotifyProbe: null as unknown,
    launchStatus: null as unknown,
  },
  mobileChecklist: {
    owner: "user",
    status: "PENDING_MANUAL" as "PENDING_MANUAL" | "PASS" | "FAIL",
    instructions: [
      "Login on iPhone Safari or Chrome with the same smoke test account.",
      "Navigate to /app/grade and upload a short clip (<30s).",
      "Confirm upload progress appears, then processing completes to result.",
      "Report pass/fail with screenshot and any error text.",
    ],
  },
  finishedAt: undefined as string | undefined,
  smokeTest: "FAIL" as "PASS" | "FAIL",
  rollbackNeeded: "NO" as "YES" | "NO",
  bugsFound: [] as Array<{ severity: string; title: string; repro: string; impact: string }>,
};

function record(step: string, result: StepResult, detail?: string) {
  report.steps.push({ step, result, detail });
}

function addBug(severity: string, title: string, repro: string, impact: string) {
  report.bugsFound.push({ severity, title, repro, impact });
}

function repIdFromUrl(url: string): string | null {
  const match = /\/app\/(?:processing|result)\/([a-f0-9-]+)/i.exec(url);
  return match?.[1] ?? null;
}

function attemptIdFromUrl(url: string): string | null {
  const match = /\/app\/game-modes\/(?:attempt|result)\/([a-f0-9-]+)/i.exec(url);
  return match?.[1] ?? null;
}

function hasManifest(obj: unknown): boolean {
  return obj != null && typeof obj === "object" && Object.keys(obj as object).length > 0;
}

async function verifyGradeManifestDb(
  admin: SupabaseClient<Database>,
  repId: string
): Promise<{ ok: boolean; detail: string }> {
  const { data, error } = await admin
    .from("rep_captures")
    .select("capture_manifest, capture_tag, capture_quality_score, camera_angle")
    .eq("id", repId)
    .maybeSingle();
  if (error || !data) {
    return { ok: false, detail: error?.message ?? "rep row missing" };
  }
  const manifest = data.capture_manifest as Record<string, unknown>;
  if (!hasManifest(manifest)) {
    return { ok: false, detail: "capture_manifest is empty" };
  }
  if (!data.capture_tag?.trim()) {
    return { ok: false, detail: "capture_tag is null" };
  }
  const checks = [
    manifest.entryPoint === "grade",
    manifest.source === "upload",
    manifest.resultDestination === "grade_result",
    Boolean(manifest.cameraAngle),
  ];
  if (!checks.every(Boolean)) {
    return {
      ok: false,
      detail: `manifest fields mismatch: ${JSON.stringify({
        entryPoint: manifest.entryPoint,
        source: manifest.source,
        resultDestination: manifest.resultDestination,
        cameraAngle: manifest.cameraAngle,
      })}`,
    };
  }
  const qualityNote =
    data.capture_quality_score != null
      ? `quality=${data.capture_quality_score}`
      : "quality=null (upload may skip client quality snapshots)";
  return {
    ok: true,
    detail: `tag=${data.capture_tag}; ${qualityNote}; angle=${String(manifest.cameraAngle)}`,
  };
}

async function verifyGameModeManifestDb(
  admin: SupabaseClient<Database>,
  repId: string,
  attemptId: string
): Promise<{ ok: boolean; detail: string }> {
  const { data: rep, error: repErr } = await admin
    .from("rep_captures")
    .select("capture_manifest, capture_tag, capture_quality_score, challenge_attempt_id")
    .eq("id", repId)
    .maybeSingle();
  if (repErr || !rep) {
    return { ok: false, detail: repErr?.message ?? "rep row missing" };
  }
  const manifest = rep.capture_manifest as Record<string, unknown>;
  if (!hasManifest(manifest)) {
    return { ok: false, detail: "capture_manifest is empty" };
  }
  if (!rep.capture_tag?.trim()) {
    return { ok: false, detail: "capture_tag is null" };
  }
  const tag = rep.capture_tag;
  if (!tag.includes("JUSTLIFT") || !tag.includes("SQUATTEMPO")) {
    return { ok: false, detail: `unexpected capture_tag: ${tag}` };
  }
  if (rep.challenge_attempt_id !== attemptId) {
    return {
      ok: false,
      detail: `challenge_attempt_id=${rep.challenge_attempt_id ?? "null"} expected ${attemptId}`,
    };
  }
  const manifestOk =
    manifest.entryPoint === "game_mode" &&
    manifest.gameModeId === "just-lift" &&
    manifest.challengeId === "just-lift-squat-tempo-control" &&
    manifest.attemptId === attemptId &&
    manifest.resultDestination === "game_result";
  if (!manifestOk) {
    return { ok: false, detail: `manifest game fields: ${JSON.stringify(manifest)}` };
  }

  const { data: attempt, error: attErr } = await admin
    .from("challenge_attempts")
    .select("rep_capture_id, confidence, raw_output")
    .eq("id", attemptId)
    .maybeSingle();
  if (attErr || !attempt) {
    return { ok: false, detail: attErr?.message ?? "challenge_attempt missing" };
  }
  if (attempt.rep_capture_id !== repId) {
    return {
      ok: false,
      detail: `attempt.rep_capture_id=${attempt.rep_capture_id ?? "null"}`,
    };
  }
  return { ok: true, detail: `tag=${tag}; attempt linked` };
}

async function uploadClipOnGradePage(page: import("@playwright/test").Page) {
  const fileInput = page.getByLabel("Choose a video file to upload");
  if (await fileInput.isVisible().catch(() => false)) {
    await fileInput.setInputFiles(validVideoPath);
  } else {
    const uploadInstead = page.getByTestId("capture-upload-instead");
    if (await uploadInstead.isVisible().catch(() => false)) {
      await uploadInstead.click();
    }
    await page.getByLabel("Choose a video file to upload").setInputFiles(validVideoPath);
  }
  const submitAnyway = page.getByRole("button", { name: /submit anyway/i });
  if (await submitAnyway.isVisible().catch(() => false)) {
    await submitAnyway.click();
  }
}

async function waitForPipelineNavigation(page: import("@playwright/test").Page) {
  await expect
    .poll(
      async () => {
        assertCanonicalHost(page.url(), productionURL, "pipeline navigation");
        return /\/app\/(?:processing|result|game-modes\/result)\/[a-f0-9-]+/i.test(page.url());
      },
      { timeout: 120_000, message: "pipeline navigation on canonical host" }
    )
    .toBe(true);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function bootstrapAthleteUserForSmoke(
  admin: SupabaseClient<Database>,
  email: string,
  password: string,
  firstName: string,
  lastName: string
) {
  const fullName = `${firstName} ${lastName}`.trim();
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role: "athlete" },
    user_metadata: {
      role: "athlete",
      full_name: fullName,
      first_name: firstName,
      last_name: lastName,
    },
  });
  if (createError || !created.user?.id) {
    throw new Error(`createUser failed: ${createError?.message ?? "missing user id"}`);
  }

  const userId = created.user.id;
  const { error: profileError } = await admin.from("profiles").upsert(
    {
      id: userId,
      role: "athlete",
      email,
      full_name: fullName,
      onboarding_completed: false,
    },
    { onConflict: "id" }
  );
  if (profileError) {
    throw new Error(`profiles upsert failed: ${profileError.message}`);
  }

  const { error: athleteProfileError } = await admin.from("athlete_profiles").upsert(
    {
      id: userId,
      display_name: fullName,
      first_name: firstName,
      last_name: lastName,
    },
    { onConflict: "id" }
  );
  if (athleteProfileError) {
    throw new Error(`athlete_profiles upsert failed: ${athleteProfileError.message}`);
  }

  return userId;
}

async function pollRep(
  admin: SupabaseClient<Database>,
  repId: string,
  timeoutMs = 240_000
) {
  const statuses: string[] = [];
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const { data, error } = await admin
      .from("rep_captures")
      .select("id,analysis_status,upload_error,primary_score,rep_band,athlete_id")
      .eq("id", repId)
      .maybeSingle();
    if (error) throw error;
    if (data) {
      if (!statuses.includes(data.analysis_status)) statuses.push(data.analysis_status);
      if (
        ["graded", "failed", "grading_failed", "completed", "published", "needs_review"].includes(
          data.analysis_status
        )
      ) {
        return { row: data, statuses };
      }
    }
    await sleep(1000);
  }
  throw new Error(`Timed out polling rep ${repId}`);
}

async function findForeignRepId(
  admin: SupabaseClient<Database>,
  excludeAthleteId: string
): Promise<string | null> {
  const { data, error } = await admin
    .from("rep_captures")
    .select("id,athlete_id")
    .neq("athlete_id", excludeAthleteId)
    .not("video_path", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data?.id ?? null;
}

function finalizeReport() {
  const criticalSteps = [
    "preflight_health",
    "non_admin_account",
    "sign_in",
    "canonical_host_after_sign_in",
    "upload_progress",
    "processing_starts",
    "grading_completes",
    "grade_manifest_db",
    "result_displays",
    "refresh_preserves_state",
    "game_mode_manifest_db",
    "cross_user_access_denied",
  ];
  const criticalFailed = criticalSteps.some((step) => {
    const row = report.steps.find((s) => s.step === step);
    return !row || row.result === "FAIL";
  });
  report.smokeTest = criticalFailed ? "FAIL" : "PASS";

  const hasCriticalBug = report.bugsFound.some((b) =>
    ["critical", "high", "security"].includes(b.severity.toLowerCase())
  );
  const coreBlocked = report.steps.some(
    (s) =>
      ["upload_progress", "grading_completes", "cross_user_access_denied"].includes(s.step) &&
      s.result === "FAIL"
  );
  report.rollbackNeeded = hasCriticalBug || coreBlocked ? "YES" : "NO";
}

/** True when foreign rep page shows safe denial — not scored rep content. */
async function isForeignRepAccessDenied(page: import("@playwright/test").Page): Promise<boolean> {
  const notFoundVisible = await page
    .getByRole("heading", { name: "Result missing.", exact: true })
    .isVisible()
    .catch(() => false);
  if (notFoundVisible) return true;

  const deniedCopy = /doesn't belong to your account|couldn't be found|access denied|unavailable/i.test(
    await page.content()
  );
  if (deniedCopy) return true;

  const sensitiveVisible =
    (await page.locator("[data-testid='rep-overall-score'], .score-chip, video").first().isVisible().catch(() => false)) ||
    (await page.getByText(/\b\d{1,3}\/100\b/).first().isVisible().catch(() => false)) ||
    (await page.getByText(/primary fault|weakest metrics|coach review/i).first().isVisible().catch(() => false));

  return !sensitiveVisible;
}

test.describe("@production-smoke real production athlete flow", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeAll(async () => {
    try {
      const res = await fetch(`${productionURL}/api/health`);
      const json = await res.json().catch(() => null);
      record(
        "preflight_health",
        res.ok && json?.status === "ok" ? "PASS" : "FAIL",
        `status=${res.status}; appVersion=${json?.appVersion ?? "unknown"}`
      );
    } catch (err) {
      record("preflight_health", "FAIL", err instanceof Error ? err.message : String(err));
    }

    try {
      const res = await fetch(`${productionURL}/api/launch/status`);
      const json = await res.json().catch(() => null);
      report.serverLogs.launchStatus = json;
      const demoOff = json?.deployment?.demoMode === false;
      record(
        "preflight_demo_mode",
        demoOff ? "PASS" : "FAIL",
        demoOff ? "demoMode=false" : `demoMode=${json?.deployment?.demoMode}`
      );
    } catch (err) {
      record("preflight_demo_mode", "FAIL", err instanceof Error ? err.message : String(err));
    }

    if (readinessSecret) {
      try {
        const res = await fetch(`${productionURL}/api/internal/readiness`, {
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${readinessSecret}`,
          },
        });
        const json = await res.json().catch(() => null);
        report.serverLogs.vercelReadiness = { status: res.status, body: json };
        record("server_logs_readiness", res.ok ? "PASS" : "FAIL", `status=${res.status}`);
      } catch (err) {
        record("server_logs_readiness", "FAIL", err instanceof Error ? err.message : String(err));
      }

      try {
        const res = await fetch(`${productionURL}/api/internal/spotify-probe`, {
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${readinessSecret}`,
          },
        });
        const json = await res.json().catch(() => null);
        report.serverLogs.spotifyProbe = { status: res.status, body: json };
        record(
          "server_logs_spotify_probe",
          res.ok && json?.success === true ? "PASS" : "FAIL",
          `status=${res.status}; success=${json?.success}`
        );
      } catch (err) {
        record(
          "server_logs_spotify_probe",
          "FAIL",
          err instanceof Error ? err.message : String(err)
        );
      }
    } else {
      record("server_logs_readiness", "BLOCKED", "INTERNAL_READINESS_SECRET missing");
      record("server_logs_spotify_probe", "BLOCKED", "INTERNAL_READINESS_SECRET missing");
    }
  });

  test.afterAll(async () => {
    finalizeReport();
    report.finishedAt = new Date().toISOString();
    await fs.promises.mkdir(path.dirname(resultPath), { recursive: true });
    await fs.promises.writeFile(resultPath, JSON.stringify(report, null, 2), "utf8");
  });

  test("full production smoke checklist", async ({ page }) => {
    test.setTimeout(12 * 60_000);

    await blockVercelLiveRedirect(page);

    page.on("console", (msg) => {
      if (msg.type() === "error") report.consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => report.pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 500) {
        report.networkFailures.push(`${res.status()} ${res.url()}`);
      }
    });

    if (!fs.existsSync(validVideoPath)) {
      try {
        ensureVideoFixture();
      } catch (err) {
        record(
          "upload_progress",
          "BLOCKED",
          err instanceof Error ? err.message : `Missing fixture ${validVideoPath}`
        );
        test.skip(true, "Missing video fixture.");
      }
    }

    if (!supabaseUrl || !serviceRoleKey) {
      record("sign_in", "BLOCKED", "Supabase service role env missing.");
      test.skip(true, "Missing Supabase credentials.");
    }

    const admin = createClient<Database>(supabaseUrl!, serviceRoleKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const seed = Date.now();
    const email = `prod.smoke.${seed}@example.com`;
    const password = `VantaProd!${String(seed).slice(-6)}`;
    let userId: string;

    try {
      userId = await bootstrapAthleteUserForSmoke(admin, email, password, "Prod", "Smoke");
      report.testUser = { email, userId, role: "athlete" };
      const { data: userRow } = await admin.auth.admin.getUserById(userId);
      const role = userRow.user?.app_metadata?.role;
      const isAdmin = role === "admin" || role === "coach";
      record(
        "non_admin_account",
        !isAdmin ? "PASS" : "FAIL",
        `app_metadata.role=${role ?? "unknown"}`
      );
    } catch (err) {
      record("non_admin_account", "FAIL", err instanceof Error ? err.message : String(err));
      throw err;
    }

    try {
      await page.goto("/login", { waitUntil: "domcontentloaded" });
      await expect
        .poll(() => new URL(page.url()).host, {
          timeout: 15_000,
          message: "login page should stay on canonical host",
        })
        .toBe(canonicalHost);
      await expectCanonicalHost(page, productionURL, "login page");
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: /sign in/i }).click();
      await page.waitForURL(/\/app/, { timeout: 45_000 });
      await expectCanonicalHost(page, productionURL, "after sign-in");
      record("sign_in", "PASS", "Logged in as seeded athlete.");
      record("canonical_host_after_sign_in", "PASS", canonicalHost);
    } catch (err) {
      record("sign_in", "FAIL", err instanceof Error ? err.message : String(err));
      record("canonical_host_after_sign_in", "FAIL", err instanceof Error ? err.message : String(err));
      addBug(
        "critical",
        "Athlete login failed on production",
        "Seed athlete via service role, login at /login",
        "Blocks all athlete flows"
      );
      throw err;
    }

    let repId: string | null = null;
    let sawProgress = false;
    let sawPipelineStart = false;

    try {
      await page.goto("/app/grade");
      await expectCanonicalHost(page, productionURL, "grade page");
      await uploadClipOnGradePage(page);

      await expect
        .poll(
          async () => {
            assertCanonicalHost(page.url(), productionURL, "upload pipeline");
            const onPipelineRoute = /\/app\/(?:processing|result)\/[a-f0-9-]+/i.test(page.url());
            if (onPipelineRoute) sawPipelineStart = true;

            const progressText = await page
              .getByText(/Uploading \d+%|Uploading video|Starting analysis on the server|Checking clip/i)
              .isVisible()
              .catch(() => false);
            if (progressText) sawProgress = true;

            return sawProgress || sawPipelineStart;
          },
          { timeout: 120_000, message: "upload feedback or pipeline navigation on canonical host" }
        )
        .toBe(true);

      record(
        "upload_progress",
        "PASS",
        sawProgress
          ? "Upload progress UI appeared."
          : "Upload skipped visible progress but pipeline navigation started."
      );

      if (!sawPipelineStart) {
        await waitForPipelineNavigation(page);
        sawPipelineStart = true;
      }
      assertCanonicalHost(page.url(), productionURL, "processing start");
      repId = repIdFromUrl(page.url());
      report.repId = repId;
      record(
        "processing_starts",
        repId ? "PASS" : "FAIL",
        repId ? page.url() : "Missing rep id after upload"
      );
    } catch (err) {
      record(
        "upload_progress",
        sawProgress || sawPipelineStart ? "PASS" : "FAIL",
        err instanceof Error ? err.message : String(err)
      );
      record("processing_starts", "FAIL", err instanceof Error ? err.message : String(err));
      if (!sawProgress && !sawPipelineStart) {
        addBug(
          "critical",
          "Upload pipeline did not reach processing",
          "Login athlete, upload short mp4 at /app/grade",
          "Core product loop blocked"
        );
      }
    }

    if (repId) {
      try {
        const polled = await pollRep(admin, repId);
        const ok = ["graded", "completed", "published", "needs_review"].includes(
          polled.row.analysis_status
        );
        record(
          "grading_completes",
          ok ? "PASS" : "FAIL",
          `status=${polled.row.analysis_status}; seen=${polled.statuses.join("→")}`
        );
        if (ok) {
          const manifestCheck = await verifyGradeManifestDb(admin, repId);
          record(
            "grade_manifest_db",
            manifestCheck.ok ? "PASS" : "FAIL",
            manifestCheck.detail
          );
          if (!manifestCheck.ok) {
            addBug(
              "critical",
              "Grade capture manifest not persisted",
              `Inspect rep_captures ${repId} after upload on ${canonicalHost}`,
              manifestCheck.detail
            );
          }
        } else {
          record("grade_manifest_db", "FAIL", "grading did not complete");
        }
        if (!ok) {
          addBug(
            "high",
            "Grading did not complete",
            `Upload rep ${repId} and poll rep_captures`,
            `Terminal status=${polled.row.analysis_status}`
          );
        }
      } catch (err) {
        record("grading_completes", "FAIL", err instanceof Error ? err.message : String(err));
      }
    }

    try {
      if (repId) {
        await page.goto(`/app/result/${repId}`);
      }
      await page.waitForURL(/\/app\/result\/[a-f0-9-]+/, { timeout: 180_000 });
      await expectCanonicalHost(page, productionURL, "result page");
      await expect(page.getByRole("heading", { name: "Rep Result", exact: true })).toBeVisible();
      record("result_displays", "PASS", page.url());
    } catch (err) {
      record("result_displays", "FAIL", err instanceof Error ? err.message : String(err));
      addBug(
        "high",
        "Result page did not render",
        "Complete upload and open /app/result/{repId}",
        "Athlete cannot view graded rep"
      );
    }

    try {
      const resultUrl = page.url();
      await page.reload();
      await expect(page.getByRole("heading", { name: "Rep Result", exact: true })).toBeVisible({
        timeout: 20_000,
      });
      expect(page.url()).toBe(resultUrl);
      record("refresh_preserves_state", "PASS");
    } catch (err) {
      record("refresh_preserves_state", "FAIL", err instanceof Error ? err.message : String(err));
    }

    let gameModeAttemptId: string | null = null;
    let gameModeRepId: string | null = null;

    try {
      await page.goto("/app/game-modes");
      await expectCanonicalHost(page, productionURL, "game modes hub");
      if (!page.url().includes("/app/game-modes")) {
        record("game_mode_upload", "BLOCKED", "Game modes disabled (redirected away).");
        record("game_mode_manifest_db", "SKIP", "Game modes not enabled.");
      } else {
        await page.goto("/app/game-modes/just-lift/just-lift-squat-tempo-control");
        await expectCanonicalHost(page, productionURL, "squat challenge");
        await page.getByRole("button", { name: /start attempt/i }).click();
        await page.waitForURL(/\/app\/game-modes\/attempt\/[a-f0-9-]+/, { timeout: 30_000 });
        gameModeAttemptId = attemptIdFromUrl(page.url());
        report.gameModeAttemptId = gameModeAttemptId;
        await expectCanonicalHost(page, productionURL, "game attempt");

        await page.getByRole("link", { name: /launch capture/i }).click();
        await page.waitForURL(/\/app\/grade/, { timeout: 30_000 });
        await expectCanonicalHost(page, productionURL, "game capture grade");
        await uploadClipOnGradePage(page);
        await waitForPipelineNavigation(page);

        gameModeRepId = repIdFromUrl(page.url());
        if (!gameModeRepId && gameModeAttemptId) {
          await page.waitForURL(/\/app\/game-modes\/result\/[a-f0-9-]+/, { timeout: 240_000 }).catch(() => null);
          gameModeAttemptId = attemptIdFromUrl(page.url()) ?? gameModeAttemptId;
        }
        if (!gameModeRepId) {
          await page.waitForURL(/\/app\/(?:processing|result)\/[a-f0-9-]+/, { timeout: 240_000 });
          gameModeRepId = repIdFromUrl(page.url());
        }
        report.gameModeRepId = gameModeRepId;

        if (gameModeRepId) {
          await pollRep(admin, gameModeRepId);
        }
        await page.waitForURL(/\/app\/game-modes\/result\/[a-f0-9-]+/, { timeout: 240_000 }).catch(() => null);
        await expectCanonicalHost(page, productionURL, "game mode result");
        gameModeAttemptId = attemptIdFromUrl(page.url()) ?? gameModeAttemptId;
        report.gameModeAttemptId = gameModeAttemptId;

        record(
          "game_mode_upload",
          gameModeAttemptId ? "PASS" : "FAIL",
          gameModeAttemptId ? page.url() : "Missing attempt id"
        );

        if (gameModeRepId && gameModeAttemptId) {
          const gameManifest = await verifyGameModeManifestDb(
            admin,
            gameModeRepId,
            gameModeAttemptId
          );
          record(
            "game_mode_manifest_db",
            gameManifest.ok ? "PASS" : "FAIL",
            gameManifest.detail
          );
          if (!gameManifest.ok) {
            addBug(
              "critical",
              "Game mode capture manifest not persisted",
              `Inspect rep ${gameModeRepId} attempt ${gameModeAttemptId}`,
              gameManifest.detail
            );
          }
        } else {
          record("game_mode_manifest_db", "FAIL", "Missing rep or attempt id after game upload");
        }
      }
    } catch (err) {
      record("game_mode_upload", "FAIL", err instanceof Error ? err.message : String(err));
      record(
        "game_mode_manifest_db",
        "FAIL",
        err instanceof Error ? err.message : String(err)
      );
    }

    try {
      const foreignRepId = await findForeignRepId(admin, userId);
      report.crossUserRepId = foreignRepId;
      if (!foreignRepId) {
        record("cross_user_access_denied", "SKIP", "No foreign rep found to test.");
      } else {
        await page.goto(`/app/result/${foreignRepId}`);
        await page.waitForTimeout(2000);
        const denied = await isForeignRepAccessDenied(page);
        record(
          "cross_user_access_denied",
          denied ? "PASS" : "FAIL",
          denied ? `Blocked foreign rep ${foreignRepId}` : `Foreign rep sensitive content may be visible`
        );
        if (!denied) {
          addBug(
            "security",
            "Cross-athlete rep access not denied",
            `Login as athlete A, open /app/result/${foreignRepId}`,
            "Potential data leak across athletes"
          );
        }
      }
    } catch (err) {
      record("cross_user_access_denied", "FAIL", err instanceof Error ? err.message : String(err));
    }

    const spotifyQueries = ["workout", "eye of the tiger", "classical piano"];
    let bpmAvailable = false;
    let bpmUnavailable = false;

    try {
      await page.goto("/app/metronome", { waitUntil: "domcontentloaded" });
      await page.waitForURL(/\/app\/metronome/, { timeout: 15_000 }).catch(() => null);
      if (!/\/app\/metronome/.test(page.url())) {
        record("spotify_search_3", "BLOCKED", "Metronome route unavailable (redirected away).");
        record("spotify_bpm_available", "BLOCKED");
        record("spotify_bpm_manual_fallback", "BLOCKED");
        record("lift_to_beat_timing", "BLOCKED");
      } else {
        for (let i = 0; i < spotifyQueries.length; i++) {
          const q = spotifyQueries[i];
          await page.getByLabel("Search tracks").first().fill(q);
          await page.getByRole("button", { name: "Search" }).first().click();
          await page.waitForTimeout(1500);
          const hasAnyResult = await page
            .getByText(/BPM unavailable|Import selected|Spotify import is not connected|\d+\s*BPM/i)
            .first()
            .isVisible()
            .catch(() => false);
          record(
            `spotify_search_${i + 1}`,
            hasAnyResult ? "PASS" : "FAIL",
            `query="${q}"`
          );
        }
        record("spotify_search_3", "PASS", `Ran ${spotifyQueries.length} searches.`);

        await page.getByLabel("Search tracks").first().fill("workout");
        await page.getByRole("button", { name: "Search" }).first().click();
        await page.waitForTimeout(2500);

        const bpmRow = page.getByText(/\d+\s*BPM/).first();
        if (await bpmRow.isVisible().catch(() => false)) {
          bpmAvailable = true;
          await bpmRow.click();
          const importBtn = page.getByRole("button", { name: "Import selected to Music Bank" });
          if (await importBtn.isVisible().catch(() => false)) {
            const importEnabled = await importBtn.isEnabled({ timeout: 5_000 }).catch(() => false);
            if (importEnabled) {
              await importBtn.click({ timeout: 5_000 });
              await page.waitForTimeout(1500);
              record("spotify_bpm_available", "PASS", "Selected track with BPM.");
            } else {
              record(
                "spotify_bpm_available",
                "BLOCKED",
                "Track selected but Import selected to Music Bank stayed disabled."
              );
            }
          } else {
            record("spotify_bpm_available", "PASS", "Selected track with BPM.");
          }
        } else {
          record("spotify_bpm_available", "FAIL", "No BPM-bearing search result.");
        }

        await page.getByLabel("Search tracks").first().fill("ambient drone experimental");
        await page.getByRole("button", { name: "Search" }).first().click();
        await page.waitForTimeout(2500);
        const unavailableRow = page.getByText(/BPM unavailable/i).first();
        if (await unavailableRow.isVisible().catch(() => false)) {
          bpmUnavailable = true;
          await unavailableRow.click();
          await page.getByLabel(/BPM \(auto-filled when available/i).fill("72");
          record("spotify_bpm_manual_fallback", "PASS", "Manual BPM override entered.");
        } else {
          const fallbackInput = page.getByLabel(/BPM \(auto-filled when available/i);
          await fallbackInput.fill("72");
          record(
            "spotify_bpm_manual_fallback",
            "PASS",
            "Manual BPM field available (no explicit unavailable row)."
          );
          bpmUnavailable = true;
        }

        const useBpmButton = page.getByRole("button", { name: "Use BPM for Metronome" });
        if (await useBpmButton.isEnabled().catch(() => false)) {
          await useBpmButton.click();
          const startBtn = page.getByRole("button", { name: /^Start$/i });
          if (await startBtn.isVisible().catch(() => false)) {
            await startBtn.click();
            await page.waitForTimeout(1200);
            const beatCounter = page.getByText(/Beat \d+/i);
            const beatVisible = await beatCounter.isVisible().catch(() => false);
            record(
              "lift_to_beat_timing",
              beatVisible ? "PASS" : "FAIL",
              beatVisible ? "Beat counter advanced after Start." : "Beat counter not observed."
            );
          } else {
            record("lift_to_beat_timing", "FAIL", "Start button not found on metronome.");
          }
        } else {
          record("lift_to_beat_timing", "FAIL", "Use BPM for Metronome unavailable.");
        }
      }
    } catch (err) {
      record("spotify_search_3", "FAIL", err instanceof Error ? err.message : String(err));
      if (!bpmAvailable) record("spotify_bpm_available", "FAIL", String(err));
      if (!bpmUnavailable) record("spotify_bpm_manual_fallback", "FAIL", String(err));
      record("lift_to_beat_timing", "FAIL", err instanceof Error ? err.message : String(err));
    }

    const appConsoleErrors = report.consoleErrors.filter(
      (line) =>
        !/favicon|ResizeObserver|Download the React DevTools|x-vercel-protection-bypass|jsdelivr\.net.*CORS|Failed to load resource: net::ERR_FAILED|\[pose\]/i.test(
          line
        )
    );
    record(
      "browser_console_checked",
      appConsoleErrors.length === 0 ? "PASS" : "FAIL",
      appConsoleErrors.slice(0, 8).join(" | ") || "No app console errors."
    );
    if (appConsoleErrors.length > 0) {
      addBug(
        "medium",
        "Browser console errors during smoke",
        "Run production smoke in DevTools console",
        appConsoleErrors.slice(0, 3).join("; ")
      );
    }

    record(
      "mobile_upload_iphone",
      "BLOCKED",
      "PENDING_MANUAL — user-run iPhone Safari/Chrome checklist (see report.mobileChecklist)."
    );
  });
});
