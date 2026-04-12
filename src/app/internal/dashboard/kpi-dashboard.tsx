"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { track, getLocalKpis } from "@/lib/analytics";
import {
  loadCoachWorkspaceState,
  getAthleteSummaries,
  getDashboardData,
  resetCoachWorkspaceState,
} from "@/lib/coach-workspace";
import { resetDemoAthleteState } from "@/lib/demo-athlete-session";
import { FLAGS } from "@/config/feature-flags";
import type { CoachWorkspaceState } from "@/lib/coach-workspace";
import type { AnalyticsAggregates } from "@/lib/analytics-aggregates";
import { SkeletonPage } from "@/components/ui/skeleton";
import {
  getInternalDatabaseAnalyticsAction,
  type InternalDbAnalyticsResult,
} from "./actions";

// ─── Types ────────────────────────────────────────────────────────────────────

interface KpiStat {
  label: string;
  value: string | number;
  note?: string;
  highlight?: "green" | "amber" | "red" | "blue" | "neutral";
}

// ─── Derived KPIs from coach workspace ───────────────────────────────────────

function deriveWorkspaceKpis(ws: CoachWorkspaceState) {
  const dashboard = getDashboardData(ws);
  const summaries = getAthleteSummaries(ws);

  const allReps = ws.reps;
  const avgScore =
    allReps.length > 0
      ? Math.round(
          allReps.reduce((s, r) => s + r.result.totalScore, 0) / allReps.length
        )
      : null;

  const retryReps = allReps.filter((r) => r.result.notes.some((n) => n.includes("retry") || n.toLowerCase().includes("upload")));
  const retryRate =
    allReps.length > 0
      ? Math.round((retryReps.length / allReps.length) * 100)
      : null;

  const avgDelta =
    summaries.length > 0
      ? Math.round(
          summaries.reduce((s, a) => s + a.deltaFromBaseline, 0) /
            summaries.length
        )
      : null;

  return {
    activeCoaches: 1,
    activeAthletes: ws.athletes.length,
    clipsUploaded: allReps.length,
    pendingReviews: dashboard.pendingReviewCount,
    missionCompletionRate: dashboard.missionCompletionRate,
    avgScore,
    retryRate,
    avgDelta,
    commonFaults: dashboard.commonFaults,
    fastestImprovers: dashboard.fastestImprovers.map((s) => ({
      name: s.athlete.name,
      delta: s.deltaFromBaseline,
      score: s.bestScore,
    })),
    lowConsistency: dashboard.lowConsistencyAthletes.map((s) => ({
      name: s.athlete.name,
      index: s.consistencyIndex,
    })),
  };
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function highlightClass(h?: KpiStat["highlight"]) {
  switch (h) {
    case "green":
      return "text-signal-green";
    case "amber":
      return "text-signal-amber";
    case "red":
      return "text-signal-red";
    case "blue":
      return "text-signal-blue";
    default:
      return "text-vanta-white";
  }
}

function StatCard({ label, value, note, highlight }: KpiStat) {
  return (
    <div className="surface rounded-sm border border-vanta-steel/60 p-5">
      <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke mb-2">
        {label}
      </p>
      <p className={`text-3xl font-bold tabular-nums ${highlightClass(highlight)}`}>
        {value}
      </p>
      {note && (
        <p className="mt-1.5 text-xs text-vanta-smoke leading-relaxed">{note}</p>
      )}
    </div>
  );
}

function SectionHeader({ title }: { title: string }) {
  return (
    <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke mb-4">
      {title}
    </p>
  );
}

function ResetButton() {
  const [done, setDone] = useState(false);

  function handleReset() {
    resetCoachWorkspaceState();
    resetDemoAthleteState();
    track("demo_reset", { source: "coach" });
    setDone(true);
    setTimeout(() => {
      window.location.reload();
    }, 800);
  }

  return (
    <button
      type="button"
      onClick={handleReset}
      disabled={done}
      aria-busy={done}
      className="rounded-sm border border-signal-red/30 bg-signal-red/5 px-4 py-2 font-mono text-xs uppercase tracking-widest text-signal-red transition-colors hover:bg-signal-red/10 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
    >
      {done ? "Resetting…" : "Reset Demo Data"}
    </button>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

// ─── Shared header / loading shell ───────────────────────────────────────────

function DashboardShell({
  mode,
  children,
  showReset = false,
}: {
  mode: string;
  children: React.ReactNode;
  showReset?: boolean;
}) {
  return (
    <div className="min-h-screen bg-vanta-black">
      <div className="border-b border-vanta-steel px-6 py-4 flex items-center justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke">
            Vanta Internal · {mode}
          </p>
          <h1 className="text-lg font-semibold text-vanta-white mt-0.5">
            KPI Dashboard
          </h1>
        </div>
        <div className="flex items-center gap-4 flex-wrap justify-end">
          <Link
            href="/coach"
            className="font-mono text-xs uppercase tracking-widest text-vanta-smoke hover:text-vanta-white transition-colors"
          >
            Coach View
          </Link>
          <Link
            href={"/internal/readiness" as Route}
            className="font-mono text-xs uppercase tracking-widest text-vanta-smoke hover:text-vanta-white transition-colors"
          >
            Readiness
          </Link>
          {FLAGS.demoMode ? (
            <Link
              href="/demo"
              className="font-mono text-xs uppercase tracking-widest text-vanta-smoke hover:text-vanta-white transition-colors"
            >
              Investor Demo
            </Link>
          ) : (
            <span
              className="font-mono text-xs uppercase tracking-widest text-vanta-smoke/50 cursor-default"
              title="With NEXT_PUBLIC_DEMO_MODE=false, /demo redirects to home — enable demo mode to use the showcase."
            >
              Demo (off)
            </span>
          )}
          {showReset && <ResetButton />}
        </div>
      </div>
      <main className="mx-auto max-w-7xl px-6 py-10 flex flex-col gap-12">
        {children}
      </main>
    </div>
  );
}

// ─── Real-mode (non-demo) dashboard ──────────────────────────────────────────

function aggregatesCountsAllZero(a: AnalyticsAggregates): boolean {
  return (
    a.signups === 0 &&
    a.clipUploads === 0 &&
    a.analysesCompleted === 0 &&
    a.trialsCompleted === 0 &&
    a.missionsCompleted === 0 &&
    a.coachReviewsCompleted === 0 &&
    a.checkoutsStarted === 0 &&
    a.checkoutsCompleted === 0
  );
}

function kpiStatsFromAggregates(
  a: AnalyticsAggregates,
  dataNote: string
): KpiStat[] {
  return [
    { label: "Signups", value: a.signups, note: dataNote },
    { label: "Clip / rep uploads", value: a.clipUploads, note: dataNote },
    { label: "Analyses completed", value: a.analysesCompleted, note: dataNote },
    {
      label: "Retry rate",
      value:
        a.retryRate !== null
          ? `${a.retryRate}%`
          : a.clipUploads > 0
            ? "0%"
            : "—",
      note: `${dataNote} · retries / uploads`,
    },
    {
      label: "Avg score delta (retries)",
      value:
        a.avgImprovementDelta !== null
          ? `${a.avgImprovementDelta > 0 ? "+" : ""}${a.avgImprovementDelta} pts`
          : "—",
      note: dataNote,
      highlight:
        a.avgImprovementDelta !== null && a.avgImprovementDelta > 0
          ? "green"
          : "neutral",
    },
    { label: "Trials completed", value: a.trialsCompleted, note: dataNote },
    { label: "Missions completed", value: a.missionsCompleted, note: dataNote },
    { label: "Coach reviews", value: a.coachReviewsCompleted, note: dataNote },
    {
      label: "Checkouts started",
      value: a.checkoutsStarted,
      note: dataNote,
      highlight: a.checkoutsStarted > 0 ? "blue" : "neutral",
    },
    {
      label: "Checkouts completed",
      value: a.checkoutsCompleted,
      note: dataNote,
      highlight: a.checkoutsCompleted > 0 ? "green" : "neutral",
    },
  ];
}

function DatabaseAnalyticsSection({
  result,
  loading,
}: {
  result: InternalDbAnalyticsResult | null;
  loading: boolean;
}) {
  if (loading) {
    return (
      <section aria-busy="true">
        <SectionHeader title="Product analytics — database (loading)" />
        <div
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          role="status"
          aria-live="polite"
          aria-label="Loading database analytics"
        >
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className="surface rounded-sm border border-vanta-steel/60 p-5 animate-pulse"
              aria-hidden="true"
            >
              <div className="h-3 w-24 bg-vanta-steel/40 rounded-sm mb-4" />
              <div className="h-8 w-16 bg-vanta-steel/30 rounded-sm" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (!result) {
    return (
      <section role="alert" aria-live="assertive">
        <SectionHeader title="Product analytics — database" />
        <div className="rounded-sm border border-signal-red/30 bg-signal-red/5 p-5">
          <p className="font-mono text-xs uppercase tracking-widest text-signal-red mb-2">
            Load state incomplete
          </p>
          <p className="text-sm text-vanta-ash leading-relaxed">
            Database analytics did not return a result. Refresh the page. If this persists, check
            Vercel function logs for <code className="text-vanta-white">getInternalDatabaseAnalyticsAction</code>.
          </p>
        </div>
      </section>
    );
  }

  if (!result.ok) {
    const isConfig =
      result.code === "service_role_missing" || result.code === "unauthenticated";
    return (
      <section>
        <SectionHeader title="Product analytics — database" />
        <div
          role="alert"
          aria-live="assertive"
          className={`rounded-sm border p-5 ${
            isConfig
              ? "border-signal-amber/40 bg-signal-amber/5"
              : "border-signal-red/30 bg-signal-red/5"
          }`}
        >
          <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke mb-2">
            {result.code === "forbidden"
              ? "Not available for this account"
              : result.code === "service_role_missing"
                ? "Server not configured for DB analytics"
                : result.code === "unauthenticated"
                  ? "Sign in required"
                  : "Database analytics unavailable"}
          </p>
          <p className="text-sm text-vanta-ash leading-relaxed">{result.message}</p>
          {result.code === "service_role_missing" && (
            <p className="mt-3 text-xs text-vanta-smoke">
              Without the service role key, <code className="text-vanta-white">analytics_events</code>{" "}
              cannot be read (RLS has no end-user SELECT policies). The diagnostic section below is{" "}
              <span className="text-signal-amber">this browser only</span> — not org-wide metrics.
            </p>
          )}
          {result.code === "query_failed" && (
            <p className="mt-3 text-xs text-vanta-smoke">
              Typical causes: migration <code className="text-vanta-white">20260407130000_analytics_events.sql</code>{" "}
              not applied, wrong Supabase project, or service role key rotated. Confirm in Supabase →
              Table Editor that <code className="text-vanta-white">analytics_events</code> exists.
            </p>
          )}
          {result.code === "forbidden" && (
            <p className="mt-3 text-xs text-vanta-smoke">
              Internal tools require <code className="text-vanta-white">user_metadata.role</code>{" "}
              <code className="text-vanta-white">admin</code> on the Supabase session JWT (same rule as
              middleware for <code className="text-vanta-white">/internal/*</code>).{" "}
              <code className="text-vanta-white">profiles.role</code> is not used for this gate.
            </p>
          )}
        </div>
      </section>
    );
  }

  const note = `Last ${result.windowDays}d · ${result.fetchedRows} event${
    result.fetchedRows === 1 ? "" : "s"
  } loaded${result.capped ? " (cap hit — totals are partial)" : ""}`;

  if (result.fetchedRows === 0) {
    return (
      <section>
        <SectionHeader title="Product analytics — database" />
        <div className="rounded-sm border border-vanta-steel/60 bg-vanta-charcoal/30 p-6">
          <p className="text-sm text-vanta-ash">
            No rows in <code className="text-vanta-white">analytics_events</code> in the last{" "}
            {result.windowDays} days.
          </p>
          <p className="mt-2 text-xs text-vanta-smoke">
            If ingestion is configured, new client events POST to{" "}
            <code className="text-vanta-white">/api/events</code> after a short delay. Otherwise
            nothing is persisted from browsers.
          </p>
          <p className="mt-3 text-xs text-signal-amber/90 leading-relaxed border-t border-vanta-steel/40 pt-3">
            If the diagnostic section below shows non-zero counts while this box is empty, that is
            expected: those counts are <strong>localStorage on this device only</strong>, not proof of
            server-side ingestion.
          </p>
        </div>
      </section>
    );
  }

  const stats = kpiStatsFromAggregates(result.aggregates, note);
  const unknownEventMix =
    result.fetchedRows > 0 && aggregatesCountsAllZero(result.aggregates);

  return (
    <section>
      <SectionHeader title="Product analytics — database (Supabase)" />
      <p className="text-xs text-vanta-smoke mb-4 -mt-2">
        Aggregates from <code className="text-vanta-white">analytics_events</code> since{" "}
        {new Date(result.sinceIso).toLocaleDateString()}. Same formulas as the session queue — not
        mixed with localStorage.
      </p>
      {unknownEventMix && (
        <div
          className="mb-4 rounded-sm border border-signal-amber/35 bg-signal-amber/5 p-4"
          role="status"
        >
          <p className="font-mono text-xs uppercase tracking-widest text-signal-amber mb-1">
            Rows loaded — no recognized KPI events
          </p>
          <p className="text-xs text-vanta-ash leading-relaxed">
            Fetched {result.fetchedRows} row{result.fetchedRows === 1 ? "" : "s"} in range, but none
            matched the event names this dashboard aggregates (e.g.{" "}
            <code className="text-vanta-white">clip_upload</code>,{" "}
            <code className="text-vanta-white">analysis_completed</code>). Totals below would read as
            zero even though the table is not empty — verify client <code className="text-vanta-white">track()</code>{" "}
            names or extend <code className="text-vanta-white">aggregateAnalyticsEvents</code>.
          </p>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {stats.map((stat) => (
          <StatCard key={stat.label} {...stat} />
        ))}
      </div>
    </section>
  );
}

function RealModeDashboard() {
  const [dbResult, setDbResult] = useState<InternalDbAnalyticsResult | null>(null);
  const [dbLoading, setDbLoading] = useState(true);

  const analyticsEndpoint = process.env.NEXT_PUBLIC_ANALYTICS_ENDPOINT;
  const sessionOnlyKpis = getLocalKpis();

  const sessionOnlyStats = kpiStatsFromAggregates(
    sessionOnlyKpis,
    "This browser tab only · localStorage queue · not production truth"
  );

  useEffect(() => {
    let cancelled = false;
    void getInternalDatabaseAnalyticsAction(30).then((r) => {
      if (!cancelled) {
        setDbResult(r);
        setDbLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const dbUnavailable =
    !dbLoading && dbResult !== null && !dbResult.ok;

  return (
    <>
      <DatabaseAnalyticsSection result={dbResult} loading={dbLoading} />

      {/* Ingestion: client → API → DB */}
      <section>
        <SectionHeader title="Event ingestion (client → backend)" />
        {analyticsEndpoint ? (
          <div className="rounded-sm border border-signal-green/25 bg-signal-green/5 p-5">
            <p className="font-mono text-xs uppercase tracking-widest text-signal-green mb-2">
              Flush endpoint configured
            </p>
            <p className="text-sm text-vanta-ash">
              Batched events POST to{" "}
              <code className="text-vanta-white">{analyticsEndpoint}</code> and are inserted into{" "}
              <code className="text-vanta-white">analytics_events</code> via the service role.
            </p>
          </div>
        ) : (
          <div className="rounded-sm border border-signal-amber/35 bg-signal-amber/5 p-5">
            <p className="font-mono text-xs uppercase tracking-widest text-signal-amber mb-2">
              Not configured — events are not persisted from browsers
            </p>
            <p className="text-sm text-vanta-ash leading-relaxed">
              Set{" "}
              <code className="text-vanta-white">NEXT_PUBLIC_ANALYTICS_ENDPOINT=/api/events</code> so
              the client queue flushes to Supabase. Until then, analytics stay in{" "}
              <code className="text-vanta-white">localStorage</code> and the database section above only
              reflects whatever was ingested historically (e.g. from other environments).
            </p>
          </div>
        )}
      </section>

      {/* Workspace KPIs not available in real mode */}
      <section>
        <SectionHeader title="Workspace KPIs — Production Mode" />
        <div className="rounded-sm border border-dashed border-vanta-steel/60 p-6 text-center">
          <p className="text-sm text-vanta-ash mb-2">
            Roster, missions, and review-queue KPIs are not loaded on this page.
          </p>
          <p className="text-xs text-vanta-smoke">
            They live in the authenticated{" "}
            <Link href="/coach" className="text-signal-blue hover:underline">
              Coach Dashboard
            </Link>{" "}
            (coach session + Supabase). This internal view is for product/event analytics only.
          </p>
        </div>
      </section>

      {/* Session-only diagnostic — explicit */}
      <section
        className={
          dbUnavailable
            ? "rounded-sm border border-dashed border-signal-amber/40 bg-signal-amber/[0.04] p-5 -m-0"
            : undefined
        }
      >
        <SectionHeader title="Diagnostic — this session only (localStorage)" />
        {dbUnavailable && (
          <div className="mb-4 rounded-sm border border-signal-amber/30 bg-signal-amber/10 px-4 py-3" role="status">
            <p className="text-xs text-vanta-ash leading-relaxed">
              <span className="font-semibold text-signal-amber">Database totals unavailable.</span>{" "}
              The numbers below are from <strong>this browser tab&apos;s queue only</strong>, not your
              deployment. Fix the database section above before treating any counts as product truth.
            </p>
          </div>
        )}
        <p className="text-xs text-vanta-smoke mb-4 -mt-2">
          Same event names as production tracking, but counts reset per browser and are{" "}
          <span className="text-signal-amber">not</span> a substitute for database totals.
        </p>
        <div
          className={`grid gap-4 sm:grid-cols-2 lg:grid-cols-3 ${dbUnavailable ? "" : "opacity-90"}`}
        >
          {sessionOnlyStats.map((stat) => (
            <StatCard key={`sess-${stat.label}`} {...stat} />
          ))}
        </div>
      </section>

      {/* Blockers */}
      <section>
        <SectionHeader title="Known Blockers" />
        <div className="surface rounded-sm border border-vanta-steel/60 p-5">
          <ul className="flex flex-col gap-2">
            {[
              "B-04 🟡 Stripe billing: checkout route live, Stripe env vars required to activate self-serve",
              "B-05 🟡 Analytics: /api/events route live, set NEXT_PUBLIC_ANALYTICS_ENDPOINT to flush events",
              "B-08 🟡 Accessibility audit not completed — WCAG 2.1 AA pass needed before GA",
            ].map((item) => (
              <li key={item} className="flex items-start gap-2 text-xs text-vanta-ash">
                <span className="text-signal-amber mt-0.5">—</span>
                {item}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-vanta-smoke">
            See <code className="text-vanta-ash">BLOCKERS.md</code> for full details.
          </p>
        </div>
      </section>
    </>
  );
}

// ─── Demo-mode dashboard ──────────────────────────────────────────────────────

function DemoModeDashboard({ ws }: { ws: CoachWorkspaceState }) {
  const wsKpis = deriveWorkspaceKpis(ws);
  const analyticsKpis = getLocalKpis();

  const kpiStats: KpiStat[] = [
    { label: "Active Coaches", value: wsKpis.activeCoaches, note: "Seeded demo workspace", highlight: "blue" },
    { label: "Active Athletes", value: wsKpis.activeAthletes, note: `${wsKpis.pendingReviews} pending review`, highlight: "neutral" },
    { label: "Clips Uploaded", value: wsKpis.clipsUploaded, note: `${analyticsKpis.clipUploads} tracked this session`, highlight: "neutral" },
    { label: "Retry Rate", value: wsKpis.retryRate !== null ? `${wsKpis.retryRate}%` : "—", note: "Retries / total clips", highlight: wsKpis.retryRate !== null && wsKpis.retryRate > 50 ? "green" : "neutral" },
    { label: "Avg Improvement Delta", value: wsKpis.avgDelta !== null ? `${wsKpis.avgDelta > 0 ? "+" : ""}${wsKpis.avgDelta} pts` : "—", note: "Latest score vs baseline per athlete", highlight: wsKpis.avgDelta !== null && wsKpis.avgDelta > 5 ? "green" : wsKpis.avgDelta !== null && wsKpis.avgDelta < 0 ? "red" : "neutral" },
    { label: "Mission Completion", value: `${wsKpis.missionCompletionRate}%`, note: "Completed / total missions", highlight: wsKpis.missionCompletionRate >= 60 ? "green" : wsKpis.missionCompletionRate >= 30 ? "amber" : "red" },
  ];

  const analyticsStats: KpiStat[] = [
    { label: "Signups (this session)", value: analyticsKpis.signups, note: "Tracked via analytics queue" },
    { label: "Analyses Completed", value: analyticsKpis.analysesCompleted, note: "Since page load" },
    { label: "Retry Rate", value: analyticsKpis.retryRate !== null ? `${analyticsKpis.retryRate}%` : analyticsKpis.clipUploads > 0 ? "0%" : "—", note: "Session retry rate" },
    { label: "Avg Session Delta", value: analyticsKpis.avgImprovementDelta !== null ? `${analyticsKpis.avgImprovementDelta > 0 ? "+" : ""}${analyticsKpis.avgImprovementDelta} pts` : "—", note: "Across tracked retries", highlight: analyticsKpis.avgImprovementDelta !== null && analyticsKpis.avgImprovementDelta > 0 ? "green" : "neutral" },
    { label: "Trials Completed", value: analyticsKpis.trialsCompleted },
    { label: "Missions Completed", value: analyticsKpis.missionsCompleted, note: "This session" },
    { label: "Coach Reviews", value: analyticsKpis.coachReviewsCompleted, note: "This session" },
    { label: "Checkouts Started", value: analyticsKpis.checkoutsStarted, note: "Stripe checkout opens", highlight: analyticsKpis.checkoutsStarted > 0 ? "blue" : "neutral" },
    { label: "Checkouts Completed", value: analyticsKpis.checkoutsCompleted, note: "Paid subscriptions via Stripe", highlight: analyticsKpis.checkoutsCompleted > 0 ? "green" : "neutral" },
  ];

  return (
    <>
      <section>
        <SectionHeader title="Core KPIs — Seeded Demo Workspace" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {kpiStats.map((stat) => (<StatCard key={stat.label} {...stat} />))}
        </div>
      </section>

      <section>
        <SectionHeader title="Session Analytics — Local Queue" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {analyticsStats.map((stat) => (<StatCard key={stat.label} {...stat} />))}
        </div>
        <p className="mt-3 text-xs text-vanta-smoke">
          Demo mode: all data is localStorage-backed and resets with the demo.
        </p>
      </section>

      <section>
        <SectionHeader title="Common Fault Patterns" />
        <div className="surface rounded-sm border border-vanta-steel/60 divide-y divide-vanta-steel/40">
          {wsKpis.commonFaults.length === 0 ? (
            <p className="px-5 py-4 text-sm text-vanta-smoke">No fault data yet.</p>
          ) : (
            wsKpis.commonFaults.map((fault) => (
              <div key={fault.name} className="flex items-center justify-between px-5 py-3">
                <p className="text-sm text-vanta-ash">{fault.name}</p>
                <div className="flex items-center gap-4">
                  <div className="h-1.5 w-24 rounded-full bg-vanta-steel/60">
                    <div className="h-full rounded-full bg-signal-red/60" style={{ width: `${Math.min(100, (fault.count / wsKpis.clipsUploaded) * 100 * 3)}%` }} />
                  </div>
                  <p className="font-mono text-xs text-vanta-smoke tabular-nums w-6 text-right">{fault.count}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <section>
        <SectionHeader title="Fastest Improvers" />
        <div className="surface rounded-sm border border-vanta-steel/60 divide-y divide-vanta-steel/40">
          {wsKpis.fastestImprovers.map((a, i) => (
            <div key={a.name} className="flex items-center gap-4 px-5 py-3">
              <p className="font-mono text-xs text-vanta-smoke w-4">{i + 1}</p>
              <p className="flex-1 text-sm text-vanta-ash">{a.name}</p>
              {a.score !== null && (<p className="font-mono text-sm tabular-nums text-vanta-white">Best: {a.score}</p>)}
              <p className={`font-mono text-sm tabular-nums font-bold ${a.delta > 0 ? "text-signal-green" : a.delta < 0 ? "text-signal-red" : "text-vanta-smoke"}`}>
                {a.delta > 0 ? "+" : ""}{a.delta}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <SectionHeader title="Low Consistency — Needs Attention" />
        <div className="surface rounded-sm border border-vanta-steel/60 divide-y divide-vanta-steel/40">
          {wsKpis.lowConsistency.map((a) => (
            <div key={a.name} className="flex items-center justify-between px-5 py-3">
              <p className="text-sm text-vanta-ash">{a.name}</p>
              <div className="flex items-center gap-3">
                <div className="h-1.5 w-24 rounded-full bg-vanta-steel/60">
                  <div className="h-full rounded-full bg-signal-amber/60" style={{ width: `${a.index}%` }} />
                </div>
                <p className="font-mono text-xs text-signal-amber tabular-nums">{a.index}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export function KpiDashboard() {
  const [ws, setWs] = useState<CoachWorkspaceState | null>(() =>
    FLAGS.demoMode ? loadCoachWorkspaceState() : null
  );

  useEffect(() => {
    track("internal_dashboard_viewed", {});
    if (FLAGS.demoMode) {
      setWs(loadCoachWorkspaceState());
    }
  }, []);

  if (!FLAGS.demoMode) {
    return (
      <DashboardShell mode="Production">
        <RealModeDashboard />
      </DashboardShell>
    );
  }

  if (!ws) {
    return (
      <div className="min-h-screen bg-vanta-black">
        <SkeletonPage />
      </div>
    );
  }

  return (
    <DashboardShell mode="Demo" showReset>
      <DemoModeDashboard ws={ws} />
    </DashboardShell>
  );
}
