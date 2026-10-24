#!/usr/bin/env node
/**
 * launch-preflight.mjs — closed-beta launch gate.
 *
 * Every failure prints exactly:
 *   FAIL  <what is wrong>
 *          ↳ <what to do>
 *          ↳ <why it matters / where to find the value>
 *
 * A named blocker list is printed before the final RESULT line so the
 * operator can fix everything in one pass without scrolling.
 *
 * Sections run in this order:
 *   [A] Env sanity          — LAUNCH_BASE_URL format; NEXT_PUBLIC_SUPABASE_URL format
 *   [B] Shell prerequisites — (--closed-beta only) NEXT_PUBLIC_SUPABASE_URL +
 *                             SUPABASE_SERVICE_ROLE_KEY presence
 *   [C] Repo checks         — (--repo) type-check, test, lint, build
 *   [D] Storage verify      — scripts/verify-storage.mjs
 *   [E] Auth roles          — (--closed-beta) scripts/verify-launch-roles.mjs
 *   [F] HTTP probes         — /api/health, /api/launch/status, /api/internal/readiness
 *   [G] Roll-up             — named blockers + RESULT: GO / NO-GO / INCOMPLETE
 *
 * Usage:
 *   npm run preflight:closed-beta   # LAUNCH_BASE_URL required — NO-GO if missing
 *   npm run preflight:ship          # --closed-beta --repo combined gate
 *   npm run preflight:repo          # §1 only (no HTTP)
 *
 * Exit codes:
 *   0  GO / REPO_GO / PROBE_OK / OK
 *   1  NO-GO (one or more critical failures)
 *   2  INCOMPLETE (no meaningful checks ran)
 */

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

const args = new Set(process.argv.slice(2));
const runRepo   = args.has("--repo");
const closedBeta = args.has("--closed-beta");

/** Set to false when LAUNCH_BASE_URL fails format validation. */
let launchUrlEnvOk = true;

/**
 * Critical readiness check IDs from GET /api/internal/readiness.
 * Stripe + analytics endpoint are optional for closed-beta §A.
 */
const READINESS_CRITICAL_IDS = new Set([
  "supabase_public_env",
  "supabase_service_role",
  "next_public_app_url",
  "core_schema",
  "analytics_table",
]);

/** Actionable fix text for each critical readiness check ID. */
const READINESS_FIXES = {
  supabase_public_env:
    "Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel → redeploy.\n" +
    "Find both: Supabase dashboard → Project Settings → API.",
  supabase_service_role:
    "Set SUPABASE_SERVICE_ROLE_KEY in Vercel (server-only — never use NEXT_PUBLIC_ prefix) → redeploy.\n" +
    "Find it: Supabase dashboard → Project Settings → API → service_role secret.",
  next_public_app_url:
    "Set NEXT_PUBLIC_APP_URL=https://your-app.vercel.app in Vercel → redeploy.\n" +
    "Must be the exact deployed origin (scheme + host, no trailing slash).\n" +
    "Without it, password-reset and invite email links point at localhost and are unreachable.",
  core_schema:
    "Apply migration: supabase/migrations/20260406120000_vanta_initial_schema.sql\n" +
    "Confirm NEXT_PUBLIC_SUPABASE_URL in Vercel points at the correct Supabase project.\n" +
    "Verify in Supabase SQL editor: SELECT table_name FROM information_schema.tables\n" +
    "WHERE table_schema = 'public' AND table_name IN ('profiles','rep_captures');",
  analytics_table:
    "Apply migration: supabase/migrations/20260407130000_analytics_events.sql\n" +
    "Also confirm SUPABASE_SERVICE_ROLE_KEY is set in Vercel → redeploy.",
};

// ─── Counters ─────────────────────────────────────────────────────────────────

let criticalFail = 0;
let warnCount    = 0;
let passCount    = 0;
/** True after GET /api/health returns 200 { status: "ok" }. */
let httpProbesRan  = false;
/** True only after verify-storage.mjs exits 0 in this run. */
let storageVerified = false;

