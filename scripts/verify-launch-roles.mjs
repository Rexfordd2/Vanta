#!/usr/bin/env node
/**
 * verify-launch-roles.mjs
 *
 * Optional closed-beta safeguard: confirm that known Supabase user accounts have
 * the correct trusted app_metadata.role claim before invites are sent.
 *
 * Configure by setting any of these in the operator shell:
 *   LAUNCH_VERIFY_ROLE_COACH_ID    UUID of a user who should have role="coach"
 *   LAUNCH_VERIFY_ROLE_ATHLETE_ID  UUID of a user who should have role="athlete"
 *   LAUNCH_VERIFY_ROLE_ADMIN_ID    UUID of a user who should have role="admin"
 *
 * If none are set the script exits 0 (SKIP) — role checks are still required
 * manually via browser sign-in before invites.
 *
 * Requires (same values as verify-storage.mjs):
 *   NEXT_PUBLIC_SUPABASE_URL    — identifies which Supabase project to query
 *   SUPABASE_SERVICE_ROLE_KEY   — needed for admin.getUserById()
 *
 * Exit codes:
 *   0  All configured checks passed, or nothing to verify
 *   1  One or more checks failed, or required env vars missing when IDs are set
 *
 * See docs/auth-roles-onboarding.md. Authorization reads app_metadata.role only.
 */

import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL     = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

const ROLE_CHECKS = [
  ["LAUNCH_VERIFY_ROLE_COACH_ID",   "coach"],
  ["LAUNCH_VERIFY_ROLE_ATHLETE_ID", "athlete"],
  ["LAUNCH_VERIFY_ROLE_ADMIN_ID",   "admin"],
];

// ─── Output helpers ──────────────────────────────────────────────────────────

let passCount = 0;
let failCount = 0;

/** @type {{ label: string, fix: string }[]} */
const failureLog = [];

function pass(msg) {
  console.log(`  PASS  ${msg}`);
  passCount++;
}

function fail(msg, fix) {
  console.error(`  FAIL  ${msg}`);
  if (fix) {
    for (const line of fix.split("\n")) {
      console.error(`         ↳ ${line}`);
    }
  }
  failCount++;
  failureLog.push({ msg, fix });
}

function skip(msg) {
  console.log(`  SKIP  ${msg}`);
}

// ─── Main ────────────────────────────────────────────────────────────────────

async function main() {
  console.log("\nVanta — launch role verification (optional)");

  const jobs = ROLE_CHECKS.filter(([envName]) =>
    Boolean(process.env[envName]?.trim())
  );

  if (process.env.LAUNCH_REQUIRE_VERIFIED_ROLES === "1" && jobs.length !== ROLE_CHECKS.length) {
    fail("Required QA accounts absent", "All athlete, coach, and admin fixtures must be configured for release verification.");
    process.exit(1);
  }

  if (jobs.length === 0) {
    skip("No LAUNCH_VERIFY_ROLE_* IDs configured — role checks skipped.");
    console.log("       Set any of the following in your shell to enable automated role checks:");
    console.log("         LAUNCH_VERIFY_ROLE_COACH_ID=<supabase-user-uuid>");
    console.log("         LAUNCH_VERIFY_ROLE_ATHLETE_ID=<supabase-user-uuid>");
    console.log("         LAUNCH_VERIFY_ROLE_ADMIN_ID=<supabase-user-uuid>");
    console.log("       Find UUIDs: Supabase dashboard → Authentication → Users → copy UUID.");
    console.log("       Without these, manually confirm roles via browser sign-in before invites.");
    process.exit(0);
  }

  // IDs are configured — both Supabase vars are now required.
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    const missingUrl = !SUPABASE_URL;
    const missingKey = !SERVICE_ROLE_KEY;
    console.error("\n  FATAL  LAUNCH_VERIFY_ROLE_* IDs are set but Supabase credentials are missing:\n");
    if (missingUrl) {
      console.error("    NEXT_PUBLIC_SUPABASE_URL");
      console.error("       ↳ export NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co");
      console.error("       ↳ Find it: Supabase dashboard → Project Settings → API → Project URL\n");
    }
    if (missingKey) {
      console.error("    SUPABASE_SERVICE_ROLE_KEY");
      console.error("       ↳ export SUPABASE_SERVICE_ROLE_KEY=<service-role-key>");
      console.error("       ↳ Find it: Supabase dashboard → Project Settings → API → service_role\n");
    }
    console.error("  Both are required to call admin.getUserById() for role verification.");
    console.error("  Alternatively, unset all LAUNCH_VERIFY_ROLE_* vars to skip these checks.\n");
    process.exit(1);
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  for (const [envName, expectedRole] of jobs) {
    const userId = process.env[envName].trim();
    const label  = `${envName} → role="${expectedRole}"`;

    const { data, error } = await supabase.auth.admin.getUserById(userId);

    if (error) {
      fail(
        `${label}: API error — ${error.message}`,
        `Confirm the independently reviewed account UUID is correct.\n` +
        "Find it: Supabase dashboard → Authentication → Users → copy UUID.\n" +
        `Also confirm NEXT_PUBLIC_SUPABASE_URL points at the correct project.`
      );
      continue;
    }

    const user = data?.user;
    if (!user) {
      fail(
        `${label}: Auth account not found`,
        `Check the UUID value in ${envName} — it may belong to a different project or\n` +
        "have been deleted. Find the correct UUID:\n" +
        "  Supabase dashboard → Authentication → Users → copy UUID"
      );
      continue;
    }

    const actualRole = user.app_metadata?.role;
    if (actualRole !== expectedRole) {
      fail(
        `${label}: unverified trusted role=${JSON.stringify(actualRole)}`,
        `Fix in Supabase dashboard:\n` +
        `  Authentication → Users → verify the independently reviewed server-managed app metadata\n` +
        `  Do not change any roles until the trusted invitation and owner records are verified.\n` +
        `After saving, the user must sign out and back in to refresh their JWT.\n` +
        `Untrusted user_metadata must never be promoted or used for authorization.`
      );
      continue;
    }

    pass(`${label} verified from trusted Auth app_metadata.role`);
  }

  // ── Summary ────────────────────────────────────────────────────────────────

  if (failCount > 0) {
    console.error(`\n── Role check failures (${failCount}) ${"─".repeat(Math.max(0, 42 - String(failCount).length))}`);
    failureLog.forEach(({ msg, fix }, i) => {
      console.error(`\n  [${i + 1}]  ${msg}`);
      if (fix) {
        for (const line of fix.split("\n")) {
          console.error(`         ↳ ${line}`);
        }
      }
    });
    console.error("\n  See docs/auth-roles-onboarding.md for the full role setup guide.\n");
    process.exit(1);
  }

  console.log(`\n  All ${passCount} configured role check${passCount === 1 ? "" : "s"} passed.`);
  process.exit(0);
}

main().catch((err) => {
  console.error("\nUnexpected error:", err);
  process.exit(1);
});
