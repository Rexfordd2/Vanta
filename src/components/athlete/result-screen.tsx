"use client";

/**
 * Production result and breakdown screens for /app/result/[repId] and
 * /app/result/[repId]/breakdown.
 *
 * Both screens call getRepResultForAthleteAction on mount, verify athlete
 * ownership through the server action, and render real analysis data.
 * Demo mode uses AthleteRepResultScreen / AthleteBreakdownScreen from
 * demo-screens.tsx — those are never imported here.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { Route } from "next";
import { useParams, useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Button } from "@/components/ui/button";
import { Badge, ConfidenceBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  ConfidenceIncompleteBanner,
  LowConfidenceBanner,
} from "@/components/ui/low-confidence-banner";
import { MetricRow } from "@/components/ui/metric-row";
import { ScoreChip } from "@/components/ui/score-chip";
import Link from "next/link";
import { ACTIVE_MOVEMENTS } from "@/modules/movements";
import { COPY, BRAND } from "@/config/brand";
import { FLAGS } from "@/config/feature-flags";
import {
  getRepResultForAthleteAction,
  type RepResultData,
} from "@/app/app/actions";
import {
  athleteMainDenseFlow,
  athleteMainSpaced,
} from "@/components/shell/athlete-main-classes";

// ─── Shared state shape ───────────────────────────────────────────────────────

const REVIEW_POLL_INTERVAL_MS = 5_000;

type ScreenState =
  | { phase: "loading" }
  | { phase: "not_found" }
  | { phase: "ready"; data: RepResultData };

/**
 * Loads a rep result and polls every 5 s when the rep is awaiting coach review.
 * Polling stops once published_to_athlete flips to true (coach has reviewed).
 */
function useRepResult(repId: string) {
  const [screen, setScreen] = useState<ScreenState>({ phase: "loading" });
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const data = await getRepResultForAthleteAction(repId);
      if (cancelled) return;

      if (!data) {
        setScreen({ phase: "not_found" });
        return;
      }

      setScreen({ phase: "ready", data });

      // Poll while awaiting coach review
      if (data.requiresReview && !data.publishedToAthlete) {
        pollRef.current = setInterval(async () => {
          const updated = await getRepResultForAthleteAction(repId);
          if (!cancelled && updated) {
            setScreen({ phase: "ready", data: updated });
            if (updated.publishedToAthlete) {
              stopPolling();
            }
          }
        }, REVIEW_POLL_INTERVAL_MS);
      }
    }

    load();

    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [repId, stopPolling]);

  return screen;
}

// ─── Loading / not-found shells ───────────────────────────────────────────────

function Loading({ title }: { title: string }) {
  return (
    <>
      <AthleteHeader title={title} />
      <main
        className="flex-1 px-4 py-8 flex flex-col items-center justify-center gap-4"
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        <div
          className="w-8 h-8 rounded-full bg-signal-red/20 animate-pulse"
          aria-hidden="true"
        />
        <p className="text-vanta-smoke text-sm">Loading scored rep…</p>
      </main>
    </>
  );
}

/** Screen-reader-only updates when coach publish state changes (polled). */
function CoachReviewStatusAnnouncer({ data }: { data: RepResultData }) {
  const msg =
    data.requiresReview && !data.publishedToAthlete
      ? "Awaiting coach review. This page updates automatically when your coach publishes your result."
      : data.requiresReview && data.publishedToAthlete
        ? "Coach review complete. Updated details are shown on this page."
        : "";
  if (!msg) return null;
  return (
    <p className="sr-only" aria-live="polite">
      {msg}
    </p>
  );
}

function NotFound({ title }: { title: string }) {
  return (
    <>
      <AthleteHeader title={title} back={{ href: "/app", label: BRAND.nav.athlete.home }} />
      <main className={athleteMainSpaced()}>
        <EmptyState
          title="Result missing."
          description="That rep couldn't be found or doesn't belong to your account."
          action={{ label: `Back to ${BRAND.nav.athlete.home}`, href: "/app" }}
        />
      </main>
    </>
  );
}

/**
 * Confidence callouts driven only by persisted analysis + real gating rules.
 * Order: incomplete stored data → coach-review states → known low without review (edge).
 */
