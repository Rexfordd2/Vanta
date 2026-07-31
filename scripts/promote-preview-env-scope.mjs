#!/usr/bin/env node
/**
 * Promote required Preview env vars into general Preview scope without printing values.
 *
 * Reads from a local secure env file (default: .env.preview.secure), then uses
 * `vercel env add` with stdin. Never logs secret contents.
 *
 * Usage:
 *   node scripts/promote-preview-env-scope.mjs
 *   node scripts/promote-preview-env-scope.mjs --env-file .env.preview.secure
 *
 * Exit:
 *   0 — all required general Preview vars present or successfully added
 *   1 — blocked / failed (operator action required)
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { supabaseProjectRefFromUrl } from "./lib/release-preflight.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

const REQUIRED = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "NEXT_PUBLIC_DEMO_MODE",
  "NEXT_PUBLIC_BILLING_ENABLED",
  "NEXT_PUBLIC_ENABLE_LIVE_CAMERA",
  "INTERNAL_READINESS_SECRET",
  "NEXT_PUBLIC_ANALYTICS_ENDPOINT",
];

/** APP_URL is intentionally omitted from forced Preview promotion — Preview
 * auth must use the deployment origin (see release-preflight Preview checks). */

function loadEnvFile(filePath) {
  const out = {};
  const text = readFileSync(filePath, "utf8");
  for (const line of text.split(/\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i < 1) continue;
    let k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    out[k] = v;
  }
  return out;
}

function parseArgs(argv) {
  let envFile = ".env.preview.secure";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--env-file") envFile = argv[++i] || envFile;
  }
  return { envFile };
}

function listEnvNames() {
  const r = spawnSync("npx", ["vercel", "env", "ls"], {
    encoding: "utf8",
    shell: true,
    cwd: ROOT,
  });
  return `${r.stdout || ""}\n${r.stderr || ""}`;
}

function hasGeneralPreview(listing, name) {
  // Match rows where environments include Preview without a parenthetical branch.
  const lines = listing.split(/\r?\n/);
  for (const line of lines) {
    if (!line.includes(name)) continue;
    // Branch-scoped looks like: Preview (branch-name)
    const hasBranchPreview = /Preview\s*\([^)]+\)/.test(line);
    const hasGeneralPreview = /\bPreview\b/.test(line) && !hasBranchPreview;
    // Also: "Development, Preview, Production"
    const multi =
      /Preview/.test(line) &&
      !/Preview\s*\(/.test(line);
    if (hasGeneralPreview || multi) return true;
  }
  return false;
}

function addPreviewVar(name, value, { sensitive = true } = {}) {
  const args = ["vercel", "env", "add", name, "preview", "--yes", "--force"];
  if (sensitive) args.push("--sensitive");
  const r = spawnSync("npx", args, {
    input: `${value}\n`,
    encoding: "utf8",
    shell: true,
    cwd: ROOT,
  });
  if (r.status !== 0) {
    // Retry with --value (still do not print value).
    const args2 = [
      "vercel",
      "env",
      "add",
      name,
      "preview",
      "--yes",
      "--force",
      "--value",
      value,
    ];
    if (sensitive) args2.push("--sensitive");
    const r2 = spawnSync("npx", args2, {
      encoding: "utf8",
      shell: true,
      cwd: ROOT,
    });
    if (r2.status !== 0) {
      const errText = `${r.stderr || ""}\n${r2.stderr || ""}\n${r.stdout || ""}\n${r2.stdout || ""}`;
      // Redact the value if CLI echoed it.
      const safe = errText.split(value).join("[redacted]");
      console.error(`FAIL  could not add ${name} to general Preview scope`);
      console.error(safe.split(/\r?\n/).filter(Boolean).slice(0, 8).join("\n"));
      return false;
    }
  }
  console.log(`PASS  ensured ${name} in general Preview scope`);
  return true;
}

const { envFile } = parseArgs(process.argv.slice(2));
const abs = resolve(ROOT, envFile);
const localAbs = resolve(ROOT, ".env.local");

if (!existsSync(abs) && !existsSync(localAbs)) {
  console.error("BLOCKED — VERCEL_PREVIEW_ENV_OPERATOR_ACTION_REQUIRED");
  console.error(`Missing local secure env file for silent copy.`);
  console.error("Required general Preview variables:");
  for (const n of REQUIRED) console.error(`  - ${n}`);
  console.error("Existing scope: often branch-only Preview (fix/vanta-mediapipe-production)");
  console.error("Required scope: Preview (all branches / general)");
  console.error(
    "Dashboard: Vercel → athleteledger/vanta → Settings → Environment Variables → add each to Preview (no git branch)."
  );
  process.exit(1);
}

const local = {};
for (const file of [localAbs, abs]) {
  if (!existsSync(file)) continue;
  const loaded = loadEnvFile(file);
  for (const [k, v] of Object.entries(loaded)) {
    if (v && String(v).trim()) local[k] = v;
  }
}
const ref = supabaseProjectRefFromUrl(local.NEXT_PUBLIC_SUPABASE_URL);
if (ref !== "puwjpnmlfwaxtrjtxxsj") {
  console.error("BLOCKED — local Preview env does not target expected Supabase project");
  process.exit(1);
}

// Force safe flags regardless of file drift for feature toggles.
const forced = {
  ...local,
  NEXT_PUBLIC_DEMO_MODE: "false",
  NEXT_PUBLIC_BILLING_ENABLED: "false",
  NEXT_PUBLIC_ENABLE_LIVE_CAMERA: "false",
};

const listing = listEnvNames();
let failed = false;
const missing = [];

for (const name of REQUIRED) {
  if (!forced[name] || !String(forced[name]).trim()) {
    console.error(`FAIL  local file missing value for ${name}`);
    failed = true;
    missing.push(name);
    continue;
  }
  if (hasGeneralPreview(listing, name)) {
    console.log(`PASS  ${name} already present in general Preview scope`);
    continue;
  }
  missing.push(name);
  const sensitive = !name.startsWith("NEXT_PUBLIC_");
  if (!addPreviewVar(name, String(forced[name]), { sensitive })) {
    failed = true;
  }
}

if (failed) {
  console.error("BLOCKED — VERCEL_PREVIEW_ENV_OPERATOR_ACTION_REQUIRED");
  console.error("Variable names needing general Preview scope:");
  for (const n of missing) console.error(`  - ${n}`);
  console.error("Existing scope: branch-specific Preview and/or Production only");
  console.error("Required scope: Preview (general, no git branch filter)");
  console.error(
    "Exact dashboard action: Vercel project Settings → Environment Variables → Create → Environment=Preview → leave Git Branch empty → paste value from operator vault for Supabase project puwjpnmlfwaxtrjtxxsj."
  );
  process.exit(1);
}

console.log("RESULT: general Preview environment scope OK");
process.exit(0);
