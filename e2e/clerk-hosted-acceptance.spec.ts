import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { previewQuery } from "./helpers/hosted-preview-env";
import {
  publicStorageStatus,
  rest,
  sessionToken,
  shortLivedSignedUrl,
  storageStatus,
} from "./helpers/hosted-data";

const athleteA = "vanta-accept-athlete-a+clerk_test@example.com";
const athleteB = "vanta-accept-athlete-b+clerk_test@example.com";
const coachA = "vanta-accept-coach-a+clerk_test@example.com";
const admin = "vanta-accept-admin+clerk_test@example.com";
const noPerson = "tmp/e2e-no-person.mp4";
const human = "tmp/e2e-human-movement.mp4";
const evidenceDir = "docs/clerk-clean-slate/evidence";

type Journey = { name: string; status: "PASS" | "FAIL"; detail: string };
const journeys: Journey[] = [];
const shots: string[] = [];

function record(name: string, detail: string) {
  journeys.push({ name, status: "PASS", detail });
}

async function openPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.setExtraHTTPHeaders({
    "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS_SECRET ?? "",
    "x-vercel-set-bypass-cookie": "true",
  });
  await page.goto("/api/health", { waitUntil: "domcontentloaded" });
  await page.setExtraHTTPHeaders({});
  await setupClerkTestingToken({ context });
  await setupClerkTestingToken({ page });
  return page;
}

async function signIn(browser: Browser, email: string): Promise<Page> {
  const page = await openPage(browser);
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await clerk.signIn({ page, emailAddress: email });
  await page.goto("/auth/clerk/continue", { waitUntil: "domcontentloaded" });
  return page;
}

async function shot(page: Page, name: string) {
  mkdirSync(evidenceDir, { recursive: true });
  const path = `${evidenceDir}/${name}.png`;
  await page.screenshot({
    path,
    mask: [page.locator("text=/@/"), page.locator("input")],
  });
  shots.push(path);
}

test.afterAll(() => {
  mkdirSync(evidenceDir, { recursive: true });
  const project = test.info().project.name;
  writeFileSync(
    `${evidenceDir}/journeys-${project}.json`,
    `${JSON.stringify(
      {
        appVersion: process.env.VANTA_PREVIEW_APP_VERSION ?? "",
        baseURL: process.env.VANTA_PREVIEW_BASE_URL ?? "",
        project,
        journeys,
        screenshots: shots,
      },
      null,
      2,
    )}\n`,
  );
});

test.describe.configure({ mode: "serial" });

test("protected routes and retired password pages deny anonymous access", async ({ browser }) => {
  const page = await openPage(browser);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/coach");
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/internal/dashboard");
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/signup");
  await expect(page.getByRole("heading", { name: "Invitation required" })).toBeVisible();
  await page.goto("/forgot-password");
  await expect(page).toHaveURL(/password-login-retired/);
  await shot(page, "retired-password");
  record("anonymous protected routes and retired password signup", page.url());
  await page.context().close();
});

test("athlete A signs in, returns, signs out, and signs in again", async ({ browser }) => {
  const page = await signIn(browser, athleteA);
  await page.waitForURL(/\/app/, { timeout: 45_000 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/app/);
  await shot(page, "athlete-a-home");
  await page.goto("/app/settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/app"), { timeout: 20_000 });
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login/);
  await clerk.signIn({ page, emailAddress: athleteA });
  await page.goto("/auth/clerk/continue", { waitUntil: "domcontentloaded" });
  await page.waitForURL(/\/app/, { timeout: 45_000 });
  record("athlete A sign-in, return, sign-out, sign-in", page.url());
  await page.context().close();
});

test("athletes save separate profiles", async ({ browser }) => {
  for (const [email, display, full] of [
    [athleteA, "Athlete A Synthetic", "Athlete A"],
    [athleteB, "Athlete B Synthetic", "Athlete B"],
  ] as const) {
    const page = await signIn(browser, email);
    await page.goto("/app/settings");
    await page.getByLabel("Display name").fill(display);
    await page.getByLabel("Full name").fill(full);
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("Profile updated.")).toBeVisible({ timeout: 30_000 });
    await page.context().close();
  }
  record("athlete A and athlete B profiles", "both profiles saved");
});

