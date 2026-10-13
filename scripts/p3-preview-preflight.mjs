#!/usr/bin/env node
/**
 * P3 Vanta Preview preflight. Prints check names, never values.
 *
 *   node scripts/p3-preview-preflight.mjs [--p3-env-file=.env.p3.preview.local]
 *   node scripts/p3-preview-preflight.mjs --hosted   (also reads /api/launch/status)
 *
 * `--hosted` performs one unauthenticated GET with the Vercel automation
 * bypass header against NEXT_PUBLIC_APP_URL. It is a later-stage check and is
 * not a substitute for browser acceptance.
 *
 * Exit 0 PASS, 1 FAIL, 3 BLOCKED (no private values available).
 */
import { existsSync, readFileSync } from "node:fs";
import {
  p3LaunchStatusFailures,
  p3SecretFingerprint,
  p3VantaPreviewEnvFailures,
} from "./lib/p3-preview-isolation.mjs";

const DEFAULT_FILE = ".env.p3.preview.local";

function arg(name) {
  const prefix = `--${name}=`;
  return process.argv.find((value) => value.startsWith(prefix))?.slice(prefix.length);
}

function parseEnvFile(path) {
  const out = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    out[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

function report(label, failures) {
  console.log(`${label}: ${failures.length === 0 ? "PASS" : "FAIL"}`);
  for (const failure of failures) console.log(`  - ${failure}`);
  return failures.length === 0;
}

const file = arg("p3-env-file") ?? DEFAULT_FILE;
if (!existsSync(file)) {
  console.log(`P3_PREFLIGHT_BLOCKED: ${file} not found. Copy .env.p3.preview.example and fill it privately.`);
  process.exit(3);
}
const env = parseEnvFile(file);
let ok = report("vanta preview variables", p3VantaPreviewEnvFailures(env));
if (env.ATHLETE_HOUZE_REPORT_HMAC_SECRET?.trim()) {
  console.log(`  ATHLETE_HOUZE_REPORT_HMAC_SECRET fingerprint: ${p3SecretFingerprint(env.ATHLETE_HOUZE_REPORT_HMAC_SECRET)}`);
}
console.log(`  reporting mode: ${env.ATHLETE_HOUZE_REPORTING_MODE?.trim() || "(unset)"}`);

if (process.argv.includes("--hosted")) {
  const bypass = (process.env.VERCEL_AUTOMATION_BYPASS_SECRET ?? env.VERCEL_AUTOMATION_BYPASS_SECRET)?.trim();
  if (!ok || !bypass) {
    if (!bypass) console.log("  - P3 refused: VERCEL_AUTOMATION_BYPASS_SECRET is missing.");
    ok = false;
  } else {
    const origin = new URL(env.NEXT_PUBLIC_APP_URL.trim()).origin;
    const response = await fetch(`${origin}/api/launch/status`, {
      redirect: "manual",
      headers: { Accept: "application/json", "x-vercel-protection-bypass": bypass },
    });
    console.log(`hosted /api/launch/status: HTTP ${response.status}`);
    const body = response.headers.get("content-type")?.includes("json")
      ? await response.json().catch(() => null)
      : null;
    ok = report(
      "hosted launch status",
      p3LaunchStatusFailures(body, { supabaseRef: env.P3_SUPABASE_PROJECT_REF ?? "", appOrigin: origin }),
    ) && ok;
  }
} else {
  console.log("hosted launch status: NOT RUN (pass --hosted after the founder-approved redeploy)");
}

console.log(ok ? "P3_PREFLIGHT_PASS" : "P3_PREFLIGHT_FAIL");
process.exit(ok ? 0 : 1);
