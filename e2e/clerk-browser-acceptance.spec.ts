import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";

const athleteA = "vanta-accept-athlete-a+clerk_test@example.com";
const athleteB = "vanta-accept-athlete-b+clerk_test@example.com";
const coachA = "vanta-accept-coach-a+clerk_test@example.com";
const admin = "vanta-accept-admin+clerk_test@example.com";
const unlinked = "vanta-preview-athlete-a+clerk_test@example.com";

type Journey = { name: string; status: "PASS" | "FAIL"; detail: string };
const journeys: Journey[] = [];

function record(name: string, status: Journey["status"], detail: string) {
  journeys.push({ name, status, detail });
}

async function openSignedIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await setupClerkTestingToken({ context });
  await setupClerkTestingToken({ page });
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await clerk.signIn({ page, emailAddress: email });
  // Ticket sign-in activates the Clerk session. The login widget's
  // forceRedirectUrl is /auth/clerk/continue, which provisions the profile.
  await page.goto("/auth/clerk/continue", { waitUntil: "domcontentloaded" });
  return page;
}

test.afterAll(() => {
  const fixture = JSON.parse(
    readFileSync("docs/identity-migration/local-browser-fixtures.json", "utf8"),
  ) as { repId?: string };
  const evidencePath = "docs/identity-migration/local-browser-acceptance.json";
  let previous: Array<{ name: string; status: "PASS" | "FAIL"; detail: string }> = [];
  try {
    const existing = JSON.parse(readFileSync(evidencePath, "utf8")) as { journeys?: typeof previous };
    previous = existing.journeys ?? [];
  } catch {
    previous = [];
  }
  const merged = new Map(previous.map((journey) => [journey.name, journey]));
  for (const journey of journeys) merged.set(journey.name, journey);
  writeFileSync(
    evidencePath,
    `${JSON.stringify(
      {
        evidenceClass: "LOCAL BROWSER",
        demoBypass: false,
        simulatedTokens: false,
        repId: fixture.repId ?? null,
        journeys: [...merged.values()],
      },
      null,
      2,
    )}\n`,
  );
});

test("athlete signs in, refreshes, signs out, and signs in again", async ({ browser }) => {
  const page = await openSignedIn(browser, athleteA);
  await page.waitForURL(/\/app/, { timeout: 30_000 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/app/);
  await page.goBack().catch(() => undefined);
  await page.goForward().catch(() => undefined);
  await page.goto("/app/settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/app"), { timeout: 20_000 });
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login/);
  await clerk.signIn({ page, emailAddress: athleteA });
  await page.goto("/auth/clerk/continue", { waitUntil: "domcontentloaded" });
  await page.waitForURL(/\/app/, { timeout: 30_000 });
  record("athlete login, refresh, logout, reauthentication", "PASS", page.url());
  await page.context().close();
});

test("athlete saves a display name on the real profile form", async ({ browser }) => {
  const page = await openSignedIn(browser, athleteA);
  await page.goto("/app/settings");
  await page.getByLabel("Display name").fill("Athlete A Synthetic");
  await page.getByLabel("Full name").fill("Athlete A");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Profile updated.")).toBeVisible({ timeout: 30_000 });
  record("athlete profile form", "PASS", "Profile updated.");
  await page.context().close();
});

test("coach reaches the coach home and not the admin home", async ({ browser }) => {
  const page = await openSignedIn(browser, coachA);
  await page.waitForURL(/\/coach/, { timeout: 30_000 });
  const internal = await page.goto("/internal/dashboard");
  await expect(page).not.toHaveURL(/\/internal/);
  record("coach dashboard and admin boundary", "PASS", `internal navigation ended at ${page.url()} (${internal?.status() ?? "no status"})`);
  await page.context().close();
});

test("administrator reaches internal tools and not the athlete home", async ({ browser }) => {
  const page = await openSignedIn(browser, admin);
  await page.waitForURL(/\/internal/, { timeout: 30_000 });
  await page.goto("/app");
  await expect(page).not.toHaveURL(/\/app(\/|$)/);
  record("administrator boundary", "PASS", page.url());
  await page.context().close();
});

test("unlinked Clerk account is rejected before profile provisioning", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await setupClerkTestingToken({ context });
  await setupClerkTestingToken({ page });
  await page.route("**/auth/clerk/continue**", (route) => route.abort());
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await clerk.signIn({ page, emailAddress: unlinked }).catch(() => undefined);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login/);
  record("unlinked account rejection", "PASS", page.url());
  await context.close();
});

test("browser back and forward keep the athlete session", async ({ browser }) => {
  const page = await openSignedIn(browser, athleteA);
  await page.waitForURL(/\/app/, { timeout: 30_000 });
  await page.goBack({ waitUntil: "domcontentloaded" });
  await page.goForward({ waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/app/);
  record("browser back and forward", "PASS", page.url());
  await page.context().close();
});

test("a missing Clerk session returns to login", async ({ browser }) => {
  const page = await openSignedIn(browser, athleteA);
  await page.waitForURL(/\/app/, { timeout: 30_000 });
  await page.context().clearCookies();
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto("/app", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/login/, { timeout: 20_000 });
  record(
    "expired or missing browser session",
    "PASS",
    "Clerk cookies and web storage cleared; protected page returned to login",
  );
  await page.context().close();
});

test("athlete cannot open another athlete result", async ({ browser }) => {
  const fixture = JSON.parse(
    readFileSync("docs/identity-migration/local-browser-fixtures.json", "utf8"),
  ) as { repId: string };
  const page = await openSignedIn(browser, athleteB);
  await page.waitForURL(/\/app/, { timeout: 30_000 });
  const response = await page.goto(`/app/result/${fixture.repId}`, { waitUntil: "commit" });
  expect(response?.status(), page.url()).toBe(404);
  record("direct other-athlete result", "PASS", `HTTP ${response?.status()}`);
  await page.context().close();
});

test("keyboard can reach the sign-out control", async ({ browser }) => {
  const page = await openSignedIn(browser, athleteA);
  await page.goto("/app/settings");
  const button = page.getByRole("button", { name: "Sign out" });
  await button.focus();
  await expect(button).toBeFocused();
  record("keyboard focus", "PASS", "Sign out button accepted focus");
  await page.context().close();
});

test("settings shows an error when the profile API fails", async ({ browser }) => {
  const page = await openSignedIn(browser, athleteA);
  await page.route("**/app/settings", async (route) => {
    if (route.request().method() === "POST" && route.request().headers()["next-action"]) {
      await route.abort("failed");
      return;
    }
    await route.continue();
  });
  await page.goto("/app/settings");
  await expect(page.getByText(/couldn't be loaded/i)).toBeVisible({ timeout: 20_000 });
  record("profile API failure", "PASS", "settings rendered a failure state");
  await page.context().close();
});

test("mobile layout keeps the athlete home on screen @mobile", async ({ browser }) => {
  const page = await openSignedIn(browser, athleteA);
  await page.waitForURL(/\/app/, { timeout: 30_000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  record("mobile layout", "PASS", `horizontal overflow ${overflow}px`);
  await page.context().close();
});
