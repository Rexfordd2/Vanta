#!/usr/bin/env node
/**
 * verify-origin-auth-db.mjs
 *
 * Focused verification of three production-wiring concerns:
 *
 *   [1] Origin alignment  — LAUNCH_BASE_URL matches NEXT_PUBLIC_APP_URL on the
 *                           deployed app; neither points at localhost.
 *   [2] Auth callbacks    — Prints the exact redirect-URL values that must be
 *                           added to Supabase Auth → URL Configuration → Redirect
 *                           URLs. (Cannot be automated — Supabase dashboard only.)
 *   [3] DB connectivity   — Connects directly to Supabase via the service role
 *                           key and verifies the core tables exist and are
 *                           reachable. No deployed app required for this section.
 *
 * Two run modes:
 *
 *   Pre-deploy (DB + config only):
 *     Set NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in your shell,
 *     then run:
 *       node scripts/verify-origin-auth-db.mjs
 *
 *   Post-deploy (all checks):
 *     Set LAUNCH_BASE_URL as well, e.g.:
 *       $env:LAUNCH_BASE_URL           = "https://vanta.vercel.app"    # PowerShell
 *       $env:NEXT_PUBLIC_SUPABASE_URL  = "https://<ref>.supabase.co"
 *       $env:SUPABASE_SERVICE_ROLE_KEY = "<service-role-key>"
 *       node scripts/verify-origin-auth-db.mjs
 *
 * Exit codes:
 *   0  All enabled checks passed
 *   1  One or more checks failed
 *   2  No checks ran (nothing configured)
 */

// ─── Output helpers ───────────────────────────────────────────────────────────

let failures = 0;
let passes   = 0;

function header(title) {
  const bar = "─".repeat(Math.max(0, 58 - title.length));
  console.log(`\n── ${title} ${bar}`);
}

function pass(msg)  { passes++;   console.log(`  PASS  ${msg}`); }
function fail(msg, fix = null) {
  failures++;
  console.log(`  FAIL  ${msg}`);
  if (fix) fix.split("\n").forEach((l) => console.log(`         ↳ ${l}`));
}
function info(msg)  { console.log(`  INFO  ${msg}`); }
function skip(msg)  { console.log(`  SKIP  ${msg}`); }
function warn(msg)  { console.log(`  WARN  ${msg}`); }

// ─── Utilities ────────────────────────────────────────────────────────────────

function normalizeOrigin(raw) {
  try {
    const u = new URL(raw.trim().replace(/\/+$/, ""));
    return `${u.protocol}//${u.host}`;
  } catch { return null; }
}

async function fetchJson(url, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { Accept: "application/json", ...init.headers },
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* leave null */ }
  return { res, text, json };
}

// ─── Section 1: Origin alignment ─────────────────────────────────────────────

