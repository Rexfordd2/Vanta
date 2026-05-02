#!/usr/bin/env node
/**
 * smoke-check.mjs
 *
 * Read-only staging smoke helper:
 *   - GET /api/health
 *   - GET /api/launch/status
 *   - Optional GET /api/internal/readiness (Bearer if INTERNAL_READINESS_SECRET set)
 *
 * Inputs:
 *   STAGING_BASE_URL            required, e.g. https://staging.vanta.app
 *   INTERNAL_READINESS_SECRET   optional Bearer token for readiness endpoint
 *
 * Flags:
 *   --allow-staged
 *     If closedBeta.status is "blocked", prints blockers but exits 0.
 *
 * Exit codes:
 *   0  Smoke checks completed with no fatal gate
 *   1  Endpoint/probe failure, malformed payload, or blocked closed beta (default)
 */

const args = new Set(process.argv.slice(2));
const allowStaged = args.has("--allow-staged");

const rawBaseUrl = process.env.STAGING_BASE_URL?.trim();
const readinessSecret = process.env.INTERNAL_READINESS_SECRET?.trim();

let failCount = 0;
let warnCount = 0;
let passCount = 0;
let blockedClosedBeta = false;
let blockedClosedBetaRecorded = false;

function pass(msg) {
  passCount++;
  console.log(`  PASS  ${msg}`);
}

function warn(msg) {
  warnCount++;
  console.log(`  WARN  ${msg}`);
}

function fail(msg, fix = null) {
  failCount++;
  console.log(`  FAIL  ${msg}`);
  if (fix) {
    for (const line of fix.split("\n")) {
      console.log(`         ↳ ${line}`);
    }
  }
}

function section(title) {
  console.log(`\n-- ${title}`);
}

async function fetchJson(url, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { Accept: "application/json", ...(init.headers ?? {}) },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Keep null; caller decides whether body shape is required.
  }
  return { res, text, json };
}