/**
 * Every FAIL is pushed here.  The blocker list at the end mirrors these so the
 * operator sees all fixes in one place without scrolling through section output.
 * @type {{ msg: string, fix: string|null }[]}
 */
const failureLog = [];

// ─── Output helpers ───────────────────────────────────────────────────────────

function header(title) {
  console.log(`\n── ${title} ${"─".repeat(Math.max(0, 56 - title.length))}`);
}

/**
 * Record a critical failure.
 * @param {string}      msg  One-line description of what failed.
 * @param {string|null} fix  Actionable fix — use \n to separate multiple steps.
 */
function fail(msg, fix = null) {
  console.log(`  FAIL  ${msg}`);
  if (fix) {
    for (const line of fix.split("\n")) {
      console.log(`         ↳ ${line}`);
    }
  }
  criticalFail++;
  failureLog.push({ msg, fix });
}

function ok(msg) {
  passCount++;
  console.log(`  PASS  ${msg}`);
}

function skip(msg) {
  console.log(`  SKIP  ${msg}`);
}

function warn(msg) {
  console.log(`  WARN  ${msg}`);
  warnCount++;
}

// ─── Utility ──────────────────────────────────────────────────────────────────

async function fetchJson(url, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { Accept: "application/json", ...init.headers },
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* leave null */ }
  return { res, text, json };
}

function normalizeOrigin(raw) {
  if (!raw || typeof raw !== "string") return null;
  const t = raw.trim();
  if (!t) return null;
  try {
    const u = new URL(t);
    return `${u.protocol}//${u.host}`;
  } catch { return null; }
}

// ─── Section A: Env sanity ────────────────────────────────────────────────────

function runEnvSanity() {
  const raw = process.env.LAUNCH_BASE_URL?.trim();

  if (closedBeta && !raw) {
    header("Env sanity [A]");
    fail(
      "LAUNCH_BASE_URL is not set",
      "Set it in your operator shell before running preflight:\n" +
      "  export LAUNCH_BASE_URL=https://your-app.vercel.app\n" +
      "This is the URL preflight uses to probe /api/health, /api/launch/status,\n" +
      "and /api/internal/readiness on the deployed app."
    );
    launchUrlEnvOk = false;
    return;
  }

  if (!raw) return; // no URL and not --closed-beta — HTTP probes will be skipped later

  header("Env sanity [A]");

  try {
    const u = new URL(raw.replace(/\/+$/, ""));
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      fail(
        `LAUNCH_BASE_URL protocol must be http or https — got "${u.protocol}"`,
        `Update: export LAUNCH_BASE_URL=https://${u.host}`
      );
      launchUrlEnvOk = false;
      return;
    }
    if (u.pathname && u.pathname !== "/") {
      warn(
        `LAUNCH_BASE_URL has a path (${u.pathname}) — probes use origin only.\n` +
        `        Suggest: export LAUNCH_BASE_URL=${u.protocol}//${u.host}`
      );
    }
    ok(`LAUNCH_BASE_URL → ${u.protocol}//${u.host}`);
  } catch (e) {
    fail(
      `LAUNCH_BASE_URL is not a valid URL: ${e.message}`,
      "Expected format: https://your-app.vercel.app"
    );
    launchUrlEnvOk = false;
    return;
  }

  // Validate NEXT_PUBLIC_SUPABASE_URL format if it is already set in this shell.
  // Presence check is in Section B for --closed-beta runs.
  const sup = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (sup) {
    try {
      const u = new URL(sup);
      ok(`NEXT_PUBLIC_SUPABASE_URL valid in shell (${u.host})`);
    } catch (e) {
      fail(
        `NEXT_PUBLIC_SUPABASE_URL is not a valid URL: ${e.message}`,
        "Expected format: https://<ref>.supabase.co\n" +
        "Find it: Supabase dashboard → Project Settings → API → Project URL"
      );
      launchUrlEnvOk = false;
    }
  }
}

// ─── Section B: Shell prerequisites (--closed-beta only) ─────────────────────

/**
 * Explicitly check that the two shell vars required for storage verification
 * are present.  Runs before the storage section so missing values appear as
 * named blockers with clear fix text rather than a silent SKIP.
 */
