import { resolveDeploymentAppVersion } from "@/lib/server/deployment-version";
import { hostedDataBinding } from "@/lib/identity/nonproduction-environment-guard.mjs";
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
 * Preview responses add a data-binding class so acceptance can reject a
 * production database before any session is created. The class and violation
 * codes contain no secrets.
 * For deeper readiness (Supabase, Stripe, analytics) use GET /api/internal/readiness.
 */
export async function GET() {
  const previewRuntime =
    process.env.VERCEL_ENV === "preview" || process.env.VERCEL_ENV === "development";
  return NextResponse.json(
    {
      status: "ok",
      service: "vanta",
      appVersion: resolveDeploymentAppVersion(),
      ts: new Date().toISOString(),
      ...(previewRuntime ? { dataBinding: hostedDataBinding(process.env) } : {}),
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
