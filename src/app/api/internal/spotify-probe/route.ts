import { NextResponse } from "next/server";
import { probeSpotifyWebApi } from "@/lib/spotify/spotify-client";
import { isReadinessAuthorised } from "@/lib/server/readiness";

/**
 * GET /api/internal/spotify-probe
 *
 * OAuth + Web API probe (no tokens or secrets in the response).
 * Auth: same Bearer gate as GET /api/internal/readiness when INTERNAL_READINESS_SECRET is set.
 */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;

  if (!isReadinessAuthorised(token)) {
    return NextResponse.json(
      { error: "Unauthorized. Provide a valid Bearer token." },
      { status: 401 }
    );
  }

  const payload = await probeSpotifyWebApi();

  return NextResponse.json(payload, {
    status: 200,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Robots-Tag": "noindex",
    },
  });
}
