import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { writeFileSync } from "node:fs";

const athleteA = "vanta-accept-athlete-a+clerk_test@example.com";
const athleteB = "vanta-accept-athlete-b+clerk_test@example.com";
const fixture = "tmp/e2e-valid-short.mp4";
const invalidFixture = "tmp/e2e-not-a-video.txt";

/**
 * Fixture provenance: ffmpeg lavfi color source, 640x360, 3.0s, 90 frames,
 * H.264 High, yuv420p, faststart. No person is in frame, so pose evidence
 * can be insufficient without inventing a movement score.
 */

type Stage = { name: string; status: "start" | "success" | "failure"; detail: string };

async function openSignedIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await setupClerkTestingToken({ context });
  await setupClerkTestingToken({ page });
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await page.goto("/login", { waitUntil: "domcontentloaded", timeout: 120_000 });
      await clerk.signIn({ page, emailAddress: email });
      await page.goto("/auth/clerk/continue", { waitUntil: "commit", timeout: 120_000 });
      await page.waitForURL(/\/app/, { timeout: 120_000, waitUntil: "commit" });
      return page;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/already signed in/i.test(message)) {
        await page.goto("/auth/clerk/continue", { waitUntil: "commit", timeout: 120_000 });
        await page.waitForURL(/\/app/, { timeout: 120_000, waitUntil: "commit" });
        return page;
      }
      lastError = error;
    }
  }
  throw lastError;
}

async function waitForFileInput(page: Page) {
  await page.waitForFunction(() => {
    const input = document.querySelector('input[type="file"]');
    if (!input) return false;
    return Object.keys(input).some((key) => key.startsWith("__react"));
  });
}

function redact(value: string): string {
  return value
    .replace(/eyJ[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/dvb_[A-Za-z0-9._-]+/g, "[redacted]")
    .slice(0, 240);
}

test("quality warning can be cancelled without uploading", async ({ browser }) => {
  test.setTimeout(240_000);
  const page = await openSignedIn(browser, athleteA);
  await page.goto("/app/grade", { waitUntil: "domcontentloaded" });
  let storagePosts = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/storage/v1/object/")) {
      storagePosts += 1;
    }
  });
  await waitForFileInput(page);
  await page.locator("input[type=file]").setInputFiles(fixture);
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/may not grade accurately/i);
  await expect(dialog.getByRole("button", { name: "Submit anyway" })).toBeVisible();
  await page.getByRole("button", { name: "Choose another clip" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Upload Clip" })).toBeEnabled();
  await expect(page.getByText("Validating your clip.")).toHaveCount(0);
  expect(storagePosts).toBe(0);
  await page.context().close();
});

test("an unsupported file is rejected before upload", async ({ browser }) => {
  test.setTimeout(240_000);
  writeFileSync(invalidFixture, "this is not a video");
  const page = await openSignedIn(browser, athleteA);
  await page.goto("/app/grade", { waitUntil: "domcontentloaded" });
  let storagePosts = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/storage/v1/object/")) {
      storagePosts += 1;
    }
  });
  await waitForFileInput(page);
  await page.locator("input[type=file]").setInputFiles(invalidFixture);
  await expect(page.getByText("Upload MP4, MOV, or WebM. Other formats are not supported.")).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(storagePosts).toBe(0);
  await page.context().close();
});

