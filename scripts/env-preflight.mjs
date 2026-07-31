#!/usr/bin/env node
/**
 * Environment preflight CLI — validates Preview/Production/local env hygiene
 * without printing secret values.
 *
 * Usage:
 *   npm run preflight:env -- --mode preview
 *   npm run preflight:env -- --mode production
 *   npm run preflight:env -- --mode local --env-file .env.local
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  runReleaseEnvPreflight,
  formatReleaseEnvPreflight,
} from "./lib/release-preflight.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

function parseArgs(argv) {
  const out = { mode: "local", envFile: null, requireReadiness: null };
  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--mode") out.mode = argv[++i] || "local";
    else if (a.startsWith("--mode=")) out.mode = a.slice("--mode=".length);
    else if (a === "--env-file") out.envFile = argv[++i] || null;
    else if (a.startsWith("--env-file="))
      out.envFile = a.slice("--env-file=".length);
    else if (a === "--require-readiness") out.requireReadiness = true;
    else if (a === "--no-require-readiness") out.requireReadiness = false;
    else if (!a.startsWith("-")) positionals.push(a);
  }
  // Windows/npm sometimes strips `--mode`/`--env-file` labels and leaves values.
  for (const p of positionals) {
    if (["preview", "production", "local"].includes(p)) out.mode = p;
    else if (!out.envFile) out.envFile = p;
  }
  if (!["preview", "production", "local"].includes(out.mode)) {
    console.error(
      `Unknown mode "${out.mode}". Use preview | production | local.`
    );
    process.exit(2);
  }
  return out;
}

function loadEnvFile(filePath, target) {
  if (!existsSync(filePath)) {
    console.error(`FAIL  env file not found`);
    process.exit(1);
  }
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
    if (!(k in target) || target[k] === undefined || target[k] === "") {
      target[k] = v;
    }
  }
}

const args = parseArgs(process.argv.slice(2));
const env = { ...process.env };

if (args.envFile) {
  loadEnvFile(resolve(ROOT, args.envFile), env);
}

const result = runReleaseEnvPreflight({
  mode: args.mode,
  env,
  requireReadinessSecret:
    args.requireReadiness === null
      ? args.mode !== "local"
      : args.requireReadiness,
});

console.log(formatReleaseEnvPreflight(result));
process.exit(result.ok ? 0 : 1);