async function waitForFileInput(page: Page) {
  await page.waitForFunction(() => {
    const input = document.querySelector('input[type="file"]');
    if (!input) return false;
    return Object.keys(input).some((key) => key.startsWith("__react"));
  });
}

test("coach and administrator accounts are provisioned", async ({ browser }) => {
  for (const email of [coachA, admin]) {
    const page = await signIn(browser, email);
    await page.waitForURL(/\/(app|coach|internal)(\/|$)/, { timeout: 45_000 });
    expect(page.url()).not.toContain("verified-email-required");
    expect(page.url()).not.toContain("profile-provision-failed");
    await page.context().close();
  }
  record("coach and administrator provisioning", "verified email saved and an authenticated home opened");
});

test("server grants coach and administrator roles", async () => {
  async function clerkUserId(email: string) {
    const response = await fetch(
      `https://api.clerk.com/v1/users?email_address=${encodeURIComponent(email)}&limit=1`,
      { headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` } },
    );
    const body = await response.json();
    const user = Array.isArray(body) ? body[0] : body?.data?.[0];
    if (!/^user_/.test(user?.id ?? "")) throw new Error("synthetic Clerk user was not found");
    return user.id as string;
  }
  const coachId = await clerkUserId(coachA);
  const adminId = await clerkUserId(admin);
  previewQuery(`
    select vanta_identity.grant_application_role(profile_id, 'coach', 'hosted-acceptance')
    from vanta_identity.clerk_links where clerk_sub = '${coachId}';
  `);
  previewQuery(`
    select vanta_identity.grant_application_role(profile_id, 'administrator', 'hosted-acceptance')
    from vanta_identity.clerk_links where clerk_sub = '${adminId}';
  `);
  const roles = previewQuery(`
    select p.role
    from public.profiles p
    join vanta_identity.clerk_links l on l.profile_id = p.id
    where l.clerk_sub in ('${coachId}', '${adminId}')
    order by p.role;
  `);
  expect(JSON.stringify(roles)).toContain("coach");
  expect(JSON.stringify(roles)).toContain("admin");
  record("trusted server role grant", "coach and admin roles stored");
});

test("coach and administrator land on their own homes", async ({ browser }) => {
  const coach = await signIn(browser, coachA);
  await coach.waitForURL(/\/coach/, { timeout: 45_000 });
  const internal = await coach.goto("/internal/dashboard");
  await expect(coach).not.toHaveURL(/\/internal/);
  await shot(coach, "coach-boundary");
  await coach.context().close();
  const administrator = await signIn(browser, admin);
  await administrator.waitForURL(/\/internal/, { timeout: 45_000 });
  await administrator.goto("/app");
  await expect(administrator).not.toHaveURL(/\/app(\/|$)/);
  await shot(administrator, "administrator-home");
  record(
    "coach and administrator boundaries",
    `coach internal ${internal?.status() ?? "none"}; admin ${administrator.url()}`,
  );
  await administrator.context().close();
});

test("ownership, guardian families, and role changes fail closed", async () => {
  const tokenA = await sessionToken(athleteA);
  const tokenB = await sessionToken(athleteB);
  const tokenCoach = await sessionToken(coachA);
  const sessionA = await rest(tokenA.jwt, "rpc/current_vanta_session", { method: "POST" });
  const sessionB = await rest(tokenB.jwt, "rpc/current_vanta_session", { method: "POST" });
  const rowsA = sessionA.body as Array<{ profile_id: string; app_role: string }>;
  const rowsB = sessionB.body as Array<{ profile_id: string; app_role: string }>;
  expect(rowsA[0]?.profile_id).toBeTruthy();
  expect(rowsA[0]?.profile_id).not.toBe(rowsB[0]?.profile_id);
  expect(rowsA[0]?.app_role).toBe("athlete");
  expect(rowsB[0]?.app_role).toBe("athlete");

  const guardianA = await rest(tokenA.jwt, `athlete_profiles?id=eq.${rowsA[0].profile_id}`, {
    method: "PATCH",
    body: JSON.stringify({
      settings: {
        age_band: "13_to_15",
        guardian_email: "guardian-family-a@example.com",
        guardian_attestation_at: new Date().toISOString(),
        profile_sharing_enabled: false,
        video_sharing_enabled: false,
      },
    }),
  });
  const guardianB = await rest(tokenB.jwt, `athlete_profiles?id=eq.${rowsB[0].profile_id}`, {
    method: "PATCH",
    body: JSON.stringify({
      settings: {
        age_band: "16_to_17",
        guardian_email: "guardian-family-b@example.com",
        guardian_attestation_at: new Date().toISOString(),
        profile_sharing_enabled: false,
        video_sharing_enabled: false,
      },
    }),
  });
  expect(guardianA.status).toBeLessThan(300);
  expect(guardianB.status).toBeLessThan(300);
  const crossGuardian = await rest(tokenB.jwt, `athlete_profiles?id=eq.${rowsA[0].profile_id}`, {
    method: "PATCH",
    body: JSON.stringify({ settings: { guardian_email: "stolen@example.com" } }),
  });
  const crossRows = Array.isArray(crossGuardian.body) ? crossGuardian.body.length : -1;
  expect(crossGuardian.status >= 400 || crossRows === 0).toBe(true);

  const guessed = await rest(
    tokenA.jwt,
    "rep_captures?id=eq.00000000-0000-4000-8000-000000000000&select=id",
  );
  expect(Array.isArray(guessed.body) ? guessed.body : []).toEqual([]);

  const roleChange = await rest(tokenCoach.jwt, `profiles?id=eq.${rowsA[0].profile_id}`, {
    method: "PATCH",
    body: JSON.stringify({ role: "admin" }),
  });
  const roleRows = Array.isArray(roleChange.body) ? roleChange.body.length : -1;
  expect(roleChange.status >= 400 || roleRows === 0).toBe(true);
  const grant = await rest(tokenCoach.jwt, "rpc/grant_application_role", {
    method: "POST",
    body: JSON.stringify({
      p_profile_id: rowsA[0].profile_id,
      p_role: "coach",
      p_granted_by: "coach-self",
    }),
  });
  expect(grant.status).toBeGreaterThanOrEqual(400);

  const coachSession = await rest(tokenCoach.jwt, "rpc/current_vanta_session", { method: "POST" });
  const coachRows = coachSession.body as Array<{ profile_id: string; app_role: string }>;
  expect(coachRows[0]?.app_role).toBe("coach");
  const selfRoster = await rest(tokenCoach.jwt, "team_athletes", {
    method: "POST",
    body: JSON.stringify({
      team_id: "00000000-0000-4000-8000-000000000000",
      athlete_id: rowsB[0].profile_id,
      is_active: true,
    }),
  });
  expect(selfRoster.status).toBeGreaterThanOrEqual(400);
  previewQuery(`
    insert into public.coach_profiles (id)
    values ('${coachRows[0].profile_id}')
    on conflict (id) do nothing;
  `);
  previewQuery(`
    insert into public.teams (slug, name, sport, owner_coach_id)
    values ('hosted-other-team', 'Other team', 'General', '${coachRows[0].profile_id}')
    on conflict (slug) do nothing;
  `);
  const ownerWrite = await rest(
    tokenCoach.jwt,
    "teams?slug=eq.hosted-other-team",
    { method: "PATCH", body: JSON.stringify({ owner_coach_id: rowsA[0].profile_id }) },
  );
  const ownerRows = Array.isArray(ownerWrite.body) ? ownerWrite.body.length : -1;
  expect(ownerWrite.status >= 400 || ownerRows === 0).toBe(true);
  const owner = previewQuery(
    "select owner_coach_id from public.teams where slug = 'hosted-other-team';",
  );
  expect(JSON.stringify(owner)).toContain(coachRows[0].profile_id);
  expect(JSON.stringify(owner)).not.toContain(rowsA[0].profile_id);

  const anon = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/profiles?select=id`, {
    headers: {
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
      Authorization: `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY}`,
    },
  });
  expect(anon.status === 401 || (await anon.clone().json().catch(() => [])).length === 0).toBe(true);

  record(
    "ownership, guardian families, guessed id, and role change",
    `cross status ${crossGuardian.status}; grant status ${grant.status}; anon ${anon.status}`,
  );
});

test("keyboard, error recovery, and upload cancellation", async ({ browser }) => {
  const page = await signIn(browser, athleteA);
  await page.goto("/app/settings");
  const button = page.getByRole("button", { name: "Sign out" });
  await button.focus();
  await expect(button).toBeFocused();
  await page.route("**/app/settings", async (route) => {
    if (route.request().method() === "POST" && route.request().headers()["next-action"]) {
      await route.abort("failed");
      return;
    }
    await route.continue();
  });
  await page.goto("/app/settings");
  await expect(page.getByText(/couldn't be loaded/i)).toBeVisible();
  await page.unroute("**/app/settings");
  await page.goto("/app/grade", { waitUntil: "domcontentloaded" });
  await waitForFileInput(page);
  await page.locator("input[type=file]").setInputFiles(noPerson);
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  let storagePosts = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/storage/v1/object/")) storagePosts += 1;
  });
  await page.getByRole("button", { name: "Choose another clip" }).click();
  await expect(dialog).toBeHidden();
  expect(storagePosts).toBe(0);
  record("keyboard, settings error, upload cancellation", "no storage request");
  await page.context().close();
});

test("mobile athlete home has no horizontal overflow @mobile", async ({ browser }) => {
  const page = await signIn(browser, athleteA);
  await page.waitForURL(/\/app/, { timeout: 45_000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await shot(page, "mobile-home");
  record("mobile layout", `overflow ${overflow}px`);
  await page.context().close();
});

async function uploadClip(page: Page, file: string) {
  await page.goto("/app/grade", { waitUntil: "domcontentloaded" });
  await waitForFileInput(page);
  await page.locator("input[type=file]").setInputFiles(file);
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  const storage = page.waitForResponse(
    (response) => response.url().includes("/storage/v1/object/") && response.request().method() === "POST",
    { timeout: 180_000 },
  );
  await dialog.getByRole("button", { name: "Submit anyway" }).click();
  const uploaded = await storage;
  expect(uploaded.status()).toBe(200);
  const match = uploaded.url().match(/object\/([^?]+)/);
  return { status: uploaded.status(), objectPath: match?.[1] ?? "" };
}

async function waitForResult(page: Page) {
  const deadline = Date.now() + 300_000;
  while (Date.now() < deadline) {
    const text = (await page.locator("main").innerText({ timeout: 5_000 }).catch(() => "")).replace(/\s+/g, " ");
    if (/\/app\/result\//.test(page.url()) || /Ungraded|Overall|Awaiting coach review/i.test(text)) {
      return text;
    }
    await page.waitForTimeout(1500);
  }
  return "";
}

test("no-person footage stays ungraded", async ({ browser }) => {
  test.setTimeout(420_000);
  const page = await signIn(browser, athleteB);
  const uploaded = await uploadClip(page, noPerson);
  const text = await waitForResult(page);
  await expect(page.getByText("Ungraded").first()).toBeVisible({ timeout: 120_000 });
  await expect(page.getByText(/Awaiting coach review/i).first()).toBeVisible();
  await shot(page, "no-person-ungraded");
  record("no-person assessment", `storage ${uploaded.status}; ${text.slice(0, 120)}`);
  await page.context().close();
});

test("human movement uploads, analyzes, and stays private", async ({ browser }) => {
  test.setTimeout(420_000);
  const page = await signIn(browser, athleteA);
  const uploaded = await uploadClip(page, human);
  const text = await waitForResult(page);
  await page.waitForURL(/\/app\/result\//, { timeout: 120_000 }).catch(() => undefined);
  await shot(page, "human-result");
  await expect(page.getByText("Ungraded")).toHaveCount(0);
  const repId = page.url().match(/result\/([0-9a-f-]{36})/i)?.[1] ?? "";
  expect(repId).toBeTruthy();
  const breakdown = await page.goto(`/app/result/${repId}/breakdown`);
  expect(breakdown?.status() ?? 500).toBeLessThan(400);
  const other = await signIn(browser, athleteB);
  const denied = await other.goto(`/app/result/${repId}`);
  expect(denied?.status()).toBe(404);
  await other.context().close();

  const publicStatus = await publicStorageStatus("rep-videos");
  expect(publicStatus).toBeGreaterThanOrEqual(400);
  const privateStatus = await storageStatus(uploaded.objectPath);
  expect(privateStatus).toBeGreaterThanOrEqual(400);
  const expired = await shortLivedSignedUrl(uploaded.objectPath);
  expect(expired.statusAfterExpiry).toBeGreaterThanOrEqual(400);

  const buckets = previewQuery("select id, public from storage.buckets order by id;");
  record(
    "human movement, coach-private storage, expired playback",
    `storage ${uploaded.status}; result ${repId}; public ${publicStatus}; expired ${expired.statusAfterExpiry}; buckets ${JSON.stringify(buckets)}`,
  );
  await page.context().close();
});

test("revoked Clerk link and expired session token fail closed", async () => {
  test.setTimeout(180_000);
  const lookup = await fetch(
    `https://api.clerk.com/v1/users?email_address=${encodeURIComponent(athleteB)}&limit=1`,
    { headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` } },
  );
  const lookedUp = await lookup.json();
  const user = Array.isArray(lookedUp) ? lookedUp[0] : lookedUp?.data?.[0];
  const before = await sessionToken(athleteB);
  const live = await rest(before.jwt, "rpc/current_vanta_session", { method: "POST" });
  expect(JSON.stringify(live.body)).toContain("profile_id");
  try {
    previewQuery(`
      update vanta_identity.clerk_links
      set revoked_at = timezone('utc', now())
      where clerk_sub = '${user.id}';
    `);
    const revoked = await rest(before.jwt, "rpc/current_vanta_session", { method: "POST" });
    const revokedRows = Array.isArray(revoked.body) ? revoked.body : [];
    expect(revokedRows[0]?.profile_id ?? null).toBeNull();
  } finally {
    previewQuery(`
      update vanta_identity.clerk_links
      set revoked_at = null
      where clerk_sub = '${user.id}';
    `);
  }
  const restored = await rest(before.jwt, "rpc/current_vanta_session", { method: "POST" });
  expect(JSON.stringify(restored.body)).toContain("profile_id");
  const clock = previewQuery(
    "select floor(extract(epoch from now()))::bigint as now_epoch",
  );
  const serverNow = Number((Array.isArray(clock) ? clock[0] : clock)?.now_epoch);
  const waitMs = Math.max(0, (before.exp + 2) * 1000 - serverNow * 1000);
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  const expired = await rest(before.jwt, "rpc/current_vanta_session", { method: "POST" });
  const expiredRows = Array.isArray(expired.body) ? expired.body : [];
  const closed = expired.status >= 400 || (expiredRows[0]?.profile_id ?? null) === null;
  expect(closed).toBe(true);
  record(
    "revoked link and expired token",
    `revoked profile null; expired HTTP ${expired.status}; profile ${expiredRows[0]?.profile_id ?? "null"}`,
  );
});

test("stored profile email is the verified Clerk address", async () => {
  const response = await fetch(
    `https://api.clerk.com/v1/users?email_address=${encodeURIComponent(athleteA)}&limit=1`,
    { headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` } },
  );
  const body = await response.json();
  const user = Array.isArray(body) ? body[0] : body?.data?.[0];
  const rows = previewQuery(`
    select (p.email = '${athleteA}') as matches_verified_email
    from public.profiles p
    join vanta_identity.clerk_links l on l.profile_id = p.id
    where l.clerk_sub = '${user.id}';
  `);
  expect(JSON.stringify(rows)).toContain("true");
  record("verified email persisted", "profile email matches the Clerk primary address");
});
