import { NextResponse } from "next/server";
import { getLaunchStatusPayload } from "@/lib/server/launch-status";

/**
 * GET /api/launch/status
 *
 * Safe, public JSON for operators and smoke tests. Exposes only booleans,
 * hosts/origins (from public env), and timestamps — never secret values. Pairs with:
 *   - Stripe: set env vars per .env.local.example
 *   - Analytics: NEXT_PUBLIC_ANALYTICS_ENDPOINT=/api/events
 */
export async function GET() {
  const body = getLaunchStatusPayload();
  return NextResponse.json(body, {
    status: 200,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Robots-Tag": "noindex",
    },
  });
}
