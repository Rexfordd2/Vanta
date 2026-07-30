#!/usr/bin/env node
/**
 * Secret scan — flags likely credentials in tracked source (not node_modules).
 * Conservative patterns; review hits manually (false positives possible).
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const patterns = [
  /SUPABASE_SERVICE_ROLE_KEY\s*[:=]\s*['"][A-Za-z0-9._\-]{20,}['"]/,
  /sk_live_[A-Za-z0-9]{20,}/,
  /(?:^|[^A-Za-z0-9_])sk_test_[A-Za-z0-9]{20,}/,
  /whsec_[A-Za-z0-9]{20,}/,
  /-----BEGIN (RSA |OPENSSH )?PRIVATE KEY-----/,
];

const ignoreDirs = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "coverage",
  "test-results",
  "playwright-report",
  "tmp",
  "docs",
]);

function shouldIgnoreFile(rel) {
  if (rel.startsWith("scripts/audit-")) return true;
  if (rel.includes("SECRET_ROTATION")) return true;
  if (rel.startsWith("src/tests/")) return true;
  if (rel.endsWith(".md")) return true;
  return false;
}

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignoreDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (/\.(ts|tsx|js|jsx|mjs|cjs|json|md|env|toml|yml|yaml)$/i.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

let hits = 0;
for (const file of walk(ROOT)) {
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  if (shouldIgnoreFile(rel)) continue;
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    continue;
  }
  for (const re of patterns) {
    if (re.test(text)) {
      console.error(`[secret-scan] possible secret in ${rel}`);
      hits += 1;
      break;
    }
  }
}

try {
  const tracked = execSync("git ls-files", { encoding: "utf8" })
    .split("\n")
    .filter((f) => /(^|\/)\.env(\.|$)/.test(f) && !f.endsWith(".example"));
  for (const f of tracked) {
    console.error(`[secret-scan] tracked env file: ${f}`);
    hits += 1;
  }
} catch {
  // ignore
}

if (hits > 0) {
  console.error(`secret-scan: ${hits} finding(s)`);
  process.exit(1);
}
console.log("secret-scan: clean");
