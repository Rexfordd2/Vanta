"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity, ArrowRight } from "lucide-react";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Button, focusRingClass, linkButtonClasses } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FeedbackBanner } from "@/components/ui/feedback-banner";
import { ScoreChip } from "@/components/ui/score-chip";
import { FLAGS } from "@/config/feature-flags";
import { BRAND, COPY } from "@/config/brand";
import { EXERCISE_LABELS } from "@/lib/analysis/exercises";
import { repHistoryStatus } from "@/lib/analysis/rep-history-status";
import {
  getCorrectionStreak,
  getEarnedAchievements,
  getImprovementEvents,
  getMovementProgress,
  getSessionRecord,
  getSessionRepRecords,
  getTodayFocus,
  type DemoRepRecord,
} from "@/lib/demo-athlete-session";
import { ACTIVE_MOVEMENTS } from "@/modules/movements";
import { useDemoAthlete, useAthleteHistory } from "./use-demo-athlete";
import { ScreenLoading } from "@/components/athlete/screen-loading";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { cn } from "@/lib/utils";
import type { AthleteHistoryItem } from "@/app/app/actions";
import { getAthleteRepVideoPlaybackAction } from "@/app/app/actions";
import { SecureRepVideoPlayer } from "@/components/media/secure-rep-video-player";
import { useState } from "react";
import { SoloTodayHero, TrainOnMyOwnCard } from "@/components/solo/solo-today-hero";
import type { SoloAccess } from "@/components/solo/solo-links";

