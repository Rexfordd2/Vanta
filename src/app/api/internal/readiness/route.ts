import { NextResponse } from "next/server";
import {
  getProductionReadiness,
  isReadinessAuthorised,
} from "@/lib/server/readiness";

/**
 * GET /api/internal/readiness
 *
 * Returns production readiness diagnostics as JSON.
 * Never exposes raw secret values — only boolean presence flags and messages.
 *
 * Auth:
 *   If INTERNAL_READINESS_SECRET is set in the environment, callers must
 *   supply a matching Bearer token via the Authorization header:
 *     Authorization: Bearer <INTERNAL_READINESS_SECRET>
 *
 *   If the env var is absent the endpoint is open (dev / unrestricted internal use).
 *
 * Usage:
 *   curl -H "Authorization: Bearer <secret>" https://your-domain/api/internal/readiness
 */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : null;

  if (!isReadinessAuthorised(token)) {
    return NextResponse.json(
      { error: "Unauthorized. Provide a valid Bearer token." },
      { status: 401 }
    );
  }

  const readiness = await getProductionReadiness();

  return NextResponse.json(readiness, {
    status: 200,
    headers: {
      // Prevent caching — readiness state must be fresh on each request.
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Robots-Tag": "noindex",
    },
  });
}
