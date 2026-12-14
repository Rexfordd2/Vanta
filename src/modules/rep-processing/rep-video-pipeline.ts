import { MovementIdSchema } from "@/types/movements";
import type { AnalysisCameraAngle } from "@/types/analysis";
import type { Json } from "@/lib/supabase/database.types";
import type { SupabaseTypedClient } from "@/lib/supabase/types";
import type { InsertDto } from "@/lib/supabase/types";
import { hasSupabaseServiceRoleEnv } from "@/lib/supabase/env-server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { buildRepPoseSidecarPath } from "@/lib/supabase/storage";
import { replacePoseFramesForRep } from "@/lib/supabase/repositories/sessions";
import { runAnalysisForCaptureId } from "@/lib/rep-analysis/run-analysis-for-capture";
import { probeMp4Buffer } from "@/lib/video/mp4-metadata";
import { videoProbeRangeHeader } from "@/lib/video/probe-range";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { after } from "next/server";

const LEASE_MS = 10 * 60 * 1000;

/** Skip a second pipeline entry only if another start happened this recently (double-submit / overlapping tabs). */
const PIPELINE_DEDUP_MS = 8_000;

const TERMINAL = new Set<string>(["completed", "published", "needs_review", "graded"]);

/** A hung range used to wait for the storage proxy's 60s close. */
const VIDEO_PROBE_FETCH_MS = 8_000;

function logStep(repCaptureId: string, step: string, detail?: Record<string, unknown>) {
  console.info(`[rep-video-pipeline] ${step}`, { repCaptureId, ...detail });
}

/**
 * Public origin for calling POST /api/internal/rep-video-pipeline from `after()`.
 * Prefer NEXT_PUBLIC_APP_URL; Vercel sets VERCEL_URL (host only, no scheme).
 */