function runClosedBetaShellChecks() {
  header("Shell prerequisites [B]");

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!supabaseUrl) {
    fail(
      "NEXT_PUBLIC_SUPABASE_URL is not set in this shell",
      "export NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co\n" +
      "Must match the value set in Vercel.\n" +
      "Why: preflight confirms the shell and deployment target the same Supabase\n" +
      "project, and verify-storage.mjs needs it to connect to the right database.\n" +
      "Find it: Supabase dashboard → Project Settings → API → Project URL"
    );
  } else {
    ok(`NEXT_PUBLIC_SUPABASE_URL set in shell`);
  }

  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceRole) {
    fail(
      "SUPABASE_SERVICE_ROLE_KEY is not set in this shell",
      "export SUPABASE_SERVICE_ROLE_KEY=<service-role-key>\n" +
      "Must match the value set in Vercel (server-only — never commit or expose).\n" +
      "Why: verify-storage.mjs uses it to confirm bucket config and run a probe upload.\n" +
      "Find it: Supabase dashboard → Project Settings → API → service_role"
    );
  } else {
    ok("SUPABASE_SERVICE_ROLE_KEY set in shell");
  }
}

// ─── Section C: Repo checks ───────────────────────────────────────────────────

function runRepoChecks() {
  header("Repo — SHIP_CHECKLIST §1 [C]");

  // Environment module gate (no secrets required — local mode soft readiness).
  {
    const envGate = spawnSync(
      process.execPath,
      [path.join(ROOT, "scripts/env-preflight.mjs"), "--mode", "local", "--no-require-readiness"],
      { encoding: "utf8", cwd: ROOT, env: { ...process.env } }
    );
    if (envGate.status === 0) {
      ok("preflight:env --mode local (module + policy checks)");
    } else {
      // Local shells often lack full Supabase keys; do not block --repo on that.
      warn(
        "preflight:env local reported failures (non-blocking for --repo). Run `npm run preflight:env -- --mode preview` with Preview secrets before deploy."
      );
    }
  }

  const steps = [
    ["type-check", "npm run type-check"],
    ["mediapipe-assets", "npm run mediapipe:verify"],
    ["test",       "npm run test"],
    ["lint",       "npm run lint"],
    ["build",      "npm run build"],
  ];
  const shell = process.platform === "win32";
  // Isolate repo gates from operator shell overrides used for HTTP probes.
  // NEXT_PUBLIC_APP_URL / LAUNCH_BASE_URL pollute unit tests that expect localhost.
  const repoEnv = { ...process.env };
  for (const key of [
    "NEXT_PUBLIC_APP_URL",
    "LAUNCH_BASE_URL",
    "STAGING_BASE_URL",
    "PRODUCTION_BASE_URL",
    "PLAYWRIGHT_BASE_URL",
    "APP_URL",
  ]) {
    delete repoEnv[key];
  }
  for (const [name, cmd] of steps) {
    const r = spawnSync(cmd, { cwd: ROOT, stdio: "inherit", shell, env: repoEnv });
    if (r.status === 0) {
      ok(`${name} exited 0`);
    } else {
      fail(
        `${name} failed (exit ${r.status ?? "?"})`,
        `Run manually to see errors: ${cmd}`
      );
    }
  }
}

// ─── Section D: Storage verification ─────────────────────────────────────────