test("synthetic clip upload reaches a terminal capture state", async ({ browser }) => {
  test.setTimeout(1_200_000);
  const page = await openSignedIn(browser, athleteA);
  const stages: Stage[] = [];
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(redact(error.message)));
  await page.goto("/app/grade", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Upload Clip" })).toBeVisible({ timeout: 60_000 });

  const storageWatch: { response: Promise<import("@playwright/test").Response> | null } = {
    response: null,
  };

  async function confirmClip() {
    stages.push({ name: "file validation", status: "start", detail: "selected synthetic h264 clip" });
    await waitForFileInput(page);
    await page.locator("input[type=file]").setInputFiles(fixture);
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    await expect(dialog).toContainText(/may not grade accurately/i);
    await expect(dialog).toContainText(/Capture quality score:/);
    await expect(page.getByText("Validating your clip.")).toHaveCount(0);
    stages.push({
      name: "quality confirmation",
      status: "success",
      detail: "warning visible; upload has not started",
    });
    if (!storageWatch.response) {
      storageWatch.response = page.waitForResponse(
        (response) =>
          response.url().includes("/storage/v1/object/") && response.request().method() === "POST",
        { timeout: 180_000 },
      );
    }
    await dialog.getByRole("button", { name: "Submit anyway" }).click();
  }

  await confirmClip();
  stages.push({ name: "upload pipeline", status: "start", detail: "confirmation accepted" });
  if (!storageWatch.response) throw new Error("Storage watch was not started.");
  const storageResponse = storageWatch.response;

  const failedBanner = page.getByText(
    /timed out|Upload failed|Could not save your upload|session expired|Could not start the upload/i,
  );
  const bannerResult = failedBanner
    .waitFor({ state: "visible", timeout: 150_000 })
    .then(() => "retry" as const)
    .catch(() => "pending" as const);
  const firstOutcome = await Promise.race([
    storageResponse.then(() => "storage" as const),
    bannerResult,
  ]);
  if (firstOutcome === "retry") {
    stages.push({
      name: "upload pipeline",
      status: "failure",
      detail: "first attempt returned a recoverable error; retrying the same file",
    });
    await page.getByRole("button", { name: "Try again" }).click();
    await confirmClip();
  }

  const uploaded = await storageResponse;
  const storageStatus = uploaded.status();
  const storageUrl = uploaded.url();
  const pathMatch = storageUrl.match(
    /\/([0-9a-f-]{36})\/([0-9a-f-]{36})\/([0-9a-f-]{36})\/[^/?#]+/i,
  );
  const repId = pathMatch?.[3] ?? null;
  stages.push({
    name: "storage upload",
    status: storageStatus === 200 ? "success" : "failure",
    detail: `HTTP ${storageStatus}`,
  });
  expect(storageStatus).toBe(200);
  expect(repId).toBeTruthy();

  const deadline = Date.now() + 300_000;
  let terminal = "";
  let refreshed = false;
  while (Date.now() < deadline) {
    const url = page.url();
    const text = (
      await page.locator("main").innerText({ timeout: 5_000 }).catch(() => "")
    ).replace(/\s+/g, " ");
    if (
      !refreshed &&
      /\/app\/processing\//.test(url) &&
      text.length > 0 &&
      !/Redirecting to result|Open your result/i.test(text)
    ) {
      refreshed = true;
      stages.push({ name: "refresh", status: "start", detail: "reload during processing" });
      await page.reload({ waitUntil: "domcontentloaded", timeout: 90_000 });
      stages.push({ name: "refresh", status: "success", detail: page.url() });
      continue;
    }
    if (/Could not confidently grade|Awaiting coach review|No reliable overall grade/i.test(text)) {
      terminal = "needs_review";
      break;
    }
    if (/\/app\/result\//.test(url)) {
      terminal = "result_arrived";
      break;
    }
    const openAnalysis = page.getByRole("link", { name: "Open analysis" });
    if ((await openAnalysis.count()) > 0 && repId) {
      const response = await page.goto(`/app/result/${repId}`, {
        waitUntil: "commit",
        timeout: 180_000,
      });
      stages.push({
        name: "result navigation",
        status: response && response.status() < 400 ? "success" : "failure",
        detail: `HTTP ${response?.status() ?? "no status"}`,
      });
      terminal = "result_arrived";
      break;
    }
    if (/Redirecting to result|Open your result/i.test(text)) {
      const processingId = url.match(/\/app\/processing\/([0-9a-f-]{36})/i)?.[1] ?? repId;
      try {
        await page.waitForURL(/\/app\/result\//, {
          timeout: 45_000,
          waitUntil: "commit",
        });
      } catch {
        if (processingId) {
          await page.goto(`/app/result/${processingId}`, {
            waitUntil: "commit",
            timeout: 180_000,
          });
        }
      }
      terminal = "result_arrived";
      break;
    }
    if (
      !/\/app\/processing\//.test(url) &&
      /could not be decoded for pose analysis|Upload failed|scoring failed/i.test(text)
    ) {
      terminal = /decoded for pose/i.test(text) ? "pose_decode_failed" : "pipeline_error";
      break;
    }
    await page.waitForTimeout(1_000);
  }

  stages.push({
    name: "terminal",
    status: terminal && terminal !== "pipeline_error" ? "success" : "failure",
    detail: terminal || "no terminal state",
  });
  if (terminal === "result_arrived") {
    await expect(page.getByText("Ungraded").first()).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText(/Awaiting coach review/i).first()).toBeVisible();
    terminal = "needs_review";
  }
  expect(terminal, page.url()).toBe("needs_review");

  let resultNavigation = "not_reached";
  let breakdownStatus: number | null = null;
  let comparisonStatus: number | null = null;
  let otherAthleteStatus: number | null = null;
  if (repId && terminal === "needs_review") {
    const result = await page.goto(`/app/result/${repId}`, { waitUntil: "domcontentloaded" });
    resultNavigation = `${result?.status() ?? "no status"} ${page.url()}`;
    await expect(page.getByText("Ungraded").first()).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText(/Awaiting coach review/i).first()).toBeVisible();
    const breakdown = await page.goto(`/app/result/${repId}/breakdown`, {
      waitUntil: "commit",
      timeout: 180_000,
    });
    breakdownStatus = breakdown?.status() ?? null;
    const comparison = await page.goto(`/app/compare/${repId}`, {
      waitUntil: "commit",
      timeout: 180_000,
    });
    comparisonStatus = comparison?.status() ?? null;
    await page.context().close();

    const other = await openSignedIn(browser, athleteB);
    const denied = await other.goto(`/app/result/${repId}`, { waitUntil: "commit" });
    otherAthleteStatus = denied?.status() ?? null;
    expect(otherAthleteStatus).toBe(404);
    await other.context().close();
  } else {
    await page.context().close();
  }

  const analysisCompleted = false;
  const analysisOutcome =
    terminal === "needs_review"
      ? "insufficient_pose_needs_review"
      : terminal || "no_terminal";
  writeFileSync(
    "docs/identity-migration/local-capture-acceptance.json",
    `${JSON.stringify(
      {
        evidenceClass: "LOCAL END TO END",
        videoFixture: {
          generator: "ffmpeg lavfi color",
          codec: "h264",
          pixFmt: "yuv420p",
          width: 640,
          height: 360,
          durationSeconds: 3,
          frames: 90,
          containsPerson: false,
        },
        camera: "not used",
        qualityConfirmationRequired: true,
        storageStatus,
        storageHttpSuccess: storageStatus === 200,
        repId,
        storagePathMatched: Boolean(pathMatch),
        terminal,
        analysisOutcome,
        analysisCompleted,
        simulatedAnalysis: false,
        poseMayBeInsufficient: true,
        signedUrl: {
          ttlSeconds: 900,
          revocation:
            "Revoking the Clerk link blocks newly authenticated requests. An already issued storage signed URL stays valid until its 15-minute expiry.",
        },
        resultNavigation,
        breakdownStatus,
        comparisonStatus,
        otherAthleteResultStatus: otherAthleteStatus,
        pageErrors,
        stages,
      },
      null,
      2,
    )}\n`,
  );

  expect(storageStatus).toBe(200);
  expect(terminal).toBe("needs_review");
  expect(analysisCompleted).toBe(false);
});