async function checkOriginAlignment() {
  header("Origin alignment [1]");

  const launchBase = process.env.LAUNCH_BASE_URL?.trim();
  const appUrl     = process.env.NEXT_PUBLIC_APP_URL?.trim();

  // ── 1a: NEXT_PUBLIC_APP_URL in shell (optional — confirms local config) ───
  if (!appUrl) {
    info(
      "NEXT_PUBLIC_APP_URL not in shell — cannot check local config.\n" +
      "         The deployed value is verified below if LAUNCH_BASE_URL is set."
    );
  } else {
    const origin = normalizeOrigin(appUrl);
    if (!origin) {
      fail(
        `NEXT_PUBLIC_APP_URL "${appUrl}" is not a valid URL.`,
        "Set it to the deployed origin, e.g. https://vanta.vercel.app"
      );
    } else {
      try {
        const u = new URL(appUrl);
        if (u.hostname === "localhost" || u.hostname === "127.0.0.1") {
          fail(
            `NEXT_PUBLIC_APP_URL is ${appUrl} — localhost URL will break email links in production.`,
            "Update Vercel → Environment Variables → NEXT_PUBLIC_APP_URL to the deployed origin."
          );
        } else {
          pass(`NEXT_PUBLIC_APP_URL in shell: ${origin}`);
        }
      } catch { /* already caught above */ }
    }
  }

  // ── 1b: LAUNCH_BASE_URL required for deployed checks ─────────────────────
  if (!launchBase) {
    skip(
      "LAUNCH_BASE_URL not set — skipping deployed-app checks.\n" +
      "         Set it to run origin match + auth callback probes:\n" +
      "           $env:LAUNCH_BASE_URL = \"https://your-app.vercel.app\""
    );
    return;
  }

  const launchOrigin = normalizeOrigin(launchBase);
  if (!launchOrigin) {
    fail(
      `LAUNCH_BASE_URL "${launchBase}" is not a valid URL.`,
      "Expected format: https://your-app.vercel.app"
    );
    return;
  }
  pass(`LAUNCH_BASE_URL: ${launchOrigin}`);

  // ── 1c: Probe /api/launch/status ─────────────────────────────────────────
  try {
    const { res, json } = await fetchJson(`${launchOrigin}/api/launch/status`);
    if (!res.ok || !json?.deployment) {
      fail(
        `GET /api/launch/status → ${res.status} or missing deployment field.`,
        "Redeploy from current main branch.\n" +
        "Check Vercel function logs if the status is unexpected."
      );
      return;
    }
    pass(`GET /api/launch/status → ${res.status}`);

    const dep = json.deployment;

    // configuredAppOrigin ↔ LAUNCH_BASE_URL
    if (!dep.configuredAppOrigin) {
      fail(
        "deployment.configuredAppOrigin is null — NEXT_PUBLIC_APP_URL not set on the deployed app.",
        "Set NEXT_PUBLIC_APP_URL in Vercel (Production env) → trigger a new deploy.\n" +
        `Expected value: ${launchOrigin}`
      );
    } else {
      const cfgOrigin = normalizeOrigin(dep.configuredAppOrigin);
      if (cfgOrigin !== launchOrigin) {
        fail(
          `LAUNCH_BASE_URL origin "${launchOrigin}" ≠ deployed NEXT_PUBLIC_APP_URL "${cfgOrigin}".`,
          "Both must match the same deployed origin.\n" +
          `  Option A: Update Vercel NEXT_PUBLIC_APP_URL → ${launchOrigin} → redeploy.\n` +
          `  Option B: Update shell LAUNCH_BASE_URL → ${cfgOrigin}`
        );
      } else {
        pass(`LAUNCH_BASE_URL matches deployed NEXT_PUBLIC_APP_URL (${launchOrigin})`);
      }
    }

    // demoMode must be false on a production deployment
    if (dep.demoMode === true) {
      fail(
        "deployment.demoMode=true — auth bypass is active.",
        "Set NEXT_PUBLIC_DEMO_MODE=false in Vercel (Production) → trigger a new deploy.\n" +
        "NEVER invite real users to a deployment with demoMode=true."
      );
    } else {
      pass(`deployment.demoMode=false`);
    }

  } catch (e) {
    fail(
      `GET /api/launch/status threw: ${e.message}`,
      "Confirm LAUNCH_BASE_URL is reachable and the app is live."
    );
  }
}

// ─── Section 2: Auth callback wiring ─────────────────────────────────────────