/** @returns {boolean} true if verify-storage.mjs ran and exited 0 */
function runStorageVerify() {
  header("Storage — SHIP_CHECKLIST §4.1 [D]");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !key) {
    const missing = [!url && "NEXT_PUBLIC_SUPABASE_URL", !key && "SUPABASE_SERVICE_ROLE_KEY"]
      .filter(Boolean)
      .join(" and ");
    if (closedBeta) {
      // Already recorded as FAIL in Section B — use SKIP here to avoid double-counting.
      skip(`Skipped — ${missing} missing in shell. See Shell prerequisites [B] above.`);
    } else {
      skip(
        `Set ${missing} in this shell to run storage verification.\n` +
        `        Example:\n` +
        `          export NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co\n` +
        `          export SUPABASE_SERVICE_ROLE_KEY=<service-role-key>\n` +
        `        Then rerun: npm run preflight`
      );
    }
    return false;
  }

  const script = path.join(__dirname, "verify-storage.mjs");
  const r = spawnSync(process.execPath, [script], {
    cwd: ROOT,
    stdio: "inherit",
    env: process.env,
    shell: false,
  });

  if (r.status === 0) {
    ok("verify-storage.mjs exited 0");
    return true;
  }

  fail(
    `verify-storage.mjs failed (exit ${r.status ?? "?"})`,
    "Scroll up for the specific failing check from verify-storage.mjs.\n" +
    "Common causes and fixes:\n" +
    "  Buckets missing  → apply supabase/migrations/20260406120000_vanta_initial_schema.sql\n" +
    "  Wrong project    → confirm NEXT_PUBLIC_SUPABASE_URL matches the target Supabase project\n" +
    "  Wrong key        → confirm SUPABASE_SERVICE_ROLE_KEY is the service_role key (not anon)\n" +
    "Full remediation: docs/supabase-storage-ops.md"
  );
  return false;
}

// ─── Section E: Auth role verification ───────────────────────────────────────

function runLaunchRoleVerify() {
  header(closedBeta ? "Auth roles — required [E]" : "Auth roles — optional [E]");
  const script = path.join(__dirname, "verify-launch-roles.mjs");
  const r = spawnSync(process.execPath, [script], {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, LAUNCH_REQUIRE_VERIFIED_ROLES: closedBeta ? "1" : process.env.LAUNCH_REQUIRE_VERIFIED_ROLES },
    shell: false,
  });
  if (r.status === 0) {
    ok("Trusted Auth role fixtures verified");
  } else {
    fail(
      `verify-launch-roles.mjs failed (exit ${r.status ?? "?"})`,
      "Fix app_metadata.role for the affected user:\n" +
      "  Supabase dashboard → Authentication → Users → select user → app_metadata\n" +
      "  Set role field, e.g.: { \"role\": \"coach\" }\n" +
      "  (Do NOT use user_metadata.role; it is user-editable and not trusted.)\n" +
      "After editing, the user must sign out and back in to refresh their JWT.\n" +
      "Required closed-beta role fixtures cannot be skipped."
    );
  }
}

// ─── Section F: HTTP probes ───────────────────────────────────────────────────

