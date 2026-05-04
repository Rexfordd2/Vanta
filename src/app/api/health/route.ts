import { resolveDeploymentAppVersion } from "@/lib/server/deployment-version";
import { NextResponse } from "next/server";

/**
 * GET /api/health
 *
 * Lightweight liveness probe — returns 200 as long as the Next.js process
 * is up and responding. Used by:
 *   - Vercel health checks
 *   - Deployment verification (LAUNCH_CHECKLIST.md step 7)
 *   - Live-beta-verification smoke tests
 *
 * Intentionally minimal: no DB call, no auth, no external deps.
 * For deeper readiness (Supabase, Stripe, analytics) use GET /api/internal/readiness.
 */
export async function GET() {
  return NextResponse.json(
    {
      status: "ok",
      service: "vanta",
      appVersion: resolveDeploymentAppVersion(),
      ts: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        // Prevent caching — load balancers need a fresh response every probe.
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    }
  );
}