function normalizeBaseUrl(raw) {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (!/^https?:$/.test(u.protocol)) return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

function printList(items, prefix) {
  if (!Array.isArray(items) || items.length === 0) {
    console.log(`    - (none)`);
    return;
  }
  for (const item of items) {
    console.log(`    - ${prefix}${item}`);
  }
}

function normalizeLaunchStatusPayload(json) {
  if (!json || typeof json !== "object") {
    return null;
  }

  const missing = [];
  if (!json.deployment || typeof json.deployment !== "object") {
    missing.push("deployment");
  }
  if (!json.billing || typeof json.billing !== "object") {
    missing.push("billing");
  }
  if (missing.length > 0) {
    return { ok: false, missing, payload: null };
  }

  const deployment = json.deployment;
  const billing = json.billing;
  const analysis = json.analysis ?? null;
  const storage = json.storage ?? null;
  const coachBeta = json.coachBeta ?? null;
  const existingClosedBeta = json.closedBeta ?? null;

  const blockers = Array.isArray(existingClosedBeta?.blockers)
    ? [...existingClosedBeta.blockers]
    : [];
  const staged = Array.isArray(existingClosedBeta?.staged)
    ? [...existingClosedBeta.staged]
    : [];
  const legacyNotices = [];

  if (!existingClosedBeta || typeof existingClosedBeta !== "object") {
    const demoModeSetting = deployment.demoModeSetting;
    const demoMode = deployment.demoMode;
    if (demoModeSetting !== "false" || demoMode === true) {
      blockers.push('Demo mode is not explicitly "false".');
    }
    if (typeof billing.status === "string" && billing.status !== "ready") {
      staged.push(`Billing status is ${billing.status}.`);
    }
    legacyNotices.push(
      "closedBeta is missing in launch/status payload; using compatibility fallback."
    );
  }

  if (!analysis || typeof analysis.sourceStatus !== "string") {
    staged.push("Analysis source status unavailable in payload.");
    legacyNotices.push(
      "analysis.sourceStatus missing; update deployment for full operator diagnostics."
    );
  }

  if (!storage || typeof storage.configured !== "boolean") {
    staged.push("Storage status unavailable in payload.");
    legacyNotices.push(
      "storage status missing; update deployment for full operator diagnostics."
    );
  }

  if (
    !coachBeta ||
    typeof coachBeta.commentsDependency !== "string" ||
    typeof coachBeta.reviewPublishDependency !== "string"
  ) {
    staged.push("Coach beta dependency status unavailable in payload.");
    legacyNotices.push(
      "coachBeta dependency status missing; update deployment for full operator diagnostics."
    );
  }

  const closedBetaStatus =
    existingClosedBeta?.status === "ready" || existingClosedBeta?.status === "blocked"
      ? existingClosedBeta.status
      : blockers.length > 0
        ? "blocked"
        : "ready";

  return {
    ok: true,
    missing: [],
    payload: {
      deployment,
      billing,
      analysis: {
        sourceStatus:
          typeof analysis?.sourceStatus === "string"
            ? analysis.sourceStatus
            : "unknown",
      },
      storage: {
        configured:
          typeof storage?.configured === "boolean" ? storage.configured : null,
        expectedBuckets: Array.isArray(storage?.expectedBuckets)
          ? storage.expectedBuckets
          : [],
      },
      coachBeta: {
        commentsDependency:
          typeof coachBeta?.commentsDependency === "string"
            ? coachBeta.commentsDependency
            : "unknown",
        reviewPublishDependency:
          typeof coachBeta?.reviewPublishDependency === "string"
            ? coachBeta.reviewPublishDependency
            : "unknown",
      },
      closedBeta: {
        status: closedBetaStatus,
        blockers,
        staged,
      },
      legacyNotices,
    },
  };
}

async function main() {
  console.log("\nVanta staging smoke check (read-only)");
  console.log(`Time: ${new Date().toISOString()}`);

  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  if (!baseUrl) {
    fail(
      "STAGING_BASE_URL is missing or invalid.",
      "Set an origin URL in your shell, for example:\n" +
        '  $env:STAGING_BASE_URL = "https://staging.vanta.app"'
    );
    process.exit(1);
  }
  pass(`Using STAGING_BASE_URL=${baseUrl}`);

  section("1) GET /api/health");
  try {
    const { res, json } = await fetchJson(`${baseUrl}/api/health`);
    if (res.status === 200 && json?.status === "ok") {
      pass(`health ok (${res.status})`);
    } else {
      fail(
        `health probe returned ${res.status} (expected 200 + { status: "ok" })`
      );
    }
  } catch (err) {
    fail(`health probe failed: ${String(err)}`);
  }

  section("2) GET /api/launch/status");
  let launchStatus = null;
  try {
    const { res, json } = await fetchJson(`${baseUrl}/api/launch/status`);
    if (!res.ok || !json) {
      fail(`launch/status probe returned ${res.status} or non-JSON payload`);
    } else {
      const normalized = normalizeLaunchStatusPayload(json);
      if (!normalized || !normalized.ok || !normalized.payload) {
        fail(
          `launch/status payload missing required keys: ${
            normalized?.missing?.join(", ") ?? "unknown"
          }.`
        );
      } else {
        launchStatus = normalized.payload;
        pass(`launch/status ok (${res.status})`);

        if (launchStatus.legacyNotices.length > 0) {
          for (const notice of launchStatus.legacyNotices) {
            warn(notice);
          }
        }

        console.log("  Deployment:");
        console.log(`    - demoMode: ${launchStatus.deployment.demoMode}`);
        console.log(
          `    - demoModeSetting: ${launchStatus.deployment.demoModeSetting}`
        );
        console.log(
          `    - authGatingStatus: ${launchStatus.deployment.authGatingStatus ?? "unknown"}`
        );
        console.log(
          `    - configuredAppOrigin: ${
            launchStatus.deployment.configuredAppOrigin ?? "null"
          }`
        );
      console.log(
        `    - appVersion: ${launchStatus.deployment.appVersion ?? "null"}`
      );
        console.log(
          `    - supabaseProjectHost: ${
            launchStatus.deployment.supabaseProjectHost ?? "null"
          }`
        );

        console.log("  Billing:");
        console.log(`    - status: ${launchStatus.billing.status}`);
        console.log(
          `    - checkoutSessionConfigured: ${launchStatus.billing.checkoutSessionConfigured}`
        );
        console.log(
          `    - webhookConfigured: ${launchStatus.billing.webhookConfigured}`
        );

        console.log("  Analysis:");
        console.log(`    - sourceStatus: ${launchStatus.analysis.sourceStatus}`);

        console.log("  Storage:");
        console.log(
          `    - configured: ${
            launchStatus.storage.configured === null
              ? "unknown"
              : launchStatus.storage.configured
          }`
        );
        console.log("    - expectedBuckets:");
        printList(launchStatus.storage.expectedBuckets, "");

        console.log("  Coach beta dependencies:");
        console.log(
          `    - commentsDependency: ${launchStatus.coachBeta.commentsDependency}`
        );
        console.log(
          `    - reviewPublishDependency: ${launchStatus.coachBeta.reviewPublishDependency}`
        );

        console.log("  Closed beta status:");
        console.log(`    - status: ${launchStatus.closedBeta.status}`);
        console.log("    - blockers:");
        printList(launchStatus.closedBeta.blockers, "");
        console.log("    - staged:");
        printList(launchStatus.closedBeta.staged, "");

        if (launchStatus.closedBeta.status === "blocked") {
          blockedClosedBeta = true;
          blockedClosedBetaRecorded = true;
          fail("closedBeta.status is blocked.");
        } else {
          pass("closedBeta.status is ready.");
        }
      }
    }
  } catch (err) {
    fail(`launch/status probe failed: ${String(err)}`);
  }

  section("3) GET /api/internal/readiness (optional)");
  try {
    const headers = {};
    if (readinessSecret) headers.Authorization = `Bearer ${readinessSecret}`;

    const { res, json } = await fetchJson(
      `${baseUrl}/api/internal/readiness`,
      { headers }
    );

    if (res.status === 401) {
      if (readinessSecret) {
        if (launchStatus?.deployment?.internalReadinessAuth === "open") {
          fail(
            "readiness returned 401 even though launch/status reports internalReadinessAuth=open."
          );
        } else {
          warn(
            "readiness returned 401 with provided INTERNAL_READINESS_SECRET."
          );
          warn(
            "Likely cause: shell INTERNAL_READINESS_SECRET does not match deployed INTERNAL_READINESS_SECRET."
          );
        }
      } else {
        warn(
          "readiness returned 401 and no INTERNAL_READINESS_SECRET was provided; skipping readiness details."
        );
      }
    } else if (!res.ok) {
      fail(`readiness probe returned ${res.status}.`);
    } else if (!json || !Array.isArray(json.checks)) {
      fail("readiness payload missing checks[] array.");
    } else {
      pass(`readiness ok (${res.status})`);
      const fails = json.checks.filter((c) => c.status === "fail");
      const warns = json.checks.filter((c) => c.status === "warn");
      console.log(`  Readiness overall: ${json.overall}`);
      console.log(`  Readiness checks: ${json.checks.length} total, ${fails.length} fail, ${warns.length} warn`);

      if (fails.length > 0) {
        console.log("  Failing readiness checks:");
        for (const c of fails) {
          console.log(`    - ${c.id}: ${c.message}`);
        }
      }
      if (warns.length > 0) {
        console.log("  Warn readiness checks:");
        for (const c of warns) {
          console.log(`    - ${c.id}: ${c.message}`);
        }
      }
    }
  } catch (err) {
    fail(`readiness probe failed: ${String(err)}`);
  }

  console.log("\n------------------------------------------------------------");
  console.log(`Roll-up: ${passCount} PASS  ${warnCount} WARN  ${failCount} FAIL`);

  if (blockedClosedBeta && allowStaged) {
    if (blockedClosedBetaRecorded && failCount > 0) {
      failCount--;
    }
    warn(
      "closedBeta.status is blocked, but --allow-staged is set; returning exit 0."
    );
  } else if (blockedClosedBeta) {
    console.log("\nRESULT: FAIL — closed beta is blocked.");
    process.exit(1);
  }

  if (failCount > 0) {
    console.log("\nRESULT: FAIL — smoke probe encountered failures.");
    process.exit(1);
  }

  if (launchStatus?.closedBeta?.staged?.length > 0) {
    console.log("\nRESULT: PASS WITH STAGED ITEMS — review staged items above.");
    process.exit(0);
  }

  console.log("\nRESULT: PASS — staging smoke probe clean.");
  process.exit(0);
}

main().catch((err) => {
  console.error("\nUnexpected error:", err);
  process.exit(1);
});