async function runHttpProbes() {
  if (!launchUrlEnvOk) {
    header("Deployed app — HTTP probes [F]");
    skip("Skipped — LAUNCH_BASE_URL failed env sanity. Fix [A] and rerun.");
    return;
  }

  const raw = process.env.LAUNCH_BASE_URL?.trim();
  if (!raw) {
    header("Deployed app — HTTP probes [F]");
    skip(
      closedBeta
        ? "LAUNCH_BASE_URL missing — see blocker [A] above."
        : "Set LAUNCH_BASE_URL=https://your-app.vercel.app to probe /api/* routes."
    );
    return;
  }

  const base = raw.replace(/\/+$/, "");
  header("Deployed app — HTTP probes [F]");

  // ── F.1  GET /api/health ────────────────────────────────────────────────────
  try {
    const { res, json } = await fetchJson(`${base}/api/health`);
    if (res.ok && json?.status === "ok") {
      httpProbesRan = true;
      ok(`GET /api/health → ${res.status} ok`);
    } else {
      fail(
        `GET /api/health → ${res.status} (expected 200 + { status: "ok" })`,
        "The app is not responding correctly at LAUNCH_BASE_URL. Check:\n" +
        "  1. Vercel deployment succeeded — no build errors in the dashboard\n" +
        "  2. LAUNCH_BASE_URL is the correct production URL\n" +
        "  3. Vercel function logs for runtime errors at startup"
      );
    }
  } catch (e) {
    fail(
      `GET /api/health threw: ${e.message}`,
      "The request failed before receiving a response.\n" +
      "Confirm LAUNCH_BASE_URL is reachable and the deployment is live."
    );
  }

  // ── F.2  GET /api/launch/status ─────────────────────────────────────────────
  try {
    const { res, json } = await fetchJson(`${base}/api/launch/status`);
    if (
      res.ok &&
      json &&
      typeof json.deployment === "object" &&
      typeof json.billing   === "object" &&
      typeof json.analytics === "object"
    ) {
      ok(`GET /api/launch/status → ${res.status}, payload ok`);

      const dep = json.deployment;

      if (!dep || typeof dep.demoMode !== "boolean") {
        fail(
          "GET /api/launch/status: deployment{} is missing or malformed",
          "Redeploy from the current main branch — this deployment is too old to pass\n" +
          "the closed-beta gate (it does not expose the required deployment fields)."
        );
      } else {
        // demoMode=true is an immediate stop — auth is bypassed for all routes.
        if (dep.demoMode) {
          fail(
            "deployment.demoMode=true — auth bypass is active on this deployment",
            "Set NEXT_PUBLIC_DEMO_MODE=false in Vercel → trigger a new production deploy.\n" +
            "Never invite real users to a deployment with demoMode=true."
          );
        } else {
          ok("deployment.demoMode=false");
        }

        if (closedBeta) {
          // demoModeSetting must be the explicit string "false", not merely unset.
          if (typeof dep.demoModeSetting !== "string") {
            fail(
              "deployment.demoModeSetting field is missing from the launch/status response",
              "Redeploy from current main — this field is required for the closed-beta gate."
            );
          } else if (dep.demoModeSetting !== "false") {
            fail(
              `deployment.demoModeSetting="${dep.demoModeSetting}" — must be the explicit string "false"`,
              `Set NEXT_PUBLIC_DEMO_MODE=false in Vercel → trigger a new production deploy.\n` +
              `Why: preflight distinguishes "false" (explicitly set) from "unset".\n` +
              `     Auth bypass is off when unset, but the closed-beta gate requires explicit "false".`
            );
          } else {
            ok(`deployment.demoModeSetting="false" (explicit, not unset)`);
          }

          // Anon key must be configured on the deployment.
          if (typeof dep.supabaseAnonKeyConfigured !== "boolean") {
            fail(
              "deployment.supabaseAnonKeyConfigured field is missing from the launch/status response",
              "Redeploy from current main."
            );
          } else if (!dep.supabaseAnonKeyConfigured) {
            fail(
              "deployment.supabaseAnonKeyConfigured=false — anon key not set on this deployment",
              "Set NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel → redeploy.\n" +
              "Find it: Supabase dashboard → Project Settings → API → anon / public"
            );
          } else {
            ok("deployment.supabaseAnonKeyConfigured=true");
          }
        }

        // Supabase project host must be non-null (proves NEXT_PUBLIC_SUPABASE_URL is set on Vercel).
        if (!dep.supabaseProjectHost) {
          fail(
            "deployment.supabaseProjectHost is null — NEXT_PUBLIC_SUPABASE_URL missing on deployment",
            "Set NEXT_PUBLIC_SUPABASE_URL in Vercel → redeploy.\n" +
            "Find it: Supabase dashboard → Project Settings → API → Project URL"
          );
        } else {
          ok(`deployment Supabase host: ${dep.supabaseProjectHost}`);
        }

        // App origin must be set (proves NEXT_PUBLIC_APP_URL is set on Vercel).
        if (!dep.configuredAppOrigin) {
          const appUrlFix =
            "Set NEXT_PUBLIC_APP_URL=https://your-app.vercel.app in Vercel → redeploy.\n" +
            "This is used for password-reset + invite email links, and must match\n" +
            "your LAUNCH_BASE_URL origin.";
          if (closedBeta) {
            fail(
              "deployment.configuredAppOrigin is null — NEXT_PUBLIC_APP_URL not set on deployment",
              appUrlFix
            );
          } else {
            warn(
              "deployment.configuredAppOrigin is null — NEXT_PUBLIC_APP_URL not set.\n" +
              "        Email redirect links (password-reset, invites) will point at localhost."
            );
          }
        } else {
          ok(`deployment.configuredAppOrigin: ${dep.configuredAppOrigin}`);
        }

        // Shell Supabase host must match the deployment's Supabase host.
        // This proves verify-storage.mjs ran against the same project as production.
        const shellUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
        if (shellUrl && dep.supabaseProjectHost) {
          try {
            const shellHost = new URL(shellUrl).host;
            if (shellHost !== dep.supabaseProjectHost) {
              fail(
                `Supabase project mismatch: shell host "${shellHost}" ≠ deployment host "${dep.supabaseProjectHost}"`,
                "Your shell NEXT_PUBLIC_SUPABASE_URL points at a different project than Vercel.\n" +
                "Storage verification ran against the wrong database. Fix the shell value:\n" +
                `  export NEXT_PUBLIC_SUPABASE_URL=https://${dep.supabaseProjectHost}`
              );
            } else {
              ok(`Shell Supabase host matches deployment (${shellHost})`);
            }
          } catch (e) {
            fail(
              `NEXT_PUBLIC_SUPABASE_URL in shell is not a valid URL: ${e.message}`,
              "Fix: export NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co"
            );
          }
        } else if (dep.supabaseProjectHost && !shellUrl) {
          const alignFix =
            "Set NEXT_PUBLIC_SUPABASE_URL in this shell to the same value as Vercel.\n" +
            "This proves storage verification ran against the correct Supabase project.\n" +
            `  export NEXT_PUBLIC_SUPABASE_URL=https://${dep.supabaseProjectHost}`;
          if (closedBeta) {
            fail(
              "NEXT_PUBLIC_SUPABASE_URL not set in shell — cannot confirm project alignment",
              alignFix
            );
          } else {
            warn(`NEXT_PUBLIC_SUPABASE_URL not in shell — cannot confirm project alignment.\n        ${alignFix.split("\n").join("\n        ")}`);
          }
        }

        // LAUNCH_BASE_URL origin must match NEXT_PUBLIC_APP_URL origin.
        const probeOrigin = normalizeOrigin(base);
        const cfgOrigin   = dep.configuredAppOrigin
          ? normalizeOrigin(dep.configuredAppOrigin)
          : null;
        if (probeOrigin && cfgOrigin && probeOrigin !== cfgOrigin) {
          fail(
            `LAUNCH_BASE_URL origin "${probeOrigin}" ≠ NEXT_PUBLIC_APP_URL origin "${cfgOrigin}"`,
            "Both must point at the same deployed origin.\n" +
            `  Option A — update shell:  export LAUNCH_BASE_URL=${cfgOrigin}\n` +
            `  Option B — update Vercel: set NEXT_PUBLIC_APP_URL=${probeOrigin} → redeploy`
          );
        } else if (probeOrigin && cfgOrigin) {
          ok(`LAUNCH_BASE_URL matches NEXT_PUBLIC_APP_URL (${probeOrigin})`);
        }
      }
    } else {
      fail(
        `GET /api/launch/status → ${res.status} or response is missing required fields`,
        "Redeploy from current main. The endpoint must return:\n" +
        "  { deployment: {...}, billing: {...}, analytics: {...} }\n" +
        "If the status is not 200, check Vercel function logs."
      );
    }
  } catch (e) {
    fail(
      `GET /api/launch/status threw: ${e.message}`,
      "Confirm the app is deployed and LAUNCH_BASE_URL is correct."
    );
  }

  // ── F.3  GET /api/internal/readiness ────────────────────────────────────────
  const localSecret = process.env.INTERNAL_READINESS_SECRET?.trim();
  const readinessHeaders = {};
  if (localSecret) readinessHeaders.Authorization = `Bearer ${localSecret}`;

  try {
    const { res, json } = await fetchJson(
      `${base}/api/internal/readiness`,
      { headers: readinessHeaders }
    );

    if (res.status === 401) {
      if (localSecret) {
        fail(
          "GET /api/internal/readiness → 401 — Bearer token rejected",
          "The INTERNAL_READINESS_SECRET in this shell does not match the value in Vercel.\n" +
          "Update the shell value to match:\n" +
          "  export INTERNAL_READINESS_SECRET=<same-value-as-vercel>"
        );
      } else {
        warn(
          "GET /api/internal/readiness → 401 — endpoint requires a Bearer token.\n" +
          "        Set the token in this shell to probe the JSON:\n" +
          "          export INTERNAL_READINESS_SECRET=<token-from-vercel-dashboard>"
        );
      }
      return;
    }

    if (!res.ok) {
      fail(
        `GET /api/internal/readiness → ${res.status}`,
        "Check Vercel function logs for errors at this route."
      );
      return;
    }

    if (!json?.checks || !Array.isArray(json.checks)) {
      fail(
        "GET /api/internal/readiness → unexpected response body (checks[] missing)",
        "Redeploy from current main — the response shape may be from an older build."
      );
      return;
    }

    ok(`GET /api/internal/readiness → ${res.status}`);

    for (const c of json.checks) {
      if (READINESS_CRITICAL_IDS.has(c.id)) {
        if (c.status === "fail") {
          fail(
            `readiness "${c.id}" failed: ${c.message || "(no message)"}`,
            READINESS_FIXES[c.id] ?? "See GET /api/internal/readiness for details."
          );
        } else {
          ok(`readiness "${c.id}": ${c.status}`);
        }
      } else if (c.status === "fail") {
        warn(`readiness "${c.id}" (optional for §A): ${c.message || "(no message)"}`);
      } else {
        ok(`readiness "${c.id}": ${c.status}`);
      }
    }

    const overallBad = json.overall === "not_ready" || json.overall === "degraded";
    if (overallBad) {
      warn(`readiness overall=${json.overall} — review items above`);
    } else {
      ok(`readiness overall=${json.overall}`);
    }
  } catch (e) {
    fail(
      `GET /api/internal/readiness threw: ${e.message}`,
      "Confirm LAUNCH_BASE_URL is correct and the app is deployed."
    );
  }
}

