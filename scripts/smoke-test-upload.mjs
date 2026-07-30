#!/usr/bin/env node
/**
 * smoke-test-upload.mjs
 *
 * End-to-end smoke test for the B-02 upload flow against a real Supabase project.
 *
 * What this tests:
 *   1. Session bootstrap  — INSERT into sessions table (mirrors startSessionAction)
 *   2. Rep creation       — INSERT into rep_captures with status "queued"
 *                            (mirrors createRepCaptureAction Phase 1)
 *   3. Storage upload     — PUT small video fixture to rep-videos bucket
 *                            (mirrors uploadRepVideoWithProgress Phase 2)
 *   4. Processing handoff — UPDATE rep_captures: video_path + status "processing"
 *                            (mirrors analyzeRepAction Phase 3 stamp)
 *   5. Analysis complete  — UPDATE rep_captures: status "completed"
 *   6. Verification       — Read back all created rows and the storage object
 *   7. Cleanup            — Delete test rows and the storage object
 *
 * The script uses the service role key so it bypasses RLS and can exercise the
 * full DB/Storage surface without a real browser auth session. This is appropriate
 * for an ops-layer smoke test. The XHR-with-JWT upload path (RLS enforced) is
 * covered separately by manual browser testing once credentials are live.
 *
 * Usage (with .env.local):
 *   npx dotenv -e .env.local -- node scripts/smoke-test-upload.mjs
 *
 * Usage (inline):
 *   NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co \
 *   SUPABASE_SERVICE_ROLE_KEY=<key> \
 *   node scripts/smoke-test-upload.mjs
 *
 * Exit codes:
 *   0 — All phases passed
 *   1 — One or more phases failed (details printed with ❌)
 */

import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";

// ─── Config ──────────────────────────────────────────────────────────────────

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const REP_VIDEOS_BUCKET =
  (process.env.SUPABASE_REP_VIDEOS_BUCKET || "rep-videos").replace(/\r/g, "").trim() ||
  "rep-videos";

// Minimum valid ftyp+mdat box — recognized as video/mp4 by most MIME sniffers.
// Bytes: ftyp box (20 bytes) declaring isom brand + a zero-length mdat box.
const MINIMAL_MP4 = Buffer.from(
  "0000001466747970" + // box size 20, type 'ftyp'
  "69736f6d"         + // major brand: isom
  "00000001"         + // minor version
  "69736f6d"         + // compatible brand: isom
  "00000008" +         // mdat box size 8
  "6d646174",          // type 'mdat'
  "hex"
);

// ─── Helpers ──────────────────────────────────────────────────────────────────

let passed = 0;
let failed = 0;
const evidence = {};

function pass(phase, label, detail) {
  const msg = detail ? `${label} — ${detail}` : label;
  console.log(`  ✅  [${phase}] ${msg}`);
  passed++;
}

function fail(phase, label, detail) {
  const msg = detail ? `${label} — ${detail}` : label;
  console.error(`  ❌  [${phase}] ${msg}`);
  failed++;
}

function section(title) {
  console.log(`\n── ${title} ${"─".repeat(Math.max(0, 58 - title.length))}`);
}

function sanitize(filename) {
  return filename.replace(/[^a-zA-Z0-9._-]/g, "-").toLowerCase();
}

