#!/usr/bin/env node
/**
 * Public bundle secret scan — fails if service-role or Stripe secret patterns
 * appear under .next/static (after build) or in NEXT_PUBLIC_* misuse in source.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const bad = [
  /sk_live_[A-Za-z0-9]{20,}/,
  /whsec_[A-Za-z0-9]{20,}/,
];

function walk(dir, files = []) {
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else files.push(full);
  }
  return files;
}

const srcHits = [];
function scanSrc(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".next", ".git"].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) scanSrc(full);
    else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      const text = fs.readFileSync(full, "utf8");
      if (
        /NEXT_PUBLIC_[A-Z0-9_]*SERVICE_ROLE|NEXT_PUBLIC_STRIPE_SECRET|NEXT_PUBLIC_[A-Z0-9_]*SECRET_KEY/.test(
          text
        )
      ) {
        srcHits.push(path.relative(ROOT, full));
      }
    }
  }
}
scanSrc(path.join(ROOT, "src"));

if (srcHits.length) {
  console.error("bundle-secret-scan: NEXT_PUBLIC secret misuse:", srcHits);
  process.exit(1);
}

const staticDir = path.join(ROOT, ".next", "static");
if (!fs.existsSync(staticDir)) {
  console.log(
    "bundle-secret-scan: .next/static missing (run next build for full check). Source NEXT_PUBLIC scan: clean."
  );
  process.exit(0);
}

let hits = 0;
for (const file of walk(staticDir)) {
  if (!/\.(js|css)$/.test(file)) continue;
  const text = fs.readFileSync(file, "utf8");
  for (const re of bad) {
    if (re.test(text)) {
      console.error(`[bundle-secret-scan] ${path.relative(ROOT, file)} matched ${re}`);
      hits += 1;
    }
  }
}

if (hits > 0) {
  process.exit(1);
}
console.log("bundle-secret-scan: clean");