// ─── Section G: Roll-up ───────────────────────────────────────────────────────

function printBlockerSummary() {
  if (failureLog.length === 0) return;
  const heading = `Blockers (${failureLog.length} failure${failureLog.length === 1 ? "" : "s"})`;
  console.log(`\n── ${heading} ${"─".repeat(Math.max(0, 56 - heading.length))}`);
  failureLog.forEach(({ msg, fix }, i) => {
    console.log(`\n  [${i + 1}]  ${msg}`);
    if (fix) {
      for (const line of fix.split("\n")) {
        console.log(`         ↳ ${line}`);
      }
    }
  });
}

function printGoBox() {
  console.log("");
  console.log("  ╔══════════════════════════════════════════════════════════╗");
  console.log("  ║  STOP — automated checks are not a cohort invite alone.  ║");
  console.log("  ║  Manual steps still required (SHIP_CHECKLIST §A):        ║");
  console.log("  ║  • Real athlete upload on the live origin — §4.2 / 10.1  ║");
  console.log("  ║  • Incognito auth-gate tests: /app, /coach — §5.1–5.2    ║");
  console.log("  ║  • Coach dashboard + review queue on live data — §6.1–6.3 ║");
  console.log("  ║  • Legal pages reviewed before external invites — §10.4  ║");
  console.log("  ║  See docs/closed-beta-launch-runbook.md Phase 5.         ║");
  console.log("  ╚══════════════════════════════════════════════════════════╝");
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const ts = new Date().toISOString();
  console.log(`\nVanta — launch preflight${closedBeta ? " (closed-beta gate)" : ""}`);
  console.log(`CWD:  ${ROOT}`);
  console.log(`Time: ${ts}`);
  console.log(
    `Mode: ${[runRepo && "--repo", closedBeta && "--closed-beta"].filter(Boolean).join(" ") || "(no flags — run npm run preflight:closed-beta for the full gate)"}`
  );

  // [A] Env sanity — always
  runEnvSanity();

  // [B] Shell prerequisites — closed-beta only
  if (closedBeta) {
    runClosedBetaShellChecks();
  }

  // [C] Repo checks — --repo flag
  if (runRepo) {
    runRepoChecks();
  } else {
    header("Repo — SHIP_CHECKLIST §1 [C]");
    skip("--repo not set. Pass it to run type-check, test, lint, and build.");
  }

  // [D] Storage
  if (runStorageVerify()) {
    storageVerified = true;
  }

  // [E] Auth roles — closed-beta only
  if (closedBeta) {
    runLaunchRoleVerify();
  }

  // [F] HTTP probes
  await runHttpProbes();

  // Late-arriving fail: HTTP probes ran but storage was not verified.
  // This means verify-storage.mjs was not given credentials or failed.
  if (httpProbesRan && !storageVerified) {
    fail(
      "HTTP probes ran but storage verification did not complete",
      "Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in this shell\n" +
      "(same values as Vercel) and rerun so verify-storage.mjs can confirm bucket\n" +
      "configuration. See SHIP_CHECKLIST §4.1 and docs/supabase-storage-ops.md."
    );
  }

  // [G] Roll-up
  printBlockerSummary();

  console.log(`\n${"─".repeat(64)}`);
  console.log(`Roll-up: ${passCount} PASS  ${warnCount} WARN  ${criticalFail} FAIL`);

  // ── NO-GO ──────────────────────────────────────────────────────────────────
  if (criticalFail > 0) {
    console.log(
      `\nRESULT: NO-GO  (${criticalFail} critical failure${criticalFail === 1 ? "" : "s"}, ${warnCount} warning${warnCount === 1 ? "" : "s"})`
    );
    console.log(
      `        Fix the ${failureLog.length} blocker${failureLog.length === 1 ? "" : "s"} listed above, then rerun:`
    );
    console.log(
      `          npm run preflight:closed-beta${runRepo ? "" : ""}\n`
    );
    process.exit(1);
  }

  const remoteVerified = httpProbesRan;

  // ── INCOMPLETE ─────────────────────────────────────────────────────────────
  if (!closedBeta && !runRepo && !remoteVerified) {
    console.log("\nRESULT: INCOMPLETE — no meaningful checks ran.");
    console.log("        Provide at least one of:");
    console.log("          LAUNCH_BASE_URL=https://…  (enables HTTP probes)");
    console.log("          --repo                     (runs type-check, test, lint, build)");
    process.exit(2);
  }

  // ── GO (full closed-beta automated gate) ───────────────────────────────────
  const closedBetaPass = closedBeta && remoteVerified && storageVerified;
  if (closedBetaPass) {
    console.log(`\nRESULT: GO  (0 critical failures, ${warnCount} warning${warnCount === 1 ? "" : "s"})`);
    console.log("        SHIP_CHECKLIST §A automated gate passed.");
    printGoBox();
    process.exit(0);
  }

  // ── REPO_GO ────────────────────────────────────────────────────────────────
  if (runRepo && !closedBeta) {
    console.log(`\nRESULT: REPO_GO  — SHIP_CHECKLIST §1 passed (${warnCount} warning${warnCount === 1 ? "" : "s"}).`);
    console.log("        Not a closed-beta launch GO. Run with LAUNCH_BASE_URL set:");
    console.log("          npm run preflight:closed-beta");
    process.exit(0);
  }

  // ── PROBE_OK ───────────────────────────────────────────────────────────────
  if (remoteVerified && storageVerified) {
    console.log(`\nRESULT: PROBE_OK  (${warnCount} warning${warnCount === 1 ? "" : "s"}) — HTTP + storage passed (no --closed-beta flag).`);
    console.log("        Not the SHIP §A gate. Run the full closed-beta check:");
    console.log("          npm run preflight:closed-beta");
    process.exit(0);
  }

  // ── OK (partial run) ───────────────────────────────────────────────────────
  console.log(`\nRESULT: OK  (0 failures, ${warnCount} warning${warnCount === 1 ? "" : "s"}) — partial run.`);
  console.log("        For the full closed-beta gate run:");
  console.log("          npm run preflight:closed-beta");
  process.exit(0);
}

main().catch((err) => {
  console.error("\nUnexpected error in preflight:", err);
  process.exit(1);
});
