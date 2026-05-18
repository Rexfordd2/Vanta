/**
 * Enqueue grading for a rep whose video has been processed (pose in DB or sidecar).
 *
 * The internal worker runs the full pipeline from `processing` through `graded`.
 * For a rep already at `processed` or stuck in `grading`, reset may be required in DB
 * before re-run—this script POSTs the same worker used by production.
 *
 * Usage:
 *   node scripts/grade-processed-rep.mjs <repCaptureId>
 *
 * Requires (same as rep-pipeline-smoke mjs):
 *   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *   NEXT_PUBLIC_APP_URL or VERCEL_URL
 *   INTERNAL_REP_VIDEO_PIPELINE_SECRET
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";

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

function workerUrl() {
  const configured = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim().replace(/\/$/, "");
  if (configured) return `${configured}/api/internal/rep-video-pipeline`;
  const vercel = (process.env.VERCEL_URL ?? "").trim();
  if (vercel) {
    const host = vercel.replace(/^https?:\/\//, "");
    return `https://${host}/api/internal/rep-video-pipeline`;
  }
  const port = (process.env.PORT ?? "3000").trim();
  return `http://127.0.0.1:${port}/api/internal/rep-video-pipeline`;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  loadEnv();
  const repId = process.argv[2];
  if (!repId) {
    console.error("Usage: node scripts/grade-processed-rep.mjs <repCaptureId>");
    process.exit(1);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const secret = (process.env.INTERNAL_REP_VIDEO_PIPELINE_SECRET ?? "").trim();

  if (!url || !key) {
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    process.exit(1);
  }
  if (!secret) {
    console.error("Missing INTERNAL_REP_VIDEO_PIPELINE_SECRET");
    process.exit(1);
  }

  const admin = createClient(url, key);
  const { data: row, error } = await admin
    .from("rep_captures")
    .select("id, analysis_status, session_id, upload_error")
    .eq("id", repId)
    .maybeSingle();

  if (error || !row) {
    console.error(error?.message ?? "Rep not found");
    process.exit(1);
  }

  console.log("Current status:", row.analysis_status);

  const endpoint = workerUrl();
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify({ repCaptureId: repId }),
  });
  const text = await res.text().catch(() => "");
  if (!res.ok) {
    console.error("Worker POST failed", res.status, text.slice(0, 500));
    process.exit(1);
  }
  console.log("Worker accepted. Polling rep_captures…");

  const terminal = new Set([
    "graded",
    "completed",
    "published",
    "needs_review",
    "failed",
    "grading_failed",
  ]);
  const deadline = Date.now() + 300_000;
  while (Date.now() < deadline) {
    const { data: r } = await admin
      .from("rep_captures")
      .select("analysis_status, upload_error, primary_score")
      .eq("id", repId)
      .maybeSingle();

    const st = r?.analysis_status ?? "unknown";
    console.log(new Date().toISOString(), "status=", st, "score=", r?.primary_score ?? "null");

    if (r && terminal.has(r.analysis_status)) {
      const { data: analysis } = await admin
        .from("rep_analyses")
        .select("id, primary_score, score_breakdown")
        .eq("rep_capture_id", repId)
        .maybeSingle();

      console.log("Done. rep_analyses.primary_score=", analysis?.primary_score ?? null);
      if (analysis?.score_breakdown && typeof analysis.score_breakdown === "object") {
        const vg = /** @type {Record<string, unknown>} */ (analysis.score_breakdown).videoGrade;
        if (vg && typeof vg === "object") {
          console.log(
            "videoGrade.sufficient=",
            /** @type {Record<string, unknown>} */ (vg).sufficient,
            "overall_score=",
            /** @type {Record<string, unknown>} */ (vg).overall_score
          );
        }
      }
      process.exit(r.analysis_status === "failed" || r.analysis_status === "grading_failed" ? 1 : 0);
    }
    await sleep(2000);
  }
  console.error("Timeout waiting for terminal status");
  process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
