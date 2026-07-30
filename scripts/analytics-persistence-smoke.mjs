#!/usr/bin/env node
/**
 * Analytics persistence smoke.
 *
 * - Runs api-events + sanitize + rate-limit unit coverage
 * - Optionally POSTs a live batch to /api/events (--live <baseUrl>)
 *
 * Usage:
 *   npm run smoke:analytics
 *   npm run smoke:analytics -- --live http://localhost:3000
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";

const ROOT = resolve(process.cwd());

function loadEnvFile(name) {
  const path = resolve(ROOT, name);
  if (!existsSync(path)) return;
  const text = readFileSync(path, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile(".env.local");
loadEnvFile(".env");

const args = process.argv.slice(2);
const liveIdx = args.indexOf("--live");
const liveBase =
  liveIdx >= 0
    ? args[liveIdx + 1]
    : args.find((a) => /^https?:\/\//i.test(a)) ?? null;

const results = [];

function pass(name, detail = "") {
  results.push({ name, ok: true, detail });
  console.log(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
}

function fail(name, detail = "") {
  results.push({ name, ok: false, detail });
  console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
}

function warn(name, detail = "") {
  results.push({ name, ok: true, detail: `WARN: ${detail}` });
  console.warn(`WARN  ${name}${detail ? ` — ${detail}` : ""}`);
}

console.log("\n=== Vanta analytics persistence smoke ===\n");

const requiredFunnel = [
  "landing_viewed",
  "beta_cta_clicked",
  "coach_signup",
  "athlete_invited",
  "athlete_invite_accepted",
  "session_started",
  "rep_upload_started",
  "rep_uploaded",
  "analysis_completed",
  "manual_review_required",
  "coach_review_completed",
  "trial_assigned",
  "trial_completed",
  "checkout_started",
  "checkout_completed",
];

const analyticsSrc = readFileSync(resolve(ROOT, "src/lib/analytics.ts"), "utf8");
const missing = requiredFunnel.filter((name) => !analyticsSrc.includes(`"${name}"`));
if (missing.length === 0) {
  pass("funnel_catalogue", `${requiredFunnel.length} required events in catalogue`);
} else {
  fail("funnel_catalogue", `missing: ${missing.join(", ")}`);
}

const migration = resolve(ROOT, "supabase/migrations/20260407130000_analytics_events.sql");
if (existsSync(migration)) {
  pass("analytics_events_migration", "20260407130000_analytics_events.sql present");
} else {
  fail("analytics_events_migration", "migration file missing");
}

const endpoint = process.env.NEXT_PUBLIC_ANALYTICS_ENDPOINT?.trim();
if (endpoint) {
  pass("analytics_endpoint_env", endpoint);
} else {
  warn("analytics_endpoint_env", "NEXT_PUBLIC_ANALYTICS_ENDPOINT unset — browser queue stays local");
}

const vitest = spawnSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  [
    "vitest",
    "run",
    "src/tests/api-events.test.ts",
    "src/tests/analytics-ingest-rate-limit.test.ts",
    "src/tests/trust-hardening.test.ts",
  ],
  { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" }
);

if (vitest.status === 0) {
  pass("analytics_unit", "ingest, sanitize, rate-limit");
} else {
  fail("analytics_unit", `vitest exit ${vitest.status}`);
}

if (liveBase) {
  const eventId = randomUUID();
  const url = `${liveBase.replace(/\/$/, "")}/api/events`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        events: [
          {
            name: "landing_viewed",
            props: {
              path: "/smoke",
              env: "staging",
              eventId,
              smoke: true,
            },
            ts: new Date().toISOString(),
            sessionId: `smoke-${Date.now().toString(36)}`,
            eventId,
          },
        ],
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.ok && body.ingested >= 1) {
      pass("live_persist", `${url} ingested=${body.ingested} eventId=${eventId}`);
    } else if (res.status === 503) {
      warn("live_persist", "503 — service role not configured on target");
    } else {
      fail("live_persist", `HTTP ${res.status} ${JSON.stringify(body)}`);
    }
  } catch (err) {
    fail("live_persist", err instanceof Error ? err.message : String(err));
  }
} else {
  warn("live_persist", "skipped (pass --live http://localhost:3000 to exercise POST /api/events)");
}

const failed = results.filter((r) => !r.ok);
console.log("\n--- summary ---");
console.log(
  JSON.stringify(
    {
      ok: failed.length === 0,
      passed: results.filter((r) => r.ok).length,
      failed: failed.length,
      results,
    },
    null,
    2
  )
);

process.exit(failed.length === 0 ? 0 : 1);