function RepConfidenceCallouts({ data }: { data: RepResultData }) {
  if (!data.confidenceKnown) {
    return (
      <ConfidenceIncompleteBanner
        awaitingCoachReview={data.requiresReview && !data.publishedToAthlete}
      />
    );
  }

  if (data.requiresReview && !data.publishedToAthlete) {
    return <LowConfidenceBanner awaitingReview={true} />;
  }

  if (data.requiresReview && data.publishedToAthlete) {
    return <LowConfidenceBanner awaitingReview={false} />;
  }

  if (data.confidenceLevel === "low") {
    const primaryReason = data.confidenceReasons[0];
    const reason = primaryReason
      ? `${primaryReason} Use “Retry with cue” below for a cleaner sample, or ask your coach if you’re unsure.`
      : "The system scored this rep, but confidence was lower than usual. Retry with the cue to build a cleaner sample, or ask your coach for a second look.";

    return (
      <LowConfidenceBanner
        awaitingReview={false}
        title="Low-confidence read"
        reason={reason}
      />
    );
  }

  return null;
}

/**
 * Shows a short "beta score" note when confidence data is heuristic / unavailable.
 * The threshold (≤ 35) covers the manualReviewFallback (25) and low-confidence
 * production scores that haven't yet been verified by pose extraction.
 */
function BetaScoreBanner({ data }: { data: RepResultData }) {
  if (data.confidenceScore > 35 && data.confidenceKnown) return null;
  return (
    <Card flush>
      <div className="p-3 flex items-start gap-2">
        <span className="text-signal-amber text-xs font-semibold shrink-0">Beta score</span>
        <p className="text-vanta-smoke text-xs">
          Useful for practice, not final measurement. Upload a clip from a stable angle for a more
          precise read.
        </p>
      </div>
    </Card>
  );
}

// ─── Result screen ────────────────────────────────────────────────────────────

export function RealRepResultScreen() {
  const params = useParams<{ repId: string }>();
  const router = useRouter();
  const screen = useRepResult(params.repId);

  if (screen.phase === "loading") return <Loading title="Rep Result" />;
  if (screen.phase === "not_found") return <NotFound title="Rep Result" />;

  const { data } = screen;
  const movementName =
    ACTIVE_MOVEMENTS.find((m) => m.id === data.movementId)?.name ??
    data.movementId;
  const weakestMetrics = [...data.metricScores]
    .sort((a, b) => a.score - b.score)
    .slice(0, 3);

  return (
    <>
      <AthleteHeader title="Rep Result" back={{ href: "/app", label: BRAND.nav.athlete.home }} />
      <main className={athleteMainDenseFlow()}>
        <CoachReviewStatusAnnouncer data={data} />
        <BetaScoreBanner data={data} />
        <RepConfidenceCallouts data={data} />

        {data.coachReviewNote && (
          <Card flush className="border border-signal-blue/25">
            <div className="p-4">
              <p className="label mb-1">From your coach</p>
              <p className="text-vanta-ash text-sm leading-relaxed">
                {data.coachReviewNote}
              </p>
            </div>
          </Card>
        )}

        <Card flush>
          <div className="p-4 flex items-start justify-between gap-4">
            <div>
              <p className="label mb-2">{movementName}</p>
              <ConfidenceBadge
                confidence={
                  data.confidenceKnown ? data.confidenceLevel : "unknown"
                }
              />
              <p className="text-vanta-smoke text-xs mt-2">
                {data.confidenceKnown
                  ? `Confidence score ${data.confidenceScore}`
                  : "Confidence score wasn’t saved for this rep. Use the cues as guidance and retry if the read doesn’t match what you felt."}
              </p>
            </div>
            <ScoreChip score={data.totalScore} size="xl" showBand />
          </div>
        </Card>

        <Card
          accent={
            data.primaryFaultSeverity === "critical" ? "red" : "amber"
          }
          flush
        >
          <div className="p-4 flex flex-col gap-4">
            <div>
              <p className="label mb-1">{COPY.repAnalysis.primaryFault}</p>
              <p className="text-vanta-white text-lg font-semibold">
                {data.primaryFaultName ?? "No hard leak tagged"}
              </p>
              <p className="text-vanta-smoke text-sm mt-1">
                {data.primaryFaultObservation ??
                  "This rep is clean enough to keep stacking."}
              </p>
            </div>

            <div className="border-t border-vanta-steel pt-4">
              <p className="label mb-1">{COPY.repAnalysis.primaryCue}</p>
              <p className="text-vanta-white text-2xl font-semibold">
                {data.primaryCueText ?? "Repeat the same clean shape."}
              </p>
              <p className="text-vanta-smoke text-sm mt-1">
                {data.primaryCueCoachNote ??
                  "No extra coaching note needed here."}
              </p>
            </div>
          </div>
        </Card>

        {weakestMetrics.length > 0 && (
          <Card flush>
            <div className="p-4">
              <p className="label mb-3">Top 3 metrics</p>
              {weakestMetrics.map((metric) => (
                <MetricRow
                  key={metric.metricId}
                  label={metric.label}
                  value={`${metric.score}`}
                  sublabel={`Confidence ${metric.confidenceScore}`}
                />
              ))}
            </div>
          </Card>
        )}

        <div className="flex flex-col gap-2">
          {data.retryOfRepId ? (
            <Button
              type="button"
              variant="primary"
              fullWidth
              size="lg"
              onClick={() => router.push(`/app/compare/${data.repId}`)}
            >
              See the change
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              fullWidth
              size="lg"
              onClick={() =>
                router.push(
                  `/app/grade?movement=${data.movementId}&retryOf=${data.repId}`
                )
              }
            >
              Retry with cue
            </Button>
          )}

          <Button
            type="button"
            variant="secondary"
            fullWidth
            onClick={() =>
              router.push(`/app/result/${data.repId}/breakdown` as Route)
            }
          >
            Full breakdown
          </Button>

          {!data.retryOfRepId && data.hasComparisonRep && (
            <Button
              type="button"
              variant="ghost"
              fullWidth
              onClick={() => router.push(`/app/compare/${data.repId}`)}
            >
              Compare to recent rep
            </Button>
          )}

          <Button
            type="button"
            variant="ghost"
            fullWidth
            onClick={() => router.push(`/app/session/${data.sessionId}`)}
          >
            Finish session
          </Button>

          {FLAGS.gameMode && (
            <Link href={`/app/trials?repId=${data.repId}` as Route} className="block">
              <Button type="button" variant="ghost" fullWidth>
                Use this result in Just Lift
              </Button>
            </Link>
          )}
        </div>
      </main>
    </>
  );
}

