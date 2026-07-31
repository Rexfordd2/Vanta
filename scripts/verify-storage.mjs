#!/usr/bin/env node
/**
 * verify-storage.mjs
 *
 * Verifies that the Supabase Storage buckets required by the B-02 upload flow
 * exist in the target Supabase project and are configured correctly.
 *
 * Usage:
 *   NEXT_PUBLIC_SUPABASE_URL=<url> SUPABASE_SERVICE_ROLE_KEY=<key> \
 *     node scripts/verify-storage.mjs
 *
 * Or load from .env.local:
 *   npx dotenv -e .env.local -- node scripts/verify-storage.mjs
 *
 * Called automatically by launch-preflight.mjs when both vars are set.
 *
 * Exit codes:
 *   0  All checks passed (warnings may still be printed)
 *   1  One or more checks failed
 *
 * What is verified:
 *   1. Both required buckets exist (rep-videos, rep-thumbnails)
 *   2. Buckets are private, file-size limits match the migration values
 *   3. RLS policy names exist on storage.objects (requires verify_storage_policies RPC;
 *      degrades to a warning if the RPC is not installed)
 *   4. Probe upload → signed URL → delete round-trip with the service role
 *
 * Limitation:
 *   Service-role checks bypass RLS. This script does NOT prove that an athlete
 *   JWT can upload under the path-scoped RLS policy. Complete SHIP §4.2 (real
 *   browser upload on the deployed URL) after this script passes.
 */

import { createClient } from "@supabase/supabase-js";

// ─── Configuration ─────────────────────────────────────────────────────────

const SUPABASE_URL      = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const SERVICE_ROLE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

const EXPECTED_BUCKETS = [
  {
    id: "rep-videos",
    public: false,
    fileSizeLimit: 157_286_400, // 150 MiB — matches migration
    // application/json: MediaPipe pose sidecar `{videoPath}.pose.json`
    allowedMimeTypes: [
      "video/mp4",
      "video/quicktime",
      "video/webm",
      "application/json",
    ],
  },
  {
    id: "rep-thumbnails",
    public: false,
    fileSizeLimit: 10_485_760, // 10 MiB — matches migration
    allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
  },
];

const EXPECTED_POLICIES = [
  "rep_videos_read",
  "rep_videos_insert",
  "rep_videos_update",
  "rep_videos_delete",
  "rep_thumbnails_read",
  "rep_thumbnails_insert",
  "rep_thumbnails_update",
  "rep_thumbnails_delete",
];

// ─── Output helpers ─────────────────────────────────────────────────────────

let passed  = 0;
let failed  = 0;
let warned  = 0;

/** @type {{ label: string, detail: string|null }[]} */
const failureLog = [];

function pass(label) {
  console.log(`  ✅  ${label}`);
  passed++;
}

/**
 * @param {string}      label  One-line description of what failed.
 * @param {string|null} fix    Actionable fix; each \n line is printed as a ↳ continuation.
 */
function fail(label, fix = null) {
  console.error(`  ❌  ${label}`);
  if (fix) {
    for (const line of fix.split("\n")) {
      console.error(`       ↳ ${line}`);
    }
  }
  failed++;
  failureLog.push({ label, fix });
}

function warn(label, detail = null) {
  console.warn(`  ⚠️   ${label}`);
  if (detail) {
    for (const line of detail.split("\n")) {
      console.warn(`       ↳ ${line}`);
    }
  }
  warned++;
}