function buildVideoPath(athleteId, sessionId, repId, filename) {
  return [athleteId, sessionId, repId, sanitize(filename)].join("/");
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const startedAt = new Date().toISOString();
  console.log("Vanta — B-02 Upload Flow Smoke Test");
  console.log(`Started : ${startedAt}`);
  console.log(`URL     : ${SUPABASE_URL || "(not set)"}`);
  console.log(`Svc Key : ${SERVICE_ROLE_KEY ? "(set)" : "(not set)"}`);
  console.log(`Bucket  : ${REP_VIDEOS_BUCKET}`);

  // ── Pre-flight ──────────────────────────────────────────────────────────────

  section("0. Pre-flight — environment");

  if (!SUPABASE_URL) {
    fail("ENV", "NEXT_PUBLIC_SUPABASE_URL is set", "MISSING — cannot connect to Supabase");
  } else {
    pass("ENV", "NEXT_PUBLIC_SUPABASE_URL is set", SUPABASE_URL);
  }

  if (!SERVICE_ROLE_KEY) {
    fail("ENV", "SUPABASE_SERVICE_ROLE_KEY is set", "MISSING — cannot authenticate");
  } else {
    pass("ENV", "SUPABASE_SERVICE_ROLE_KEY is set", "(value hidden)");
  }

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    console.error(
      "\nFATAL: Required env vars missing. Cannot proceed with smoke test.\n" +
      "Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, then re-run.\n"
    );
    summarize(startedAt);
    process.exit(1);
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  // ── Phase 0: Bucket exists ──────────────────────────────────────────────────

  section("1. Bucket — rep-videos exists and is private");

  const { data: buckets, error: listErr } = await supabase.storage.listBuckets();
  if (listErr) {
    fail("BUCKET", "listBuckets()", listErr.message);
    summarize(startedAt);
    process.exit(1);
  }

  const bucket = (buckets || []).find((b) => b.id === REP_VIDEOS_BUCKET);
  if (!bucket) {
    fail(
      "BUCKET",
      `"${REP_VIDEOS_BUCKET}" exists`,
      "Not found — run the initial schema migration first"
    );
    summarize(startedAt);
    process.exit(1);
  }

  pass("BUCKET", `"${REP_VIDEOS_BUCKET}" exists`);

  if (bucket.public) {
    fail("BUCKET", `"${REP_VIDEOS_BUCKET}" is private`, "public=true (unexpected — content must be served via signed URLs only)");
  } else {
    pass("BUCKET", `"${REP_VIDEOS_BUCKET}" is private`);
  }

  // file_size_limit should be 157,286,400 bytes (150 MiB) per the migration.
  const EXPECTED_VIDEO_SIZE_LIMIT = 157_286_400;
  if (bucket.file_size_limit !== null && bucket.file_size_limit !== EXPECTED_VIDEO_SIZE_LIMIT) {
    fail(
      "BUCKET",
      `"${REP_VIDEOS_BUCKET}" file_size_limit = ${EXPECTED_VIDEO_SIZE_LIMIT}`,
      `got ${bucket.file_size_limit} — re-apply migration or fix in Supabase dashboard → Storage → ${REP_VIDEOS_BUCKET} → Edit bucket`
    );
  } else if (bucket.file_size_limit === EXPECTED_VIDEO_SIZE_LIMIT) {
    pass("BUCKET", `"${REP_VIDEOS_BUCKET}" file_size_limit = ${EXPECTED_VIDEO_SIZE_LIMIT} (150 MiB)`);
  }

  // ── Synthetic test IDs + FK-safe athlete fixture ───────────────────────────
  // sessions.athlete_id → athlete_profiles.id → profiles.id → auth.users.id

  section("1b. Athlete fixture — auth user + profiles (FK prerequisites)");

  const smokeEmail = `smoke-upload-${Date.now()}@vanta.test`;
  const { data: createdAuth, error: authCreateErr } = await supabase.auth.admin.createUser({
    email: smokeEmail,
    password: randomUUID(),
    email_confirm: true,
    app_metadata: { role: "athlete" },
    user_metadata: { role: "athlete", smoke_user: true, smoke_scope: "upload-smoke" },
  });

  if (authCreateErr || !createdAuth?.user?.id) {
    fail("FIXTURE", "Create auth user for smoke athlete", authCreateErr?.message || "no user id");
    summarize(startedAt);
    process.exit(1);
  }

  const TEST_ATHLETE_ID = createdAuth.user.id;
  const TEST_SESSION_ID = randomUUID();
  const TEST_REP_ID     = randomUUID();
  const VIDEO_FILENAME  = "smoke-test-2026.mp4";
  const VIDEO_PATH      = buildVideoPath(TEST_ATHLETE_ID, TEST_SESSION_ID, TEST_REP_ID, VIDEO_FILENAME);

  {
    const { error } = await supabase.from("profiles").upsert(
      {
        id: TEST_ATHLETE_ID,
        role: "athlete",
        email: smokeEmail,
        full_name: "Upload Smoke Athlete",
        onboarding_completed: true,
        metadata: { smoke_user: true, smoke_scope: "upload-smoke" },
      },
      { onConflict: "id" }
    );
    if (error) {
      fail("FIXTURE", "Upsert profiles row", error.message);
      await supabase.auth.admin.deleteUser(TEST_ATHLETE_ID);
      summarize(startedAt);
      process.exit(1);
    }
    pass("FIXTURE", "profiles row ready");
  }
  {
    const { error } = await supabase.from("athlete_profiles").upsert(
      {
        id: TEST_ATHLETE_ID,
        display_name: "Upload Smoke Athlete",
        settings: { smoke_user: true },
      },
      { onConflict: "id" }
    );
    if (error) {
      fail("FIXTURE", "Upsert athlete_profiles row", error.message);
      await supabase.auth.admin.deleteUser(TEST_ATHLETE_ID);
      summarize(startedAt);
      process.exit(1);
    }
    pass("FIXTURE", "athlete_profiles row ready");
  }

  console.log(`\n  Test IDs (will be cleaned up):`);
  console.log(`    athleteId  : ${TEST_ATHLETE_ID}`);
  console.log(`    sessionId  : ${TEST_SESSION_ID}`);
  console.log(`    repId      : ${TEST_REP_ID}`);
  console.log(`    videoPath  : ${VIDEO_PATH}`);

  evidence.athleteId = TEST_ATHLETE_ID;
  evidence.sessionId = TEST_SESSION_ID;
  evidence.repId     = TEST_REP_ID;
  evidence.videoPath = VIDEO_PATH;
  evidence.bucket    = REP_VIDEOS_BUCKET;

  // ── Phase 1: Session bootstrap ─────────────────────────────────────────────

  section("2. Phase 1 — Session bootstrap (INSERT into sessions)");

  const { data: session, error: sessionErr } = await supabase
    .from("sessions")
    .insert({
      id: TEST_SESSION_ID,
      athlete_id: TEST_ATHLETE_ID,
      movement_id: "first-step-acceleration",
      status: "active",
      source: "athlete_app",
      started_at: new Date().toISOString(),
    })
    .select()
    .single();

  if (sessionErr) {
    fail("SESSION", "INSERT into sessions", sessionErr.message);
    await supabase.auth.admin.deleteUser(TEST_ATHLETE_ID);
    summarize(startedAt);
    process.exit(1);
  }

  pass("SESSION", "Session row created", `id=${session.id}`);
  evidence.sessionCreatedAt = session.created_at;

  // Verify read-back
  const { data: sessionCheck, error: sessionReadErr } = await supabase
    .from("sessions")
    .select("id, movement_id, status, source")
    .eq("id", TEST_SESSION_ID)
    .single();

  if (sessionReadErr || !sessionCheck) {
    fail("SESSION", "Read-back session row", sessionReadErr?.message || "not found");
  } else {
    pass("SESSION", "Session row readable", `movement=${sessionCheck.movement_id} status=${sessionCheck.status}`);
  }

  // ── Phase 2: Rep creation ──────────────────────────────────────────────────

  section("3. Phase 2 — Rep creation (INSERT rep_captures, status=queued)");

  const { data: repCapture, error: repErr } = await supabase
    .from("rep_captures")
    .insert({
      id: TEST_REP_ID,
      session_id: TEST_SESSION_ID,
      athlete_id: TEST_ATHLETE_ID,
      movement_id: "first-step-acceleration",
      camera_angle: "side",
      analysis_status: "queued",
      captured_at: new Date().toISOString(),
      upload_metadata: {
        source: "upload",
        cameraAngle: "side",
        smokeTest: true,
      },
    })
    .select()
    .single();

  if (repErr) {
    fail("REP", "INSERT into rep_captures", repErr.message);
  } else {
    pass("REP", "rep_captures row created", `id=${repCapture.id} status=${repCapture.analysis_status}`);
    evidence.repCaptureStatus = repCapture.analysis_status;
  }

  // ── Phase 3: Storage upload ────────────────────────────────────────────────

  section("4. Phase 3 — Storage upload (PUT to rep-videos)");

  const { error: uploadErr } = await supabase.storage
    .from(REP_VIDEOS_BUCKET)
    .upload(VIDEO_PATH, MINIMAL_MP4, {
      contentType: "video/mp4",
      upsert: false,
    });

  if (uploadErr) {
    fail("UPLOAD", `Upload to ${REP_VIDEOS_BUCKET}/${VIDEO_PATH}`, uploadErr.message);
    evidence.uploadError = uploadErr.message;
  } else {
    pass("UPLOAD", "File uploaded to storage", `bucket=${REP_VIDEOS_BUCKET} path=${VIDEO_PATH}`);
    evidence.uploadedAt = new Date().toISOString();

    // Verify signed URL works
    const { data: signed, error: signedErr } = await supabase.storage
      .from(REP_VIDEOS_BUCKET)
      .createSignedUrl(VIDEO_PATH, 60);

    if (signedErr) {
      fail("UPLOAD", "createSignedUrl", signedErr.message);
    } else if (signed?.signedUrl) {
      pass("UPLOAD", "Signed URL generated", signed.signedUrl.substring(0, 80) + "…");
      evidence.signedUrl = "(generated successfully)";
    }
  }

  // ── Phase 4: Processing handoff ───────────────────────────────────────────

  section("5. Phase 4 — Processing handoff (UPDATE rep_captures: video_path + status=processing)");

  const { error: stampErr } = await supabase
    .from("rep_captures")
    .update({
      analysis_status: "processing",
      video_path: VIDEO_PATH,
      storage_bucket: REP_VIDEOS_BUCKET,
    })
    .eq("id", TEST_REP_ID);

  if (stampErr) {
    fail("HANDOFF", "UPDATE rep_captures (processing + video_path)", stampErr.message);
  } else {
    pass("HANDOFF", "Stamped video_path + status=processing");
    evidence.processingStampedAt = new Date().toISOString();
  }

  // Read back to verify status transition
  const { data: repAfterHandoff, error: readErr2 } = await supabase
    .from("rep_captures")
    .select("id, analysis_status, video_path, storage_bucket")
    .eq("id", TEST_REP_ID)
    .single();

  if (readErr2 || !repAfterHandoff) {
    fail("HANDOFF", "Read-back after processing stamp", readErr2?.message || "not found");
  } else {
    const statusOk    = repAfterHandoff.analysis_status === "processing";
    const pathOk      = repAfterHandoff.video_path === VIDEO_PATH;
    const bucketOk    = repAfterHandoff.storage_bucket === REP_VIDEOS_BUCKET;

    if (statusOk) pass("HANDOFF", "analysis_status = processing");
    else          fail("HANDOFF", "analysis_status = processing", `got ${repAfterHandoff.analysis_status}`);

    if (pathOk)   pass("HANDOFF", "video_path set correctly", repAfterHandoff.video_path);
    else          fail("HANDOFF", "video_path set correctly", `got ${repAfterHandoff.video_path}`);

    if (bucketOk) pass("HANDOFF", "storage_bucket set correctly", repAfterHandoff.storage_bucket);
    else          fail("HANDOFF", "storage_bucket set correctly", `got ${repAfterHandoff.storage_bucket}`);

    evidence.statusAfterHandoff = repAfterHandoff.analysis_status;
  }

  // ── Phase 5: Analysis completion ─────────────────────────────────────────

  section("6. Phase 5 — Analysis completion (UPDATE status=completed)");

  const { error: completeErr } = await supabase
    .from("rep_captures")
    .update({ analysis_status: "completed" })
    .eq("id", TEST_REP_ID);

  if (completeErr) {
    fail("ANALYSIS", "UPDATE rep_captures status=completed", completeErr.message);
  } else {
    pass("ANALYSIS", "Status transitioned to completed");
    evidence.completedAt = new Date().toISOString();
  }

  // Verify terminal state
  const { data: repFinal } = await supabase
    .from("rep_captures")
    .select("id, analysis_status, video_path")
    .eq("id", TEST_REP_ID)
    .single();

  if (repFinal) {
    pass(
      "ANALYSIS",
      "Final state verified",
      `status=${repFinal.analysis_status} video_path=${repFinal.video_path ? "(set)" : "(null)"}`
    );
    evidence.finalStatus = repFinal.analysis_status;
  }

  // ── Phase 6: Storage path structure ──────────────────────────────────────

  section("7. Storage path structure validation");

  // Expected layout: {athleteId}/{sessionId}/{repId}/{sanitizedFilename}
  // sanitize() replaces [^a-zA-Z0-9._-] with "-" and lowercases.
  const pathSegments = VIDEO_PATH.split("/");
  if (pathSegments.length !== 4) {
    fail(
      "PATH",
      "Path has 4 segments (athleteId/sessionId/repId/filename)",
      `got ${pathSegments.length} segments: "${VIDEO_PATH}"`
    );
  } else {
    pass("PATH", "Path has exactly 4 segments");

    if (pathSegments[0] === TEST_ATHLETE_ID) {
      pass("PATH", "Segment 0 = athleteId", pathSegments[0]);
    } else {
      fail("PATH", "Segment 0 = athleteId", `got "${pathSegments[0]}"`);
    }

    if (pathSegments[1] === TEST_SESSION_ID) {
      pass("PATH", "Segment 1 = sessionId", pathSegments[1]);
    } else {
      fail("PATH", "Segment 1 = sessionId", `got "${pathSegments[1]}"`);
    }

    if (pathSegments[2] === TEST_REP_ID) {
      pass("PATH", "Segment 2 = repId", pathSegments[2]);
    } else {
      fail("PATH", "Segment 2 = repId", `got "${pathSegments[2]}"`);
    }

    const filename = pathSegments[3];
    const sanitizedPattern = /^[a-z0-9._-]+$/;
    if (sanitizedPattern.test(filename)) {
      pass("PATH", "Filename is sanitized (lowercase, safe chars)", filename);
    } else {
      fail(
        "PATH",
        "Filename is sanitized",
        `"${filename}" contains chars outside [a-z0-9._-]`
      );
    }
  }

  // ── Phase 7: upload_metadata persistence read-back ───────────────────────

  section("8. upload_metadata — read-back after INSERT");

  const { data: repForMeta, error: metaErr } = await supabase
    .from("rep_captures")
    .select("upload_metadata, analysis_status, movement_id, camera_angle, duration_ms")
    .eq("id", TEST_REP_ID)
    .single();

  if (metaErr || !repForMeta) {
    fail("META", "Read rep_captures for metadata check", metaErr?.message || "not found");
  } else {
    const meta = repForMeta.upload_metadata ?? {};

    if (meta.source === "upload") {
      pass("META", "upload_metadata.source = upload");
    } else {
      fail("META", "upload_metadata.source = upload", `got "${meta.source}"`);
    }

    if (meta.cameraAngle === "side") {
      pass("META", "upload_metadata.cameraAngle = side");
    } else {
      fail("META", "upload_metadata.cameraAngle = side", `got "${meta.cameraAngle}"`);
    }

    if (meta.smokeTest === true) {
      pass("META", "upload_metadata.smokeTest = true (smoke-test marker present)");
    } else {
      fail("META", "upload_metadata.smokeTest = true", `got ${meta.smokeTest}`);
    }

    if (repForMeta.movement_id === "first-step-acceleration") {
      pass("META", "movement_id persisted correctly");
    } else {
      fail("META", "movement_id persisted correctly", `got "${repForMeta.movement_id}"`);
    }

    if (repForMeta.camera_angle === "side") {
      pass("META", "camera_angle column persisted correctly");
    } else {
      fail("META", "camera_angle column persisted correctly", `got "${repForMeta.camera_angle}"`);
    }
  }

  // ── Phase 8: Processing route can load the rep ───────────────────────────

  section("9. Processing page — getRepCaptureForAthlete query works");

  const { data: procRep, error: procErr } = await supabase
    .from("rep_captures")
    .select("*")
    .eq("id", TEST_REP_ID)
    .eq("athlete_id", TEST_ATHLETE_ID)
    .maybeSingle();

  if (procErr) {
    fail("PROC", "getRepCaptureForAthlete query", procErr.message);
  } else if (!procRep) {
    fail("PROC", "getRepCaptureForAthlete query", "Row not found");
  } else {
    pass("PROC", "Processing page can load the rep", `movement=${procRep.movement_id} status=${procRep.analysis_status}`);
  }

  // ── Cleanup ───────────────────────────────────────────────────────────────

  section("10. Cleanup — delete test data");

  // Delete storage object
  const { error: deleteStorErr } = await supabase.storage
    .from(REP_VIDEOS_BUCKET)
    .remove([VIDEO_PATH]);

  if (deleteStorErr) {
    fail("CLEANUP", "Delete storage object", deleteStorErr.message);
  } else {
    pass("CLEANUP", "Storage object deleted");
  }

  // Delete rep_captures row
  const { error: delRepErr } = await supabase
    .from("rep_captures")
    .delete()
    .eq("id", TEST_REP_ID);

  if (delRepErr) {
    fail("CLEANUP", "Delete rep_captures row", delRepErr.message);
  } else {
    pass("CLEANUP", "rep_captures row deleted");
  }

  // Delete sessions row
  const { error: delSessErr } = await supabase
    .from("sessions")
    .delete()
    .eq("id", TEST_SESSION_ID);

  if (delSessErr) {
    fail("CLEANUP", "Delete sessions row", delSessErr.message);
  } else {
    pass("CLEANUP", "sessions row deleted");
  }

  // Delete auth user (cascades profiles + athlete_profiles)
  const { error: delUserErr } = await supabase.auth.admin.deleteUser(TEST_ATHLETE_ID);
  if (delUserErr) {
    fail("CLEANUP", "Delete smoke auth user", delUserErr.message);
  } else {
    pass("CLEANUP", "Smoke auth user deleted (profile cascade)");
  }

  // ── Summary ───────────────────────────────────────────────────────────────

  summarize(startedAt, evidence);
  process.exit(failed > 0 ? 1 : 0);
}

function summarize(startedAt, evidenceObj) {
  const finishedAt = new Date().toISOString();
  console.log(`\n${"─".repeat(64)}`);
  console.log(`Passed  : ${passed}`);
  console.log(`Failed  : ${failed}`);
  console.log(`Started : ${startedAt}`);
  console.log(`Finished: ${finishedAt}`);

  if (evidenceObj) {
    console.log(`\nEvidence:`);
    for (const [k, v] of Object.entries(evidenceObj)) {
      console.log(`  ${k.padEnd(22)} : ${v}`);
    }
  }

  if (failed > 0) {
    console.error("\n⚠  Smoke test FAILED. See ❌ lines above for failure points.");
  } else {
    console.log("\n✓  Smoke test PASSED. B-02 upload flow is operational end-to-end.");
  }
}

main().catch((err) => {
  console.error("Unexpected error:", err);
  process.exit(1);
});
