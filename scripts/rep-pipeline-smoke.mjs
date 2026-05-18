/**
 * Inspect or drive the rep_captures video pipeline (service role + optional HTTP worker).
 *
 *   node scripts/rep-pipeline-smoke.mjs <repCaptureId>
 *       Print current row (status, upload_error, storage coordinates).
 *
 *   node scripts/rep-pipeline-smoke.mjs <repCaptureId> --enqueue
 *       POST /api/internal/rep-video-pipeline then poll until terminal status.
 *       Requires NEXT_PUBLIC_APP_URL, INTERNAL_REP_VIDEO_PIPELINE_SECRET,
 *       NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
 *
 * Manual curl against a running Next server:
 *
 *   curl -sS -X POST "$NEXT_PUBLIC_APP_URL/api/internal/rep-video-pipeline" \
 *     -H "Authorization: Bearer $INTERNAL_REP_VIDEO_PIPELINE_SECRET" \
 *     -H "Content-Type: application/json" \
 *     -d "{\"repCaptureId\":\"<same-uuid>\"}"
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function loadEnv() {
  for (const name of [".env.local", ".env"]) {
    try {
      const raw = readFileSync(resolve(process.cwd(), name), "utf8");
      for (const line of raw.split("\n")) {
        const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
        if (m && process.env[m[1]] === undefined) {
          process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
        }
      }
      break;
    } catch {
      /* optional */
    }
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** @param {import("@supabase/supabase-js").SupabaseClient} admin */
async function pollUntilTerminal(admin, repId, { maxWaitMs = 300_000 } = {}) {
  const deadline = Date.now() + maxWaitMs;
  const terminal = new Set(["completed", "published", "needs_review", "graded", "failed", "grading_failed"]);
  while (Date.now() < deadline) {
    const { data, error } = await admin
      .from("rep_captures")
      .select("id, analysis_status, upload_error")
      .eq("id", repId)
      .maybeSingle();

    if (error) {
      throw error;
    }

    const status = data?.analysis_status ?? "unknown";
    console.log("[rep-pipeline-smoke]", new Date().toISOString(), "status=", status);

    if (data && terminal.has(data.analysis_status)) {
      return data;
    }
    await sleep(2000);
  }
  throw new Error(`Timeout after ${maxWaitMs}ms waiting for terminal analysis_status`);
}

async function main() {
  loadEnv();
  const argv = process.argv.slice(2).filter((a) => a !== "--enqueue");
  const wantEnqueue = process.argv.includes("--enqueue");
  const repId = argv[0];

  if (!repId) {
    console.error(
      "Usage: node scripts/rep-pipeline-smoke.mjs <repCaptureId> [--enqueue]"
    );
    process.exit(1);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("Need NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
    process.exit(1);
  }

  const admin = createClient(url, key, { auth: { persistSession: false } });

  if (!wantEnqueue) {
    const { data, error } = await admin
      .from("rep_captures")
      .select("id, analysis_status, upload_error, video_path, storage_bucket, upload_metadata")
      .eq("id", repId)
      .maybeSingle();

    if (error) {
      console.error(error);
      process.exit(1);
    }
    console.log(JSON.stringify(data, null, 2));
    return;
  }

  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim().replace(/\/$/, "");
  const secret = (process.env.INTERNAL_REP_VIDEO_PIPELINE_SECRET ?? "").trim();
  if (!base || !secret) {
    console.error(
      "For --enqueue, set NEXT_PUBLIC_APP_URL and INTERNAL_REP_VIDEO_PIPELINE_SECRET"
    );
    process.exit(1);
  }

  const endpoint = `${base}/api/internal/rep-video-pipeline`;
  console.log("[rep-pipeline-smoke] POST", endpoint);

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify({ repCaptureId: repId }),
  });

  const text = await res.text();
  console.log("[rep-pipeline-smoke] worker HTTP", res.status, text.slice(0, 500));

  if (!res.ok) {
    process.exit(1);
  }

  const finalRow = await pollUntilTerminal(admin, repId);
  console.log("[rep-pipeline-smoke] terminal row:", JSON.stringify(finalRow, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