export function resolveRepVideoPipelineWorkerUrl(): string | null {
  const configured = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim().replace(/\/$/, "");
  if (configured) {
    return `${configured}/api/internal/rep-video-pipeline`;
  }
  const vercel = (process.env.VERCEL_URL ?? "").trim();
  if (vercel) {
    const host = vercel.replace(/^https?:\/\//, "");
    return `https://${host}/api/internal/rep-video-pipeline`;
  }
  if (process.env.NODE_ENV === "development") {
    const port = (process.env.PORT ?? "3000").trim();
    return `http://127.0.0.1:${port}/api/internal/rep-video-pipeline`;
  }
  return null;
}

function mergeMetadataPatch(prev: Json | null, patch: Record<string, unknown>): Json {
  const base =
    prev && typeof prev === "object" && !Array.isArray(prev)
      ? (prev as Record<string, unknown>)
      : {};
  return { ...base, ...patch } as Json;
}

async function patchRepUploadMetadata(
  client: SupabaseTypedClient,
  repCaptureId: string,
  patch: Record<string, unknown>
): Promise<void> {
  const { data: row, error: rErr } = await client
    .from("rep_captures")
    .select("upload_metadata")
    .eq("id", repCaptureId)
    .maybeSingle();

  if (rErr) {
    throw new Error(`Unable to read rep metadata: ${rErr.message}`);
  }

  const next = mergeMetadataPatch(row?.upload_metadata ?? null, patch);

  const { error: uErr } = await client
    .from("rep_captures")
    .update({ upload_metadata: next })
    .eq("id", repCaptureId);

  if (uErr) {
    throw new Error(`Unable to update rep metadata: ${uErr.message}`);
  }
}

function probeErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function fetchBounded(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VIDEO_PROBE_FETCH_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchVideoHeadForProbe(
  client: SupabaseTypedClient,
  repCaptureId: string,
  bucket: string,
  path: string
): Promise<Uint8Array | null> {
  const { data, error } = await client.storage.from(bucket).createSignedUrl(path, 180);
  if (error || !data?.signedUrl) {
    logStep(repCaptureId, "video_probe_signed_url_failed", { message: error?.message });
    return null;
  }

  let contentLength: number | null = null;
  try {
    const head = await fetchBounded(data.signedUrl, { method: "HEAD" });
    if (!head.ok) {
      logStep(repCaptureId, "video_probe_head_failed", { status: head.status });
      return null;
    }
    const parsed = Number(head.headers.get("content-length"));
    if (Number.isFinite(parsed) && parsed > 0) contentLength = parsed;
  } catch (err) {
    logStep(repCaptureId, "video_probe_head_exception", {
      message: probeErrorMessage(err),
    });
    return null;
  }

  const range = contentLength == null ? null : videoProbeRangeHeader(contentLength);
  if (!range) {
    logStep(repCaptureId, "video_probe_length_unknown", {});
    return null;
  }

  try {
    const res = await fetchBounded(data.signedUrl, { headers: { Range: range } });
    if (!res.ok) {
      logStep(repCaptureId, "video_probe_fetch_failed", { status: res.status });
      return null;
    }
    const ab = await res.arrayBuffer();
    return new Uint8Array(ab);
  } catch (err) {
    logStep(repCaptureId, "video_probe_fetch_exception", {
      message: probeErrorMessage(err),
    });
    return null;
  }
}

async function loadPoseFramesFromDb(
  client: SupabaseTypedClient,
  repCaptureId: string
): Promise<LandmarkFrame[]> {
  const { data, error } = await client
    .from("pose_frames")
    .select("frame_index, timestamp_ms, landmarks")
    .eq("rep_capture_id", repCaptureId)
    .order("frame_index", { ascending: true });

  if (error) {
    logStep(repCaptureId, "pose_db_read_error", { message: error.message });
    return [];
  }

  if (!data?.length) return [];

  return data
    .filter(
      (row) =>
        typeof row.frame_index === "number" &&
        row.landmarks !== null &&
        typeof row.landmarks === "object"
    )
    .map((row) => ({
      frameIndex: row.frame_index,
      timestampMs: row.timestamp_ms,
      landmarks: row.landmarks as unknown as LandmarkFrame["landmarks"],
    }));
}

function parsePoseSidecarPayload(raw: string): LandmarkFrame[] {
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) return [];
  const out: LandmarkFrame[] = [];
  for (const item of parsed) {
    if (
      item &&
      typeof item === "object" &&
      "frameIndex" in item &&
      "landmarks" in item &&
      typeof (item as LandmarkFrame).frameIndex === "number" &&
      typeof (item as LandmarkFrame).landmarks === "object"
    ) {
      out.push({
        frameIndex: (item as LandmarkFrame).frameIndex,
        timestampMs:
          typeof (item as LandmarkFrame).timestampMs === "number"
            ? (item as LandmarkFrame).timestampMs
            : 0,
        landmarks: (item as LandmarkFrame).landmarks,
      });
    }
  }
  return out;
}

async function loadPoseFramesFromSidecar(
  client: SupabaseTypedClient,
  bucket: string,
  videoPath: string
): Promise<LandmarkFrame[]> {
  const sidecarPath = buildRepPoseSidecarPath(videoPath);
  const { data, error } = await client.storage.from(bucket).download(sidecarPath);
  if (error || !data) {
    return [];
  }
  try {
    const text = await data.text();
    return parsePoseSidecarPayload(text);
  } catch (e) {
    logStep(sidecarPath, "pose_sidecar_parse_error", {
      message: e instanceof Error ? e.message : String(e),
    });
    return [];
  }
}

function landmarkFramesToInserts(
  frames: LandmarkFrame[]
): Array<Omit<InsertDto<"pose_frames">, "rep_capture_id">> {
  return frames.map((f) => ({
    frame_index: f.frameIndex,
    timestamp_ms: f.timestampMs,
    landmarks: f.landmarks as unknown as Json,
    confidence: {} as Json,
  }));
}

export async function markRepCaptureFailed(
  client: SupabaseTypedClient,
  repCaptureId: string,
  message: string
): Promise<void> {
  const short = message.slice(0, 2000);
  logStep(repCaptureId, "mark_failed", { message: message.slice(0, 240) });
  const { data: row } = await client
    .from("rep_captures")
    .select("upload_metadata")
    .eq("id", repCaptureId)
    .maybeSingle();

  const meta = mergeMetadataPatch(row?.upload_metadata ?? null, {
    processingLeaseUntil: null,
    pipelineFailedAt: new Date().toISOString(),
  });

  await client
    .from("rep_captures")
    .update({
      analysis_status: "failed",
      upload_error: short,
      upload_metadata: meta,
    })
    .eq("id", repCaptureId);
}

/**
 * Server-side video + grading pipeline. Uses service-role client when scheduled via `after()`.
 * Idempotent: respects processing lease; clears pose rows before re-insert from sidecar.
 */
export async function runRepVideoPipelineWithClient(
  client: SupabaseTypedClient,
  repCaptureId: string,
  options: {
    expectedAthleteId?: string;
    poseFramesOverride?: LandmarkFrame[];
  } = {}
): Promise<void> {
  logStep(repCaptureId, "start");

  const { data: rep, error: repErr } = await client
    .from("rep_captures")
    .select("*")
    .eq("id", repCaptureId)
    .maybeSingle();

  if (repErr) {
    throw new Error(`Unable to load rep: ${repErr.message}`);
  }
  if (!rep) {
    throw new Error("Rep not found");
  }

  if (options.expectedAthleteId && rep.athlete_id !== options.expectedAthleteId) {
    throw new Error("Rep ownership mismatch");
  }

  if (TERMINAL.has(rep.analysis_status)) {
    logStep(repCaptureId, "skip_terminal_status", { status: rep.analysis_status });
    return;
  }

  const meta = (rep.upload_metadata ?? {}) as Record<string, unknown>;
  const leaseUntilRaw = meta.processingLeaseUntil;
  const leaseUntil =
    typeof leaseUntilRaw === "string" ? new Date(leaseUntilRaw).getTime() : 0;
  const leaseActive = leaseUntil > Date.now();
  const midPipeline = ["processing", "processed", "grading"].includes(rep.analysis_status);
  const startedRaw = meta.pipelineLastStartedAt;
  const startedMs =
    typeof startedRaw === "string" ? new Date(startedRaw).getTime() : 0;
  const msSinceStart = startedMs > 0 ? Date.now() - startedMs : Number.POSITIVE_INFINITY;
  const recentDuplicateStart =
    midPipeline && leaseActive && msSinceStart < PIPELINE_DEDUP_MS;

  if (recentDuplicateStart) {
    logStep(repCaptureId, "skip_recent_duplicate_pipeline_start", {
      msSinceStart,
      dedupMs: PIPELINE_DEDUP_MS,
    });
    return;
  }

  if (!rep.video_path || !rep.storage_bucket) {
    throw new Error("Rep has no video in storage; cannot run video pipeline.");
  }

  const leaseIso = new Date(Date.now() + LEASE_MS).toISOString();
  await patchRepUploadMetadata(client, repCaptureId, {
    processingLeaseUntil: leaseIso,
    pipelineLastStartedAt: new Date().toISOString(),
  });

  logStep(repCaptureId, "status_processing");
  await client
    .from("rep_captures")
    .update({ analysis_status: "processing", upload_error: null })
    .eq("id", repCaptureId);

  try {
    logStep(repCaptureId, "download_video_head");
    const head = await fetchVideoHeadForProbe(
      client,
      repCaptureId,
      rep.storage_bucket,
      rep.video_path
    );
    let probe: ReturnType<typeof probeMp4Buffer> = {
      durationMs: null,
      width: null,
      height: null,
      fps: null,
    };
    if (head && head.length > 0) {
      probe = probeMp4Buffer(head);
      logStep(repCaptureId, "video_probed", {
        durationMs: probe.durationMs,
        width: probe.width,
        height: probe.height,
      });
    }

    const durationUpdate =
      probe.durationMs != null && rep.duration_ms == null
        ? { duration_ms: probe.durationMs }
        : {};

    await patchRepUploadMetadata(client, repCaptureId, {
      videoProbe: {
        durationMs: probe.durationMs,
        width: probe.width,
        height: probe.height,
        fps: probe.fps,
        probedAt: new Date().toISOString(),
      },
    });

    if (Object.keys(durationUpdate).length > 0) {
      await client.from("rep_captures").update(durationUpdate).eq("id", repCaptureId);
    }

    logStep(repCaptureId, "resolve_pose_frames");
    let poseFrames: LandmarkFrame[] = options.poseFramesOverride ?? [];

    if (poseFrames.length === 0) {
      poseFrames = await loadPoseFramesFromDb(client, repCaptureId);
    }

    if (poseFrames.length === 0) {
      poseFrames = await loadPoseFramesFromSidecar(
        client,
        rep.storage_bucket,
        rep.video_path
      );
      if (poseFrames.length > 0) {
        logStep(repCaptureId, "persist_pose_from_sidecar", { frames: poseFrames.length });
        await replacePoseFramesForRep(
          client,
          repCaptureId,
          landmarkFramesToInserts(poseFrames)
        );
      }
    }

    logStep(repCaptureId, "status_processed");
    await client.from("rep_captures").update({ analysis_status: "processed" }).eq("id", repCaptureId);

    logStep(repCaptureId, "status_grading");
    await client.from("rep_captures").update({ analysis_status: "grading" }).eq("id", repCaptureId);

    const parsedMovement = MovementIdSchema.safeParse(rep.movement_id);
    if (!parsedMovement.success) {
      throw new Error(`Unknown movement: ${rep.movement_id}`);
    }

    const movementId = parsedMovement.data;
    const cameraAngle = (rep.camera_angle ?? "side") as AnalysisCameraAngle;

    await runAnalysisForCaptureId(client, rep.athlete_id, repCaptureId, {
      sessionId: rep.session_id,
      movementId,
      cameraAngle,
      poseFrames: poseFrames.length > 0 ? poseFrames : undefined,
    });

    await patchRepUploadMetadata(client, repCaptureId, {
      processingLeaseUntil: null,
      pipelineCompletedAt: new Date().toISOString(),
    });

    logStep(repCaptureId, "complete");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Video pipeline failed unexpectedly.";
    console.error("[rep-video-pipeline] failed", { repCaptureId, message: msg });

    const { data: row } = await client
      .from("rep_captures")
      .select("analysis_status")
      .eq("id", repCaptureId)
      .maybeSingle();

    if (row?.analysis_status !== "grading_failed") {
      await markRepCaptureFailed(client, repCaptureId, msg);
    }
    throw err;
  }
}

export function scheduleRepVideoPipeline(repCaptureId: string): void {
  after(async () => {
    try {
      if (!hasSupabaseServiceRoleEnv()) {
        console.error(
          "[rep-video-pipeline] background job skipped: SUPABASE_SERVICE_ROLE_KEY missing"
        );
        return;
      }

      const secret = (process.env.INTERNAL_REP_VIDEO_PIPELINE_SECRET ?? "").trim();
      const workerUrl = resolveRepVideoPipelineWorkerUrl();

      if (secret && workerUrl) {
        logStep(repCaptureId, "enqueue_via_http_worker", { workerHost: new URL(workerUrl).host });
        try {
          const res = await fetch(workerUrl, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${secret}`,
            },
            body: JSON.stringify({ repCaptureId }),
          });
          const bodyText = await res.text().catch(() => "");
          if (!res.ok) {
            console.error("[scheduleRepVideoPipeline] http worker non-ok, falling back inline", {
              repCaptureId,
              status: res.status,
              body: bodyText.slice(0, 500),
            });
            await runRepVideoPipelineJob(repCaptureId);
          } else {
            logStep(repCaptureId, "enqueue_via_http_worker_ok");
          }
        } catch (fetchErr) {
          console.error("[scheduleRepVideoPipeline] http worker fetch failed, falling back inline", {
            repCaptureId,
            error: fetchErr,
          });
          await runRepVideoPipelineJob(repCaptureId);
        }
        return;
      }

      if (!secret && workerUrl) {
        logStep(repCaptureId, "enqueue_inline_after_no_pipeline_secret", {
          hint: "set INTERNAL_REP_VIDEO_PIPELINE_SECRET to use a separate worker invocation",
        });
      } else if (!workerUrl) {
        logStep(repCaptureId, "enqueue_inline_after_no_public_origin", {
          hint: "set NEXT_PUBLIC_APP_URL or deploy on Vercel (VERCEL_URL) for http worker routing",
        });
      }

      logStep(repCaptureId, "enqueue_inline_after");
      await runRepVideoPipelineJob(repCaptureId);
    } catch (e) {
      console.error("[scheduleRepVideoPipeline]", repCaptureId, e);
    }
  });
}

/**
 * Internal/cron entry: run pipeline with service role (no per-user session).
 */
export async function runRepVideoPipelineJob(repCaptureId: string): Promise<void> {
  if (!hasSupabaseServiceRoleEnv()) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured.");
  }
  const admin = getSupabaseAdminClient();
  await runRepVideoPipelineWithClient(admin, repCaptureId, {});
}
