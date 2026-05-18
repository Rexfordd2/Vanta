import type { NextRequest } from "next/server";
import { runRepVideoPipelineJob } from "@/modules/rep-processing/rep-video-pipeline";
import { FRIENDLY_MESSAGES } from "@/lib/server/api-result-types";
import { logServerFailure } from "@/lib/server/server-observability";
import { jsonApiOk, jsonApiError } from "@/lib/api/next-json-envelope";

function isAuthorised(req: NextRequest): boolean {
  const secret = (process.env.INTERNAL_REP_VIDEO_PIPELINE_SECRET ?? "").trim();
  if (!secret) {
    return false;
  }
  const auth = req.headers.get("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
  return token === secret;
}

const ROUTE = "POST /api/internal/rep-video-pipeline";

/**
 * POST /api/internal/rep-video-pipeline
 *
 * Worker hook to process a rep video with the service role (cron, external runner).
 * Body: { repCaptureId: string }
 *
 * When INTERNAL_REP_VIDEO_PIPELINE_SECRET is set, requires Authorization: Bearer <secret>.
 * When unset, rejects all requests (unsafe to leave open).
 */
export async function POST(req: NextRequest) {
  const secretConfigured = Boolean((process.env.INTERNAL_REP_VIDEO_PIPELINE_SECRET ?? "").trim());
  if (!secretConfigured || !isAuthorised(req)) {
    logServerFailure({
      route: ROUTE,
      step: "authorize",
      userId: null,
      videoId: null,
      errorCode: "UNAUTHORIZED",
      message: "Missing secret or bad bearer token",
    });
    return jsonApiError(
      "UNAUTHORIZED",
      "Not authorized to run this job.",
      401,
      { reason: "internal_secret" }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonApiError("VALIDATION_ERROR", FRIENDLY_MESSAGES.VALIDATION_ERROR, 400, {
      reason: "invalid_json",
    });
  }

  const repCaptureId =
    body &&
    typeof body === "object" &&
    "repCaptureId" in body &&
    typeof (body as { repCaptureId: unknown }).repCaptureId === "string"
      ? (body as { repCaptureId: string }).repCaptureId
      : null;

  if (!repCaptureId) {
    return jsonApiError("VALIDATION_ERROR", FRIENDLY_MESSAGES.VALIDATION_ERROR, 400, {
      reason: "rep_capture_id_required",
    });
  }

  try {
    await runRepVideoPipelineJob(repCaptureId);
    return jsonApiOk({ repCaptureId });
  } catch (err) {
    logServerFailure({
      route: ROUTE,
      step: "pipeline_job",
      userId: null,
      videoId: repCaptureId,
      errorCode: "VIDEO_PROCESSING_FAILED",
      message: "runRepVideoPipelineJob threw",
      internalCause: err,
    });
    return jsonApiError(
      "VIDEO_PROCESSING_FAILED",
      FRIENDLY_MESSAGES.VIDEO_PROCESSING_FAILED,
      500
    );
  }
}
