#!/usr/bin/env node
/**
 * Stripe test-mode billing smoke.
 *
 * - Refuses live-mode Stripe keys (sk_live_ / pk_live_)
 * - Runs billing unit E2E (checkout + webhook lifecycle)
 * - Optionally probes checkout staging behavior when keys absent
 *
 * Usage:
 *   npm run smoke:billing
 *   node scripts/billing-test-mode-smoke.mjs
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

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

const secret = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
const publishable = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() ?? "";
const billingEnabled = process.env.NEXT_PUBLIC_BILLING_ENABLED;

console.log("\n=== Vanta billing test-mode smoke ===\n");

if (secret.startsWith("sk_live_") || publishable.startsWith("pk_live_")) {
  fail(
    "live_mode_guard",
    "Live Stripe keys detected. Initial verification must use test mode only."
  );
  process.exit(1);
}
pass("live_mode_guard", "no sk_live_/pk_live_ keys in env");

if (billingEnabled === "true" || billingEnabled === "1") {
  warn(
    "billing_feature_flag",
    "NEXT_PUBLIC_BILLING_ENABLED=true — keep false until test-mode checklist is signed off"
  );
} else {
  pass("billing_feature_flag", "NEXT_PUBLIC_BILLING_ENABLED is off (safe default)");
}

if (secret) {
  if (secret.startsWith("sk_test_")) {
    pass("stripe_secret_mode", "sk_test_ present");
  } else {
    fail("stripe_secret_mode", "STRIPE_SECRET_KEY present but not sk_test_");
  }
} else {
  warn("stripe_secret_mode", "STRIPE_SECRET_KEY unset — unit tests still cover handlers");
}

const vitest = spawnSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  [
    "vitest",
    "run",
    "src/tests/billing-checkout.test.ts",
    "src/tests/billing-readiness.test.ts",
  ],
  { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" }
);

if (vitest.status === 0) {
  pass(
    "billing_unit_e2e",
    "checkout session, client_reference_id, signature, lifecycle (created/updated/canceled/past_due)"
  );
} else {
  fail("billing_unit_e2e", `vitest exit ${vitest.status}`);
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
