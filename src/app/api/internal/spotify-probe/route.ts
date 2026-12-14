import { probeSpotifyWebApi } from "@/lib/spotify/spotify-client";
import { isReadinessAuthorised } from "@/lib/server/readiness";
import { jsonApiOk, jsonApiError } from "@/lib/api/next-json-envelope";
import { FRIENDLY_MESSAGES } from "@/lib/server/api-result-types";
import { logServerFailure } from "@/lib/server/server-observability";

const ROUTE = "GET /api/internal/spotify-probe";

/**
 * GET /api/internal/spotify-probe
 *
 * OAuth + Web API probe (no tokens or secrets in the response).
 * Auth: same fail-closed Bearer gate as GET /api/internal/readiness.
 * The Spotify probe does not run unless INTERNAL_READINESS_SECRET matches.
 */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;

  if (!isReadinessAuthorised(token)) {
    logServerFailure({
      route: ROUTE,
      step: "authorize",
      errorCode: "UNAUTHORIZED",
      message: "Readiness bearer missing or invalid",
    });
    return jsonApiError("UNAUTHORIZED", FRIENDLY_MESSAGES.UNAUTHORIZED, 401);
  }

  try {
    const probe = await probeSpotifyWebApi();
    return jsonApiOk(probe, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch (err) {
    logServerFailure({
      route: ROUTE,
      step: "probe",
      errorCode: "SPOTIFY_AUTH_FAILED",
      message: "probeSpotifyWebApi threw",
      internalCause: err,
    });
    return jsonApiError(
      "SPOTIFY_AUTH_FAILED",
      FRIENDLY_MESSAGES.SPOTIFY_AUTH_FAILED,
      502
    );
  }
}
