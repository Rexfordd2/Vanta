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
 *   INTERNAL_READINESS_SECRET must be set. Callers supply a matching Bearer token:
 *     Authorization: Bearer <INTERNAL_READINESS_SECRET>
 *
 *   A missing, empty, or whitespace-only secret rejects every caller. The JSON
 *   body then contains only an unauthorized error and no readiness payload.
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