function section(title) {
  console.log(`\n── ${title} ${"─".repeat(Math.max(0, 60 - title.length))}`);
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  console.log("\nVanta — Supabase Storage verification");
  console.log(`URL  : ${SUPABASE_URL  || "(not set)"}`);
  console.log(`Key  : ${SERVICE_ROLE_KEY ? "(set)" : "(not set)"}`);

  // ── Env guard ──────────────────────────────────────────────────────────────
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    const missingUrl = !SUPABASE_URL;
    const missingKey = !SERVICE_ROLE_KEY;
    console.error("\n  FATAL  Missing required environment variable(s):\n");
    if (missingUrl) {
      console.error("    NEXT_PUBLIC_SUPABASE_URL");
      console.error("       ↳ Set to your Supabase project URL:");
      console.error("           export NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co");
      console.error("       ↳ Find it: Supabase dashboard → Project Settings → API → Project URL\n");
    }
    if (missingKey) {
      console.error("    SUPABASE_SERVICE_ROLE_KEY");
      console.error("       ↳ Set to the service_role secret key (server-only — never expose publicly):");
      console.error("           export SUPABASE_SERVICE_ROLE_KEY=<service-role-key>");
      console.error("       ↳ Find it: Supabase dashboard → Project Settings → API → service_role\n");
    }
    console.error("  If running via preflight, set both in the operator shell before running:");
    console.error("    npm run preflight:closed-beta");
    console.error("  See docs/deployment/ENVIRONMENT.md §4 for the full operator shell setup.\n");
    process.exit(1);
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  // ── 1. Bucket existence and configuration ──────────────────────────────────

  section("1. Bucket existence and configuration");

  let { data: buckets, error: listError } = await supabase.storage.listBuckets();

  if (listError) {
    fail(
      `listBuckets() failed: ${listError.message}`,
      "Possible causes:\n" +
      "  Wrong key  → SUPABASE_SERVICE_ROLE_KEY may be the anon key, not the service_role key.\n" +
      "               Confirm in: Supabase dashboard → Project Settings → API → service_role\n" +
      "  Wrong URL  → NEXT_PUBLIC_SUPABASE_URL may point at a different or non-existent project.\n" +
      "               Confirm in: Supabase dashboard → Project Settings → API → Project URL\n" +
      "  Not deployed → ensure the Supabase project is active and not paused."
    );
    console.error("\n  Cannot continue without bucket list. Exiting.");
    process.exit(1);
  }

  const bucketMap = Object.fromEntries((buckets ?? []).map((b) => [b.id, b]));

  for (const expected of EXPECTED_BUCKETS) {
    const actual = bucketMap[expected.id];

    if (!actual) {
      fail(
        `Bucket "${expected.id}" does not exist`,
        `Apply the initial schema migration to this project:\n` +
        `  supabase/migrations/20260406120000_vanta_initial_schema.sql\n` +
        `Confirm correct project:\n` +
        `  SELECT id FROM storage.buckets WHERE id = '${expected.id}';\n` +
        `If you applied migrations to a different project, point NEXT_PUBLIC_SUPABASE_URL\n` +
        `at the correct one and rerun.`
      );
      continue;
    }

    pass(`Bucket "${expected.id}" exists`);

    if (actual.public !== expected.public) {
      fail(
        `Bucket "${expected.id}" visibility: got public=${actual.public}, expected public=${expected.public}`,
        `Buckets must be private (content served via signed URLs only).\n` +
        `Fix in Supabase dashboard → Storage → ${expected.id} → Edit bucket → disable "Public bucket".\n` +
        `Or re-apply the migration to recreate the bucket with correct settings.`
      );
    } else {
      pass(`Bucket "${expected.id}" is private`);
    }

    if (expected.fileSizeLimit !== null && actual.file_size_limit !== expected.fileSizeLimit) {
      fail(
        `Bucket "${expected.id}" file_size_limit: got ${actual.file_size_limit}, expected ${expected.fileSizeLimit}`,
        `The bucket was created with a different file size limit than the migration specifies.\n` +
        `Fix in Supabase dashboard → Storage → ${expected.id} → Edit bucket → File size limit.\n` +
        `Expected: ${expected.fileSizeLimit} bytes (${expected.fileSizeLimit / 1_048_576} MiB)`
      );
    } else {
      pass(`Bucket "${expected.id}" file_size_limit = ${expected.fileSizeLimit}`);
    }
  }

  // ── 2. RLS policies on storage.objects ────────────────────────────────────

  section("2. Storage RLS policies");

  // Query via the optional verify_storage_policies RPC.
  // If the RPC is not installed, downgrade to a warning — the probe upload in
  // section 3 provides functional verification that the bucket is accessible.
  // The policies themselves are applied by the migration SQL.
  const { data: policies, error: policyError } = await supabase.rpc(
    "verify_storage_policies",
    {}
  );

  if (policyError) {
    const isRpcMissing =
      policyError.code === "42883" ||
      policyError.message?.toLowerCase().includes("does not exist") ||
      policyError.message?.toLowerCase().includes("could not find");

    if (isRpcMissing) {
      warn(
        "RLS policy names — manual verification required",
        `The optional verify_storage_policies RPC is not installed in this project.\n` +
        `Policies applied via the migration SQL are assumed present.\n` +
        `Verify manually with this SQL in the Supabase SQL editor:\n` +
        `  SELECT policyname, cmd FROM pg_policies\n` +
        `  WHERE tablename = 'objects' AND schemaname = 'storage'\n` +
        `  ORDER BY policyname;\n` +
        `Expected policies: ${EXPECTED_POLICIES.join(", ")}\n` +
        `Full details: docs/supabase-storage-ops.md#verification-queries`
      );
    } else {
      fail(
        `RLS policy check failed: ${policyError.message}`,
        "Unexpected error from the verify_storage_policies RPC.\n" +
        "Check Supabase logs or verify manually — see docs/supabase-storage-ops.md."
      );
    }
  } else {
    const foundNames = new Set((policies ?? []).map((r) => r.policyname));
    for (const name of EXPECTED_POLICIES) {
      if (foundNames.has(name)) {
        pass(`Policy "${name}" exists`);
      } else {
        fail(
          `Policy "${name}" not found in pg_policies`,
          `Apply the storage policy migrations if not already done:\n` +
          `  supabase/migrations/20260406120000_vanta_initial_schema.sql (SELECT/INSERT/UPDATE)\n` +
          `  supabase/migrations/20260407150000_storage_delete_policies.sql (DELETE)\n` +
          `Then confirm with:\n` +
          `  SELECT policyname FROM pg_policies WHERE tablename='objects' AND schemaname='storage';`
        );
      }
    }
  }

  // ── 3. Service-role probe: upload → signed URL → delete ───────────────────

  section("3. Service-role probe upload round-trip");

  const PROBE_BUCKET = "rep-videos";
  const PROBE_PATH   = `_verify-probe/${Date.now()}/probe.mp4`;
  const PROBE_BODY   = new Uint8Array([0x00, 0x00, 0x00, 0x18]); // 4-byte stub

  const { error: uploadError } = await supabase.storage
    .from(PROBE_BUCKET)
    .upload(PROBE_PATH, PROBE_BODY, { contentType: "video/mp4", upsert: false });

  if (uploadError) {
    fail(
      `Probe upload to "${PROBE_BUCKET}" failed: ${uploadError.message}`,
      "Common causes:\n" +
      "  Bucket missing     → apply 20260406120000_vanta_initial_schema.sql\n" +
      "  MIME type rejected → bucket allowedMimeTypes may differ from the migration\n" +
      "  Size limit         → probe body is 4 bytes; limit mismatch would be surprising\n" +
      "  Network / auth     → confirm service role key and project URL are correct"
    );
  } else {
    pass(`Probe upload to "${PROBE_BUCKET}" succeeded`);

    // Signed URL
    const { data: signedData, error: signedError } = await supabase.storage
      .from(PROBE_BUCKET)
      .createSignedUrl(PROBE_PATH, 30);

    if (signedError) {
      fail(
        `createSignedUrl failed: ${signedError.message}`,
        "The object was uploaded but a signed URL could not be generated.\n" +
        "Check Supabase Storage configuration and service role permissions."
      );
    } else if (!signedData?.signedUrl) {
      fail("createSignedUrl returned an empty URL", "Unexpected Supabase response.");
    } else {
      pass("createSignedUrl returned a valid URL");
    }

    // Delete (cleanup)
    const { error: deleteError } = await supabase.storage
      .from(PROBE_BUCKET)
      .remove([PROBE_PATH]);

    if (deleteError) {
      fail(
        `Probe cleanup (delete) failed: ${deleteError.message}`,
        "The probe object was uploaded but could not be deleted.\n" +
        "Check that the DELETE RLS policy exists or that the service role has delete access.\n" +
        "Apply: supabase/migrations/20260407150000_storage_delete_policies.sql"
      );
    } else {
      pass("Probe object deleted cleanly");
    }
  }

  // ── Summary ────────────────────────────────────────────────────────────────

  console.log(`\n${"─".repeat(64)}`);
  console.log(`Passed: ${passed}    Warned: ${warned}    Failed: ${failed}`);

  if (failed > 0) {
    const heading = `Failures (${failed})`;
    console.error(`\n── ${heading} ${"─".repeat(Math.max(0, 60 - heading.length))}`);
    failureLog.forEach(({ label, fix }, i) => {
      console.error(`\n  [${i + 1}]  ${label}`);
      if (fix) {
        for (const line of fix.split("\n")) {
          console.error(`         ↳ ${line}`);
        }
      }
    });
    console.error("\n  See docs/supabase-storage-ops.md for full remediation steps.\n");
    process.exit(1);
  }

  if (warned > 0) {
    console.warn(`\n  ⚠️  ${warned} warning(s) — review items above. Buckets and probe upload passed.`);
  }

  console.log("\n  ✓  Storage checks passed (buckets, policies where applicable, service-role probe).");
  console.log("\n  ⚠️  ATHLETE RLS PATH NOT PROVEN: service role bypasses RLS.");
  console.log("     Before sending invites, complete a real athlete upload on the production URL");
  console.log("     and confirm rep_captures.video_path is set. (SHIP §4.2 / §10.1)");
  console.log("");
}

main().catch((err) => {
  console.error("\nUnexpected error:", err);
  process.exit(1);
});