// ─── Breakdown screen ─────────────────────────────────────────────────────────

export function RealBreakdownScreen() {
  const params = useParams<{ repId: string }>();
  const screen = useRepResult(params.repId);

  if (screen.phase === "loading") return <Loading title="Breakdown" />;
  if (screen.phase === "not_found") return <NotFound title="Breakdown" />;

  const { data } = screen;
  const movementName =
    ACTIVE_MOVEMENTS.find((m) => m.id === data.movementId)?.name ??
    data.movementId;
  const scoredAt = new Date(data.analyzedAt).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <>
      <AthleteHeader
        title="Breakdown"
        back={{ href: `/app/result/${data.repId}` as Route }}
      />
      <main className={athleteMainDenseFlow()}>
        <CoachReviewStatusAnnouncer data={data} />
        <RepConfidenceCallouts data={data} />

        <Card flush>
          <div className="p-4 flex items-start justify-between">
            <div>
              <p className="label mb-2">Full metric read</p>
              <p className="text-vanta-white text-lg font-semibold">
                {movementName}
              </p>
              <p className="text-vanta-smoke text-sm">Scored {scoredAt}</p>
            </div>
            <ScoreChip score={data.totalScore} size="lg" showBand />
          </div>
        </Card>

        <Card flush>
          <div className="p-4">
            <p className="label mb-3">All metrics</p>
            {data.metricScores.map((metric) => (
              <MetricRow
                key={metric.metricId}
                label={metric.label}
                value={
                  <div className="flex items-center gap-2 justify-end">
                    <span className="font-mono">{metric.score}</span>
                    <Badge
                      variant={
                        metric.score >= 75
                          ? "success"
                          : metric.score >= 55
                            ? "warning"
                            : "fault"
                      }
                    >
                      {metric.band.replace(/-/g, " ")}
                    </Badge>
                  </div>
                }
                sublabel={`Weight ${Math.round(metric.weight * 100)}% • Confidence ${metric.confidenceScore}`}
              />
            ))}
            {data.metricScores.length === 0 && (
              <EmptyState title="No metrics recorded." compact />
            )}
          </div>
        </Card>

        <Card flush>
          <div className="p-4">
            <p className="label mb-3">Faults</p>
            {data.detectedFaults.length > 0 ? (
              data.detectedFaults.map((fault) => (
                <MetricRow
                  key={fault.faultId}
                  label={fault.name}
                  value={fault.impactScore}
                  sublabel={fault.observation}
                />
              ))
            ) : (
              <EmptyState title="No faults tagged." compact />
            )}
          </div>
        </Card>

        <Card flush>
          <div className="p-4">
            <p className="label mb-3">Cue stack</p>
            {data.recommendedCues.length > 0 ? (
              data.recommendedCues.map((cue) => (
                <MetricRow
                  key={cue.cueId}
                  label={cue.athleteCue}
                  value={`P${cue.priority}`}
                  sublabel={cue.coachNote}
                />
              ))
            ) : (
              <EmptyState title="No extra cues needed." compact />
            )}
          </div>
        </Card>
      </main>
    </>
  );
}
