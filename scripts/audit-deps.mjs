#!/usr/bin/env node
/**
 * Dependency vulnerability audit (npm audit).
 *
 * Exits non-zero on high/critical findings that are NOT listed in the
 * accepted-risk allowlist (see docs/VANTA_DEPENDENCY_SECURITY_AUDIT.md).
 *
 * Policy:
 * - Development-only advisories may be accepted with documented compensating controls.
 * - Production-runtime remotely exploitable high/critical advisories remain blocking
 *   unless explicitly allowlisted with owner + review date + exposure analysis.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const ALLOWLIST_PATH = resolve(
  process.cwd(),
  "docs/VANTA_DEPENDENCY_SECURITY_ACCEPTED.json"
);

/**
 * @typedef {{ id: string, package: string, note?: string }} AcceptedRisk
 */

function loadAllowlist() {
  if (!existsSync(ALLOWLIST_PATH)) {
    return /** @type {AcceptedRisk[]} */ ([]);
  }
  try {
    const raw = JSON.parse(readFileSync(ALLOWLIST_PATH, "utf8"));
    return Array.isArray(raw.accepted) ? raw.accepted : [];
  } catch {
    console.error("[audit:deps] Failed to parse accepted-risk allowlist.");
    process.exit(1);
  }
}

const jsonResult = spawnSync("npm", ["audit", "--json"], {
  encoding: "utf8",
  shell: true,
  maxBuffer: 20 * 1024 * 1024,
});

let report;
try {
  report = JSON.parse(jsonResult.stdout || "{}");
} catch {
  console.error("[audit:deps] Unable to parse npm audit --json output.");
  process.exit(1);
}

const allowlist = loadAllowlist();
const allowedIds = new Set(allowlist.map((a) => a.id));
const allowedPackages = new Set(allowlist.map((a) => a.package));

const vulns = report.vulnerabilities ?? {};
const blocking = [];
const accepted = [];

for (const [name, entry] of Object.entries(vulns)) {
  const severity = entry?.severity;
  if (severity !== "high" && severity !== "critical") continue;

  const via = Array.isArray(entry.via) ? entry.via : [];
  const advisoryIds = via
    .map((v) => {
      if (typeof v === "string") return null;
      const url = typeof v?.url === "string" ? v.url : "";
      const match = url.match(/GHSA-[a-z0-9-]+/i);
      return match ? match[0].toUpperCase() : null;
    })
    .filter(Boolean);

  const isAccepted =
    allowedPackages.has(name) ||
    advisoryIds.some((id) => allowedIds.has(id.toUpperCase()));

  if (isAccepted) {
    accepted.push({ name, severity, advisoryIds });
  } else {
    blocking.push({ name, severity, advisoryIds, via });
  }
}

// Human-readable npm audit for operators
spawnSync("npm", ["audit", "--audit-level=high"], {
  stdio: "inherit",
  shell: true,
});

console.log("\n[audit:deps] Accepted high/critical (documented):", accepted.length);
for (const row of accepted) {
  console.log(`  - ${row.name} (${row.severity}) ${row.advisoryIds.join(" ") || ""}`);
}

if (blocking.length > 0) {
  console.error("\n[audit:deps] Blocking unresolved high/critical:");
  for (const row of blocking) {
    console.error(`  - ${row.name} (${row.severity}) ${row.advisoryIds.join(" ") || ""}`);
  }
  console.error(
    "Document compensating controls in docs/VANTA_DEPENDENCY_SECURITY_AUDIT.md and allowlist, or remediate."
  );
  process.exit(1);
}

console.log("[audit:deps] No unresolved blocking high/critical advisories.");
process.exit(0);
