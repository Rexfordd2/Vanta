import type { Metadata } from "next";
import {
  getProductionReadiness,
  type ReadinessCheck,
  type CheckStatus,
} from "@/lib/server/readiness";

export const metadata: Metadata = {
  title: "Production Readiness — Vanta",
  robots: { index: false, follow: false },
};

// Force dynamic so readiness checks run on every request, never from cache.
export const dynamic = "force-dynamic";

// ─── Status badge helpers ────────────────────────────────────────────────────

function statusColor(status: CheckStatus): string {
  if (status === "ok") return "bg-emerald-500/15 text-emerald-400 ring-emerald-500/20";
  if (status === "warn") return "bg-amber-500/15 text-amber-400 ring-amber-500/20";
  return "bg-red-500/15 text-red-400 ring-red-500/20";
}

function statusLabel(status: CheckStatus): string {
  if (status === "ok") return "OK";
  if (status === "warn") return "WARN";
  return "FAIL";
}

function statusIcon(status: CheckStatus): string {
  if (status === "ok") return "✓";
  if (status === "warn") return "⚠";
  return "✗";
}

function overallBanner(
  overall: "ok" | "degraded" | "not_ready",
  warnCount: number
) {
  if (overall === "ok" && warnCount > 0) {
    return {
      styles: "bg-amber-900/40 border-amber-700 text-amber-200",
      labels:
        "No blocking failures — optional configuration is still missing. Review WARN rows before calling this fully launch-ready.",
    };
  }

  const styles = {
    ok: "bg-emerald-900/40 border-emerald-700 text-emerald-300",
    degraded: "bg-amber-900/40 border-amber-700 text-amber-300",
    not_ready: "bg-red-900/40 border-red-700 text-red-300",
  }[overall];

  const labels = {
    ok: "All checks passed (including optional configuration).",
    degraded: "Some checks failed — fix FAIL rows before going live.",
    not_ready: "Critical checks failed — not ready for production.",
  }[overall];

  return { styles, labels };
}

// ─── Check row ───────────────────────────────────────────────────────────────

function CheckRow({ check }: { check: ReadinessCheck }) {
  return (
    <li className="flex items-start gap-4 py-4 border-b border-white/5 last:border-0">
      <span
        className={`mt-0.5 inline-flex shrink-0 items-center justify-center w-14 rounded-md px-2 py-1 text-xs font-semibold ring-1 ring-inset ${statusColor(check.status)}`}
      >
        {statusIcon(check.status)} {statusLabel(check.status)}
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-mono text-white/90 break-words">{check.label}</p>
        <p className="mt-0.5 text-xs text-white/50 break-words">{check.message}</p>
      </div>
    </li>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default async function ReadinessPage() {
  const readiness = await getProductionReadiness();
  const failCount = readiness.checks.filter((c) => c.status === "fail").length;
  const warnCount = readiness.checks.filter((c) => c.status === "warn").length;
  const okCount = readiness.checks.filter((c) => c.status === "ok").length;
  const { styles: bannerStyles, labels: bannerLabel } = overallBanner(
    readiness.overall,
    warnCount
  );

  const warnChecks = readiness.checks.filter((c) => c.status === "warn");

  return (
    <div className="min-h-[calc(100vh-3.25rem)] bg-neutral-950 p-4 text-white sm:p-8">
      <div className="mx-auto max-w-2xl space-y-6">

        {/* Header */}
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Production Readiness</h1>
          <p className="mt-1 text-sm text-white/40">
            Server-side diagnostics · Checked at{" "}
            <time dateTime={readiness.checkedAt}>
              {new Date(readiness.checkedAt).toUTCString()}
            </time>
          </p>
          <p className="mt-3 text-xs text-white/45 leading-relaxed border border-white/10 rounded-lg px-4 py-3 bg-white/[0.03]">
            This page probes <strong className="text-white/70">environment variables</strong> and{" "}
            <strong className="text-white/70">database reachability</strong> from this deployment — it
            does not measure traffic, revenue, or user activity. FAIL = blocking misconfiguration; WARN
            = degraded or optional setup (e.g. Stripe.js key, analytics flush URL).
          </p>
        </div>

        {/* Overall banner */}
        <div className={`rounded-xl border px-5 py-4 ${bannerStyles}`}>
          <p className="font-semibold">{bannerLabel}</p>
          <p className="mt-1 text-sm opacity-70">
            {okCount} passed · {warnCount} warnings · {failCount} failures
          </p>
        </div>

        {/* Check list */}
        <div className="rounded-xl border border-white/10 bg-white/3 px-5">
          <ul className="divide-y divide-white/5">
            {readiness.checks.map((check) => (
              <CheckRow key={check.id} check={check} />
            ))}
          </ul>
        </div>

        {/* Non-blocking warnings — explicit */}
        {warnCount > 0 && (
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-5 py-4 space-y-2">
            <p className="text-sm font-semibold text-amber-200/90">Warnings ({warnCount})</p>
            <p className="text-xs text-white/50">
              These are not counted as FAIL but often explain missing product behavior (e.g. checkout
              button inert, analytics not persisting).
            </p>
            <ul className="text-xs text-white/60 space-y-2 list-none">
              {warnChecks.map((c) => (
                <li key={c.id} className="border-t border-white/5 pt-2 first:border-0 first:pt-0">
                  <span className="font-mono text-amber-200/80">{c.label}</span>
                  <span className="block text-white/45 mt-0.5">{c.message}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Remediation quick-ref */}
        {failCount > 0 && (
          <div className="rounded-xl border border-white/10 bg-white/3 px-5 py-4 space-y-2">
            <p className="text-sm font-semibold text-white/80">Remediation quick-ref (failures)</p>
            <ul className="text-xs text-white/50 space-y-1 list-disc list-inside">
              <li>Set missing Stripe vars in Vercel: <code className="font-mono">STRIPE_SECRET_KEY</code>, <code className="font-mono">STRIPE_PRICE_FOUNDING_COACH_MONTHLY</code>, <code className="font-mono">STRIPE_WEBHOOK_SECRET</code>, <code className="font-mono">NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY</code></li>
              <li>Register webhook in Stripe dashboard → <code className="font-mono">POST /api/webhooks/stripe</code></li>
              <li>Apply migration <code className="font-mono">20260407130000_analytics_events.sql</code> in Supabase SQL editor</li>
              <li>Set <code className="font-mono">NEXT_PUBLIC_ANALYTICS_ENDPOINT=/api/events</code> in Vercel</li>
              <li>Set <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code> in Vercel (server-only — never NEXT_PUBLIC_)</li>
            </ul>
          </div>
        )}

        {/* JSON link */}
        <p className="text-xs text-white/30">
          This page requires an admin JWT (
          <code className="font-mono">{`app_metadata.role === "admin"`}</code>; see middleware).
          Programmatic checks:{" "}
          <code className="font-mono">GET /api/internal/readiness</code> requires{" "}
          <code className="font-mono">Authorization: Bearer …</code>. The route
          stays closed when <code className="font-mono">INTERNAL_READINESS_SECRET</code>{" "}
          is absent.
        </p>
      </div>
    </div>
  );
}