async function checkAuthCallbacks() {
  header("Auth callbacks [2]");

  const launchBase = process.env.LAUNCH_BASE_URL?.trim();
  const appUrlShell = process.env.NEXT_PUBLIC_APP_URL?.trim();

  // Prefer the deployed configuredAppOrigin; fall back to shell or launch base.
  let deployedOrigin = null;
  if (launchBase) {
    try {
      const { json } = await fetchJson(
        `${normalizeOrigin(launchBase)}/api/launch/status`
      );
      if (json?.deployment?.configuredAppOrigin) {
        deployedOrigin = normalizeOrigin(json.deployment.configuredAppOrigin);
      }
    } catch { /* ignore — section 1 will have reported the error */ }
  }
  const origin = deployedOrigin
    ?? (appUrlShell ? normalizeOrigin(appUrlShell) : null)
    ?? (launchBase  ? normalizeOrigin(launchBase)  : null);

  if (!origin) {
    skip(
      "Cannot determine deployed origin — set LAUNCH_BASE_URL or NEXT_PUBLIC_APP_URL.\n" +
      "         Auth callback URLs cannot be validated without a known origin."
    );
    return;
  }

  // ── 2a: Print exact URLs that must be in Supabase Auth redirect allowlist ─
  const callbackBase = `${origin}/auth/callback`;
  const redirectUrls = [
    `${callbackBase}`,
    `${callbackBase}?next=/login/reset-password`,
    `${callbackBase}?next=/invite*`,
  ];

  console.log(
    "\n  The following redirect URLs must be added to:\n" +
    "    Supabase dashboard → Authentication → URL Configuration → Redirect URLs\n"
  );
  for (const u of redirectUrls) {
    console.log(`    ${u}`);
  }
  console.log(
    "\n  The Site URL in the same section must also be set to:\n" +
    `    ${origin}\n`
  );

  // ── 2b: Probe /auth/callback (must be reachable, not 404) ─────────────────
  if (launchBase) {
    try {
      const target = `${callbackBase}`;
      const res = await fetch(target, {
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      // 302/303 (redirect to /login) means the route is live and handled correctly.
      // 200 would also be acceptable. 404 means the route is missing.
      if (res.status === 404) {
        fail(
          `GET /auth/callback → 404 — the auth callback route is not deployed.`,
          "Confirm src/app/auth/callback/route.ts is in the deployed build.\n" +
          "Check Vercel build logs for any route file errors."
        );
      } else {
        pass(`GET /auth/callback → ${res.status} (route is reachable)`);
      }
    } catch (e) {
      fail(
        `GET /auth/callback threw: ${e.message}`,
        "Confirm LAUNCH_BASE_URL is correct and the app is live."
      );
    }
  } else {
    info(
      "Set LAUNCH_BASE_URL to probe GET /auth/callback reachability.\n" +
      "         Manual check: open the URL below in a browser — it should redirect to /login, not 404.\n" +
      `           ${callbackBase}`
    );
  }

  pass("Auth callback redirect URL list printed above — verify against Supabase dashboard.");
}

// ─── Section 3: DB connectivity ───────────────────────────────────────────────

async function checkDbConnectivity() {
  header("DB connectivity [3]");

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !serviceRole) {
    const missing = [
      !supabaseUrl && "NEXT_PUBLIC_SUPABASE_URL",
      !serviceRole  && "SUPABASE_SERVICE_ROLE_KEY",
    ].filter(Boolean).join(" and ");
    skip(
      `${missing} not set in shell — skipping direct DB checks.\n` +
      "         These are required to verify DB connectivity without the deployed app:\n" +
      "           $env:NEXT_PUBLIC_SUPABASE_URL  = \"https://<ref>.supabase.co\"\n" +
      "           $env:SUPABASE_SERVICE_ROLE_KEY = \"<service-role-key>\""
    );
    return;
  }

  // Validate URL format
  let supabaseHost;
  try {
    supabaseHost = new URL(supabaseUrl).host;
    pass(`NEXT_PUBLIC_SUPABASE_URL: ${supabaseHost}`);
  } catch (e) {
    fail(
      `NEXT_PUBLIC_SUPABASE_URL is not a valid URL: ${e.message}`,
      "Expected format: https://<ref>.supabase.co\n" +
      "Find it: Supabase dashboard → Project Settings → API → Project URL"
    );
    return;
  }

  // ── 3a: Check that the Supabase host responds ─────────────────────────────
  const restBase = `${supabaseUrl}/rest/v1`;
  const authHeaders = {
    apikey: serviceRole,
    Authorization: `Bearer ${serviceRole}`,
  };

  try {
    const res = await fetch(`${restBase}/profiles?select=id&limit=1`, {
      headers: { ...authHeaders, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 200 || res.status === 206) {
      pass(`profiles table reachable via REST (${res.status})`);
    } else if (res.status === 404) {
      fail(
        `GET /rest/v1/profiles → 404 — table not found.`,
        "Apply supabase/migrations/20260406120000_vanta_initial_schema.sql to this project.\n" +
        `Project: ${supabaseHost}`
      );
    } else if (res.status === 401 || res.status === 403) {
      fail(
        `GET /rest/v1/profiles → ${res.status} — service role key rejected.`,
        "Confirm SUPABASE_SERVICE_ROLE_KEY matches the service_role key for this project.\n" +
        "Find it: Supabase dashboard → Project Settings → API → service_role secret.\n" +
        `Project: ${supabaseHost}`
      );
    } else {
      const body = await res.text().catch(() => "");
      fail(
        `GET /rest/v1/profiles → unexpected ${res.status}.`,
        `Response: ${body.slice(0, 200)}`
      );
    }
  } catch (e) {
    fail(
      `profiles table request threw: ${e.message}`,
      "Possible causes:\n" +
      "  • Supabase project is paused (reactivate at app.supabase.com)\n" +
      "  • NEXT_PUBLIC_SUPABASE_URL points at the wrong project\n" +
      "  • Network / firewall blocking outbound requests to supabase.co"
    );
    return;
  }

  // ── 3b: rep_captures ─────────────────────────────────────────────────────
  try {
    const res = await fetch(`${restBase}/rep_captures?select=id&limit=1`, {
      headers: { ...authHeaders, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 200 || res.status === 206) {
      pass(`rep_captures table reachable via REST (${res.status})`);
    } else if (res.status === 404) {
      fail(
        `GET /rest/v1/rep_captures → 404 — table not found.`,
        "Apply supabase/migrations/20260406120000_vanta_initial_schema.sql to this project."
      );
    } else {
      fail(`GET /rest/v1/rep_captures → unexpected ${res.status}.`);
    }
  } catch (e) {
    fail(`rep_captures table request threw: ${e.message}`);
  }

  // ── 3c: analytics_events ──────────────────────────────────────────────────
  try {
    const res = await fetch(`${restBase}/analytics_events?select=id&limit=1`, {
      headers: { ...authHeaders, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 200 || res.status === 206) {
      pass(`analytics_events table reachable via REST (${res.status})`);
    } else if (res.status === 404) {
      fail(
        `GET /rest/v1/analytics_events → 404 — table not found.`,
        "Apply supabase/migrations/20260407130000_analytics_events.sql to this project."
      );
    } else {
      fail(`GET /rest/v1/analytics_events → unexpected ${res.status}.`);
    }
  } catch (e) {
    fail(`analytics_events table request threw: ${e.message}`);
  }

  // ── 3d: Cross-check shell Supabase host vs deployed app Supabase host ─────
  const launchBase = process.env.LAUNCH_BASE_URL?.trim();
  if (launchBase) {
    try {
      const launchOrigin = normalizeOrigin(launchBase);
      const { json } = await fetchJson(`${launchOrigin}/api/launch/status`);
      const deployedHost = json?.deployment?.supabaseProjectHost;
      if (deployedHost && deployedHost !== supabaseHost) {
        fail(
          `Supabase project mismatch: shell="${supabaseHost}" vs deployed="${deployedHost}".`,
          "The shell NEXT_PUBLIC_SUPABASE_URL points at a different project than Vercel.\n" +
          "DB checks above ran against the wrong project.\n" +
          `Fix the shell: $env:NEXT_PUBLIC_SUPABASE_URL = "https://${deployedHost}"`
        );
      } else if (deployedHost) {
        pass(`Shell Supabase host matches deployed app (${supabaseHost})`);
      }
    } catch { /* section 1 will have reported any fetch error */ }
  }
}

// ─── Section 4: Values that must match ───────────────────────────────────────

function printValueMatchSummary() {
  header("Values that must match between Vercel and Supabase [4]");

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const appUrl      = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const launchBase  = process.env.LAUNCH_BASE_URL?.trim();

  const origin = appUrl
    ? (normalizeOrigin(appUrl) ?? appUrl)
    : (launchBase ? (normalizeOrigin(launchBase) ?? launchBase) : "<YOUR_ORIGIN>");

  console.log(`
  ┌─────────────────────────────────────────────────────────────────┐
  │  WHERE                        │  MUST EQUAL                     │
  ├───────────────────────────────┼─────────────────────────────────┤
  │  Vercel env NEXT_PUBLIC_APP_URL             │  ${origin.padEnd(32)} │
  │  Vercel env NEXT_PUBLIC_APP_URL             │  LAUNCH_BASE_URL in operator shell           │
  │  Supabase Auth → Site URL                   │  ${origin.padEnd(32)} │
  │  Supabase Auth → Redirect URLs (add all 3): │                                              │
  │    ${(`${origin}/auth/callback`).padEnd(60)} │
  │    ${(`${origin}/auth/callback?next=/login/reset-password`).padEnd(60)} │
  │    ${(`${origin}/auth/callback?next=/invite*`).padEnd(60)} │
  │  Vercel env NEXT_PUBLIC_SUPABASE_URL        │  ${(supabaseUrl ?? "<SUPABASE_URL>").padEnd(32)} │
  │  Shell NEXT_PUBLIC_SUPABASE_URL (preflight) │  same as above                               │
  └─────────────────────────────────────────────────────────────────┘`);
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log("\nVanta — origin / auth / DB verification");
  console.log(`Time: ${new Date().toISOString()}`);

  const hasLaunchUrl  = Boolean(process.env.LAUNCH_BASE_URL?.trim());
  const hasSupabase   = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );

  if (!hasLaunchUrl && !hasSupabase) {
    console.log("\nRESULT: INCOMPLETE — no env vars configured.");
    console.log("        Provide at least one of:");
    console.log("          LAUNCH_BASE_URL               (enables origin + auth checks)");
    console.log("          NEXT_PUBLIC_SUPABASE_URL +");
    console.log("          SUPABASE_SERVICE_ROLE_KEY     (enables direct DB checks)");
    process.exit(2);
  }

  await checkOriginAlignment();
  await checkAuthCallbacks();
  await checkDbConnectivity();
  printValueMatchSummary();

  console.log(`\n${"─".repeat(64)}`);
  console.log(`Roll-up: ${passes} PASS  ${failures} FAIL`);

  if (failures > 0) {
    console.log(`\nRESULT: FAIL  (${failures} failure${failures === 1 ? "" : "s"})`);
    console.log("        Fix the items above, then rerun:");
    console.log("          node scripts/verify-origin-auth-db.mjs\n");
    process.exit(1);
  }

  console.log("\nRESULT: PASS  — origin, auth callback URLs, and DB checks look good.");
  console.log("        Manual step still required: confirm redirect URLs in Supabase dashboard (see [2] above).\n");
  process.exit(0);
}

main().catch((err) => {
  console.error("\nUnexpected error:", err);
  process.exit(1);
});