function formatCapturedBrief(iso: string): string {
  const secs = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (secs < 60) return "just now";
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function MomentumStat({
  label,
  value,
  emphasis,
  dense,
}: {
  label: string;
  value: string | number;
  emphasis?: boolean;
  /** Compact tile for responsive metric grids */
  dense?: boolean;
}) {
  return (
    <div
      className={cn(
        dense &&
          emphasis &&
          "bg-depth/88 ring-1 ring-signal-red/25 shadow-[inset_0_1px_0_rgb(255_255_255/0.04)]",
        dense &&
          !emphasis &&
          "border border-edge/55 bg-depth/40 shadow-vanta-inset",
        dense &&
          "flex flex-col justify-center rounded-sm px-3 py-2.5 text-center sm:py-3",
        !dense &&
          "min-w-[5.25rem] flex-1 px-3 py-2 text-center sm:min-w-0 sm:flex-none sm:border-l sm:border-edge/50 sm:pl-4 sm:first:border-l-0 sm:first:pl-0",
        !dense && emphasis && "sm:rounded-sm sm:bg-depth/85 sm:py-2.5 sm:ring-1 sm:ring-inset sm:ring-edge/45"
      )}
    >
      <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-fg-subtle">{label}</p>
      <p className={cn("mt-1 font-mono font-semibold tabular-nums text-fg", dense ? "text-xl" : "text-lg sm:text-xl")}>
        {value}
      </p>
    </div>
  );
}

function RecentRowProduction({ item, solo = false }: { item: AthleteHistoryItem; solo?: boolean }) {
  const [replayOpen, setReplayOpen] = useState(false);
  const status = repHistoryStatus({
    analysisStatus: item.analysisStatus,
    hasScore: item.movementScore != null,
    requiresCoachReview: item.requiresCoachReview,
    solo,
  });

  return (
    <div className="rounded-sm border border-transparent hover:border-edge-strong hover:bg-depth/72 hover:shadow-vanta-sm">
      <Link
        href={`/app/result/${item.repId}` as Route}
        className={cn(
          "flex items-center justify-between gap-3 px-3 py-2.5",
          "transition-[background-color,border-color,box-shadow] duration-vanta ease-vanta"
        )}
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-fg">
            {EXERCISE_LABELS[item.exerciseType]}
          </p>
          <p className="truncate text-[11px] text-fg-subtle">
            {item.movementScore != null
              ? item.topIssue
                ? `Top cue: ${item.topIssue}`
                : "Analysis on file"
              : status.label}
            {" · "}
            {formatCapturedBrief(item.capturedAt)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {item.movementScore != null ? (
            <ScoreChip score={item.movementScore} size="sm" />
          ) : (
            <Badge variant={status.tone === "failed" ? "fault" : "pending"}>
              {status.label}
            </Badge>
          )}
          <ArrowRight className="h-3.5 w-3.5 text-fg-subtle" aria-hidden />
        </div>
      </Link>
      {item.hasStoredVideo ? (
        <div className="border-t border-edge/40 px-3 py-2">
          {!replayOpen ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full justify-start"
              onClick={() => setReplayOpen(true)}
              aria-label="Replay your rep"
              data-testid="history-replay-your-rep"
            >
              Replay your rep
            </Button>
          ) : (
            <SecureRepVideoPlayer
              key={item.repId}
              repCaptureId={item.repId}
              hasStoredVideo={item.hasStoredVideo}
              fetchSignedUrl={getAthleteRepVideoPlaybackAction}
              replayLabel="Replay your rep"
              autoActivate
            />
          )}
        </div>
      ) : null}
    </div>
  );
}

function RecentRowDemo({ rep, movementLabel }: { rep: DemoRepRecord; movementLabel: string }) {
  return (
    <Link
      href={`/app/result/${rep.repId}` as Route}
      className={cn(
        "flex items-center justify-between gap-3 rounded-sm border border-transparent px-3 py-2.5",
        "transition-[background-color,border-color,box-shadow] duration-vanta ease-vanta",
        "hover:border-edge-strong hover:bg-depth/72 hover:shadow-vanta-sm"
      )}
    >
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-fg">{movementLabel}</p>
        <p className="truncate text-[11px] text-fg-subtle">{formatCapturedBrief(rep.createdAt)}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="font-mono text-sm font-semibold tabular-nums text-fg">
          {rep.result.totalScore}
        </span>
        <ArrowRight className="h-4 w-4 text-fg-subtle" aria-hidden />
      </div>
    </Link>
  );
}

export function AthleteHomeScreen({
  solo = null,
  trainAlone = null,
}: {
  /** Solo mode: set only for an athlete with no team while the switch is on. */
  solo?: SoloAccess | null;
  /** Train on my own: set for an athlete on a team while the Solo switch is on. */
  trainAlone?: SoloAccess | null;
} = {}) {
  const router = useRouter();
  const { state, ready, athleteWorkspaceSyncError, reloadAthleteWorkspace } = useDemoAthlete();
  const history = useAthleteHistory(!FLAGS.demoMode, state?.reps.length ?? 0);

  if (!ready || !state) {
    return (
      <ScreenLoading
        title={BRAND.nav.athlete.home}
        detail="Pulling sessions, reps, and your latest cues."
      />
    );
  }

  const focus = getTodayFocus(state);
  const weekStart = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const focusProgress = getMovementProgress(state, focus.movement.id);
  const weekCorrected = getImprovementEvents(state).filter(
    (event) =>
      event.corrected && new Date(event.after.createdAt).getTime() >= weekStart
  );
  const overallBestRep = [...state.reps].sort(
    (a, b) => b.result.totalScore - a.result.totalScore
  )[0];
  const overallStreak = getCorrectionStreak(getImprovementEvents(state));
  const earnedAchievements = getEarnedAchievements(state);
  const openSession =
    state.currentSessionId !== null ? getSessionRecord(state, state.currentSessionId) : null;
  const openSessionProgress = openSession
    ? getMovementProgress(state, openSession.movementId)
    : null;
  const openSessionCorrected = openSession
    ? getImprovementEvents(state, openSession.movementId).filter(
        (event) => event.after.sessionId === openSession.sessionId && event.corrected
      ).length
    : 0;
  const openSessionBestRep = openSession
    ? [...getSessionRepRecords(state, openSession.sessionId)].sort(
        (a, b) => b.result.totalScore - a.result.totalScore
      )[0]
    : null;

  // "Graded" surfaces must only count reps that actually produced a score —
  // uploads still processing (or that failed) carry no score to report.
  const gradedAnalyses = history.items.filter(
    (item): item is AthleteHistoryItem & { movementScore: number } =>
      item.movementScore != null
  );
  const latestAnalysis = gradedAnalyses[0] ?? null;
  const weekWindowMs = 7 * 24 * 60 * 60 * 1000;
  const weekAnalyses = gradedAnalyses.filter(
    (item) => Date.now() - new Date(item.capturedAt).getTime() <= weekWindowMs
  );
  const weekTrendDelta =
    weekAnalyses.length >= 2
      ? weekAnalyses[0].movementScore - weekAnalyses[weekAnalyses.length - 1].movementScore
      : null;

  const primaryMovementId = FLAGS.gameMode
    ? openSession?.movementId ?? focus.movement.id
    : latestAnalysis?.movementId ?? focus.movement.id;

  const primaryGradeHref =
    `/app/grade?movement=${primaryMovementId}` as Route;

  const heroTitle = "Today";
  const heroSupport = FLAGS.gameMode
    ? `Your daily training signal — ${BRAND.gameMode} keeps missions, cues, and proof in one lane.`
    : "Upload a clip, get a movement-specific score and cue, then retry with direction.";

  const primaryCtaLabel = FLAGS.gameMode
    ? openSession?.movementId === focus.movement.id
      ? "Continue live mission"
      : `Open ${BRAND.gameMode}`
    : "Upload clip";

  const secondaryCtas = FLAGS.gameMode
    ? [{ label: "Arcade", href: "/app/game-modes" as Route }]
    : [
        { label: "Grade", href: "/app/grade" as Route },
        { label: "Progress", href: "/app/progress" as Route },
      ];

  const demoRecents = [...state.reps]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 5);

  const prodRecents = history.items.slice(0, 5);

  const analyzerHeadline =
    latestAnalysis !== null
      ? EXERCISE_LABELS[latestAnalysis.exerciseType]
      : "No analyzed reps yet";

  const nextActionLine =
    FLAGS.gameMode && openSession
      ? `${openSessionProgress?.currentMission.title ?? "Live session"} — stay in rhythm and log your next rep.`
      : FLAGS.gameMode
        ? `${focusProgress.currentMission.title} is the active mission for ${focusProgress.trial.title}.`
        : latestAnalysis
          ? `Latest: ${analyzerHeadline}. ${latestAnalysis.topIssue ? `Focus: ${latestAnalysis.topIssue}` : "Open the breakdown for cues."}`
          : "Upload a clip — score, cues, and trends land here after analysis.";

  return (
    <>
      <AthleteHeader />
      <main className={athleteMainStack()}>
        {!FLAGS.demoMode && athleteWorkspaceSyncError ? (
          <FeedbackBanner tone="warning" role="alert" aria-live="assertive">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="font-medium">{athleteWorkspaceSyncError}</p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="shrink-0"
                onClick={() => reloadAthleteWorkspace()}
              >
                Retry sync
              </Button>
            </div>
          </FeedbackBanner>
        ) : null}

        {solo ? (
          <SoloTodayHero access={solo} />
        ) : (
          <>
        {/* Where / why / primary CTA */}
        <section
          className={cn(
            "relative overflow-hidden rounded-sm border border-edge-strong/55 bg-depth shadow-[0_20px_50px_-24px_rgb(0_0_0/0.92)]",
            "px-5 py-6 sm:px-7 sm:py-8"
          )}
        >
          <div
            className="pointer-events-none absolute -right-20 -top-24 h-48 w-48 rounded-full bg-signal-red/[0.08] blur-3xl sm:h-56 sm:w-56"
            aria-hidden
          />
          <div
            className="pointer-events-none absolute -bottom-16 -left-10 h-40 w-40 rounded-full bg-signal-blue/[0.06] blur-3xl"
            aria-hidden
          />

          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between lg:gap-10">
            <div className="max-w-xl space-y-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-fg-subtle">
                {BRAND.name} · {FLAGS.gameMode ? BRAND.gameMode : "Athlete app"}
              </p>
              <h1 className="heading-page max-w-xl">{heroTitle}</h1>
              <p className="text-lede max-w-xl">{heroSupport}</p>
            </div>

            <div className="relative flex w-full flex-col gap-3 sm:flex-row sm:items-center lg:w-auto lg:flex-col xl:flex-row xl:items-stretch">
              <Button
                variant="primary"
                size="lg"
                type="button"
                className="w-full shrink-0 sm:min-w-[220px] sm:w-auto"
                onClick={() => router.push(primaryGradeHref)}
              >
                <span className="flex w-full items-center justify-center gap-2">
                  {primaryCtaLabel}
                  <ArrowRight className="h-4 w-4 shrink-0 opacity-90" aria-hidden />
                </span>
              </Button>
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 sm:justify-start">
                {secondaryCtas.map((c) => (
                  <Link
                    key={c.href}
                    href={c.href}
                    className={cn(
                      "rounded-sm px-1 py-1 font-mono text-[11px] uppercase tracking-[0.12em] text-fg-muted underline-offset-4 transition-colors hover:text-fg hover:underline",
                      focusRingClass
                    )}
                  >
                    {c.label}
                  </Link>
                ))}
                {FLAGS.gameMode ? (
                  <Link
                    href={"/app/game-modes" as Route}
                    className={cn(
                      "rounded-sm px-1 py-1 font-mono text-[11px] uppercase tracking-[0.12em] text-fg-subtle underline-offset-4 transition-colors hover:text-fg-muted hover:underline",
                      focusRingClass
                    )}
                  >
                    Open Arcade
                  </Link>
                ) : null}
              </div>
            </div>
          </div>
        </section>
        {trainAlone ? <TrainOnMyOwnCard access={trainAlone} /> : null}
          </>
        )}

        {!FLAGS.demoMode && history.error ? (
          <FeedbackBanner tone="warning" role="alert" aria-live="assertive">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="font-medium">{history.error}</p>
              <Button variant="ghost" size="sm" type="button" onClick={() => history.refetch()}>
                Retry
              </Button>
            </div>
            <p className="mt-2 text-xs text-fg-subtle">
              Saved reps may still exist — History uses the same feed.
            </p>
          </FeedbackBanner>
        ) : null}

        {/* Status — live session / analyzer headline */}
        <Card accent="red" flush className="overflow-hidden shadow-vanta-md">
          <div className="relative border-b border-edge/60 bg-gradient-to-br from-depth/42 via-transparent to-transparent p-5 sm:p-6">
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-signal-red/55 to-transparent"
              aria-hidden
            />

            {FLAGS.gameMode && openSession ? (
              <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-2">
                  <Badge variant="success">Live session</Badge>
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                    What matters now
                  </p>
                  <p className="text-lg font-semibold leading-snug text-fg sm:text-xl">
                    {openSessionProgress?.trial.title}
                  </p>
                  <p className="text-sm text-fg-muted">{openSessionProgress?.currentMission.title}</p>
                  <Link
                    href={`/app/session/${openSession.sessionId}` as Route}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-sm px-0.5 py-0.5 font-mono text-xs uppercase tracking-[0.12em] text-signal-red hover:underline",
                      focusRingClass
                    )}
                  >
                    Session board
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                </div>
                <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                  {openSessionBestRep ? (
                    <ScoreChip score={openSessionBestRep.result.totalScore} size="lg" showBand />
                  ) : (
                    <Badge variant="pending">Warm up — no reps</Badge>
                  )}
                </div>
              </div>
            ) : null}

            {/* Just Lift lane when no active session */}
            {FLAGS.gameMode && !openSession ? (
              <div className="rounded-sm border border-edge/65 bg-depth/82 px-4 py-3 shadow-vanta-inset">
                <h2 className="label mb-1 text-fg-subtle">Today&apos;s Just Lift lane</h2>
                <p className="text-base font-semibold text-fg">{focusProgress.trial.title}</p>
                <p className="mt-1 text-sm text-fg-muted">{focusProgress.currentMission.title}</p>
                <p className="mt-2 text-xs leading-relaxed text-fg-subtle">
                  {focusProgress.currentMission.description}
                </p>
                <p className="mt-3 border-t border-edge/35 pt-2 text-[11px] leading-relaxed text-fg-muted">
                  No active live mission — open a trial to light up streaks and session stats here.
                </p>
              </div>
            ) : null}

            {/* Analyzer (production server history) */}
            {!FLAGS.demoMode ? (
              <div
                className={cn(
                  "flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between",
                  FLAGS.gameMode ? "mt-5 border-t border-edge/55 pt-5" : ""
                )}
              >
                <div className="min-w-0 space-y-2">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                    Analyzer headline
                  </p>
                  <p className="text-lg font-semibold text-fg sm:text-xl">{analyzerHeadline}</p>
                  <p className="text-xs leading-relaxed text-fg-muted sm:text-sm">
                    {latestAnalysis
                      ? `${latestAnalysis.movementScoreLabel ?? "Graded"} · Top issue: ${latestAnalysis.topIssue ?? "Nothing major flagged"}`
                      : history.loading
                        ? "Refreshing analyzer history…"
                        : history.error
                          ? "Reconnect to reload saved reps."
                          : "Your first graded rep publishes score, cues, and weekly trend here."}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col gap-3 sm:items-end">
                  {latestAnalysis ? (
                    <ScoreChip score={latestAnalysis.movementScore} size="lg" showBand />
                  ) : (
                    !history.loading &&
                    !history.error && <Badge variant="pending">Awaiting first rep</Badge>
                  )}
                  {history.loading && !latestAnalysis ? (
                    <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                      Loading…
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* Demo analyzer mode — surface rotation without duplicating Just Lift */}
            {FLAGS.demoMode && !FLAGS.gameMode ? (
              <div className="space-y-2">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                  Today&apos;s focus
                </p>
                <p className="text-lg font-semibold text-fg sm:text-xl">{focusProgress.trial.title}</p>
                <p className="text-sm text-fg-muted">{focusProgress.currentMission.title}</p>
              </div>
            ) : null}
          </div>
        </Card>

        <section className="rounded-sm border border-edge/85 bg-depth/50 px-5 py-5 shadow-vanta-inset sm:px-6">
          <h2 className="label mb-1">Next move</h2>
          <p className="mt-1 text-sm font-medium leading-relaxed text-fg">{nextActionLine}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              href={primaryGradeHref}
              className={linkButtonClasses({
                variant: "secondary",
                size: "sm",
              })}
            >
              {FLAGS.gameMode && openSession ? "Log next rep" : "Open Grade"}
            </Link>
            {!FLAGS.demoMode ? (
              <Link
                href={
                  `/app/grade?movement=${latestAnalysis?.movementId ?? focus.movement.id}` as Route
                }
                className={linkButtonClasses({ variant: "ghost", size: "sm" })}
              >
                Quick upload
              </Link>
            ) : null}
            <Link
              href={"/app/progress" as Route}
              className={linkButtonClasses({ variant: "ghost", size: "sm" })}
            >
              {BRAND.nav.athlete.progress}
            </Link>
          </div>
        </section>

        <Card flush className="overflow-hidden">
          <div className="border-b border-edge/55 px-5 py-4 sm:px-6">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <Activity className="h-5 w-5 text-signal-red" aria-hidden />
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-fg-muted">
                Pulse (7-day & career)
              </p>
              {overallBestRep ? (
                <span className="ml-auto hidden font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle sm:inline">
                  Best lifetime rep{" "}
                  <span className="text-lg font-semibold tracking-normal text-fg">
                    {overallBestRep.result.totalScore}
                  </span>
                </span>
              ) : null}
            </div>

            {!FLAGS.demoMode ? (
              <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-6">
                <MomentumStat
                  dense
                  label="Week graded"
                  value={history.loading && weekAnalyses.length === 0 ? "…" : weekAnalyses.length}
                  emphasis
                />
                <MomentumStat
                  dense
                  label="7d trend"
                  value={
                    weekTrendDelta === null
                      ? "—"
                      : `${weekTrendDelta >= 0 ? "+" : ""}${weekTrendDelta}`
                  }
                  emphasis={weekTrendDelta !== null && weekTrendDelta !== 0}
                />
                <MomentumStat
                  dense
                  label="Saved"
                  value={history.loading && history.items.length === 0 ? "…" : history.items.length}
                />
                <MomentumStat dense label="Corrections (7d)" value={weekCorrected.length} />
                <MomentumStat dense label="Streak" value={overallStreak.current} />
                <MomentumStat dense label="Achievements" value={earnedAchievements.length} />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                <MomentumStat dense label="Corrections (7d)" value={weekCorrected.length} emphasis />
                <MomentumStat dense label="Streak now" value={overallStreak.current} />
                <MomentumStat dense label="Best streak" value={overallStreak.best} />
                <MomentumStat dense label="Achievements" value={earnedAchievements.length} />
              </div>
            )}

            {FLAGS.gameMode && openSession ? (
              <div className="mt-4 rounded-sm bg-depth/80 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-muted">
                Session best{" "}
                <span className="text-base font-semibold tabular-nums text-fg">
                  {openSessionBestRep?.result.totalScore ?? "—"}
                </span>
                <span className="mx-2 text-edge-strong">/</span>
                Corrected<span className="text-fg"> {openSessionCorrected}</span>
                <span className="mx-2 text-edge-strong">/</span>
                Streak<span className="text-fg"> {openSessionProgress?.correctionStreak.current ?? 0}</span>
              </div>
            ) : null}
          </div>
        </Card>

        <Card flush className="overflow-hidden">
          <div className="px-5 py-5 sm:px-6">
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-muted">
                Recent reps
              </p>
              {history.loading ? (
                <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                  Updating…
                </span>
              ) : (
                <Link
                  href={"/app/progress" as Route}
                  className={cn(
                    "font-mono text-[10px] uppercase tracking-[0.16em] text-signal-red hover:underline",
                    focusRingClass
                  )}
                >
                  View all →
                </Link>
              )}
            </div>

            {!FLAGS.demoMode &&
            prodRecents.length === 0 &&
            !history.loading &&
            !history.error ? (
              <EmptyState
                title="No graded reps saved yet."
                description="Grade your first clip — it lands here instantly with cues and breakdown links."
                action={{ label: "Open Grade", href: primaryGradeHref }}
              />
            ) : null}

            {!FLAGS.demoMode && history.error && prodRecents.length === 0 ? (
              <EmptyState
                title="Could not load recent reps."
                description="Check your connection, then retry. You can still open Grade or History."
                action={{ label: "Retry load", onClick: () => history.refetch() }}
              />
            ) : null}

            {!FLAGS.demoMode && prodRecents.length > 0 ? (
              <div className="divide-y divide-edge/45 rounded-sm border border-edge/45 bg-depth/35">
                {prodRecents.map((item) => (
                  <RecentRowProduction solo={solo != null} key={item.repId} item={item} />
                ))}
              </div>
            ) : null}

            {FLAGS.demoMode && demoRecents.length === 0 ? (
              <EmptyState
                title="No demo reps yet."
                description="Run a trial from Grade — every rep shows up here for quick recall."
                action={{ label: "Start in Grade", href: primaryGradeHref }}
                compact
              />
            ) : null}

            {FLAGS.demoMode && demoRecents.length > 0 ? (
              <div className="divide-y divide-edge/45 rounded-sm border border-edge/45 bg-depth/35">
                {demoRecents.map((rep) => {
                  const label = getMovementProgress(state, rep.movementId).trial.title;
                  return <RecentRowDemo key={rep.repId} rep={rep} movementLabel={label} />;
                })}
              </div>
            ) : null}
          </div>
        </Card>

        {/* Secondary tools — compact grid */}
        {FLAGS.gameMode ? (
          <section>
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-muted">
                  Movement lanes
                </p>
                <p className="mt-1 text-sm text-fg-subtle">Jump into any lane — same capture flow.</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {ACTIVE_MOVEMENTS.map((movement) => {
                const progress = getMovementProgress(state, movement.id);
                return (
                  <Link
                    key={movement.id}
                    href={`/app/grade?movement=${movement.id}` as Route}
                    className={cn(
                      "group flex flex-col justify-between rounded-sm border border-edge bg-depth/35 p-3",
                      "shadow-vanta-sm transition-[border-color,background-color,transform,box-shadow] duration-vanta ease-vanta",
                      "hover:-translate-y-px hover:border-edge-strong hover:bg-depth/70 hover:shadow-vanta-md"
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-fg">{progress.trial.title}</p>
                      <p className="mt-0.5 truncate text-[11px] text-fg-subtle">
                        {progress.currentMission.title}
                      </p>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-edge/40 pt-2">
                      {progress.bestRep ? (
                        <span className="font-mono text-lg font-semibold tabular-nums text-fg">
                          {progress.bestRep.result.totalScore}
                        </span>
                      ) : (
                        <Badge variant="pending" className="text-[10px]">
                          Open
                        </Badge>
                      )}
                      <ArrowRight
                        className="h-4 w-4 text-fg-subtle transition-transform group-hover:translate-x-0.5"
                        aria-hidden
                      />
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        ) : (
          <section className="rounded-sm border border-dashed border-edge-strong/60 bg-depth/30 px-4 py-5 sm:px-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-muted">
              After this
            </p>
            <p className="mt-2 text-sm text-fg-muted">
              Stack progress in History, refine load and angle in Settings, or step into capture for a
              guided take.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link
                href="/app/capture"
                className={linkButtonClasses({ variant: "secondary", size: "sm" })}
              >
                {COPY.athlete.captureCta}
              </Link>
              <Link
                href="/app/settings"
                className={linkButtonClasses({ variant: "ghost", size: "sm" })}
              >
                Settings
              </Link>
            </div>
          </section>
        )}

      </main>
    </>
  );
}
