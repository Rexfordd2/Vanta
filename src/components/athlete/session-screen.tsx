"use client";

/**
 * Production session summary screen for /app/session/[sessionId].
 *
 * On mount:
 *   1. Loads session data via getSessionSummaryForAthleteAction.
 *   2. If the session is still active (isActive: true), calls finishSessionAction
 *      to compute scores and grant achievements, then reloads the summary.
 *   3. Renders the summary: session header, score metrics, rep list, actions.
 *
 * Demo mode uses AthleteSessionSummaryScreen from demo-screens.tsx.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Button } from "@/components/ui/button";
import { Badge, ConfidenceBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MetricGrid, MetricCell } from "@/components/ui/metric-row";
import { ScoreChip } from "@/components/ui/score-chip";
import { ACTIVE_MOVEMENTS } from "@/modules/movements";
import { FLAGS } from "@/config/feature-flags";
import { BRAND } from "@/config/brand";
import {
  getSessionSummaryForAthleteAction,
  finishSessionAction,
  getAthleteRepVideoPlaybackAction,
  type SessionSummaryData,
} from "@/app/app/actions";
import { SecureRepVideoPlayer } from "@/components/media/secure-rep-video-player";
import type { Route } from "next";
import { cn } from "@/lib/utils";
import {
  athleteMainCentered,
  athleteMainDenseFlow,
  athleteMainSpaced,
} from "@/components/shell/athlete-main-classes";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

// ─── State shape ──────────────────────────────────────────────────────────────

type ScreenState =
  | { phase: "loading"; detail: string }
  | { phase: "not_found" }
  | { phase: "ready"; data: SessionSummaryData };

// ─── Component ────────────────────────────────────────────────────────────────

export function RealSessionScreen() {
  const params = useParams<{ sessionId: string }>();
  const router = useRouter();
  const sessionHubBack = FLAGS.gameMode
    ? ({ href: "/app/trials" as Route, label: BRAND.gameMode })
    : ({ href: "/app" as Route, label: BRAND.nav.athlete.home });
  const [screen, setScreen] = useState<ScreenState>({
    phase: "loading",
    detail: "Loading session…",
  });

  useEffect(() => {
    let cancelled = false;

    async function load(finishing: boolean) {
      if (cancelled) return;
      const data = await getSessionSummaryForAthleteAction(params.sessionId);
      if (cancelled) return;

      if (!data) {
        setScreen({ phase: "not_found" });
        return;
      }

      // If the session is still active, finish it then reload once.
      if (data.isActive && !finishing) {
        setScreen({ phase: "loading", detail: "Closing session…" });
        try {
          await finishSessionAction(params.sessionId);
        } catch {
          // Non-fatal; show whatever data we have
        }
        if (!cancelled) load(true);
        return;
      }

      setScreen({ phase: "ready", data });
    }

    load(false);

    return () => {
      cancelled = true;
    };
  }, [params.sessionId]);

  // ── Loading ───────────────────────────────────────────────────────────────────

  if (screen.phase === "loading") {
    return (
      <>
        <AthleteHeader title="Session Summary" />
        <main className={cn(athleteMainCentered(), "py-14 sm:py-16")}>
          <div className="w-8 h-8 rounded-full bg-signal-red/20 animate-pulse" />
          <p className="text-vanta-smoke text-sm">{screen.detail}</p>
        </main>
      </>
    );
  }

  // ── Not found ────────────────────────────────────────────────────────────────

  if (screen.phase === "not_found") {
    return (
      <>
        <AthleteHeader title="Session Summary" back={sessionHubBack} />
        <main className={athleteMainSpaced()}>
          <EmptyState title="Session not found." compact />
        </main>
      </>
    );
  }

  // ── Ready ─────────────────────────────────────────────────────────────────────

  const { data } = screen;
  const movementName =
    ACTIVE_MOVEMENTS.find((m) => m.id === data.movementId)?.name ??
    data.movementId;

  // Display score — prefer computed session score, fall back to raw avg
  const displayScore = data.sessionScore?.overall ?? data.avgScore;

  return (
    <>
      <AthleteHeader title="Session Summary" back={sessionHubBack} />
      <main className={athleteMainDenseFlow()}>
        {/* ── Header card ──────────────────────────────────────────────────── */}
        <Card flush>
          <div className="p-4 flex items-start justify-between gap-4">
            <div>
              <Badge variant="success" className="mb-2">
                Session closed
              </Badge>
              <p className="text-vanta-white text-lg font-semibold">
                {movementName}
              </p>
              <p className="text-vanta-smoke text-sm">
                {fmtDate(data.startedAt)} • {data.repCount}{" "}
                {data.repCount === 1 ? "rep" : "reps"}
              </p>
            </div>
            <ScoreChip score={displayScore} size="lg" showBand />
          </div>
        </Card>

        {/* ── Score metrics grid ───────────────────────────────────────────── */}
        <MetricGrid>
          <MetricCell
            label="Best"
            value={
              data.sessionScore?.best ?? (data.bestScore || "—")
            }
          />
          <MetricCell
            label="Avg"
            value={
              data.sessionScore?.avg ?? (data.avgScore || "—")
            }
          />
          <MetricCell
            label="Low confidence"
            value={data.lowConfidenceCount}
          />
          <MetricCell label="Reps" value={data.repCount} />
        </MetricGrid>

        {/* ── Correction progress (if session score has consistency) ────────── */}
        {data.sessionScore?.consistency != null && (
          <Card flush>
            <div className="p-4">
              <p className="label mb-1">Consistency</p>
              <p className="text-vanta-white text-3xl font-semibold">
                {data.sessionScore.consistency}
              </p>
              <p className="text-vanta-smoke text-sm mt-1">
                Based on rep-to-rep score stability this session.
              </p>
            </div>
          </Card>
        )}

        {/* ── Rep list ─────────────────────────────────────────────────────── */}
        <section>
          <p className="label mb-3">Rep stack</p>
          {data.reps.length === 0 ? (
            <EmptyState
              title="No scored reps in this session yet."
              description="Start with one clean rep, then build from the cue."
              compact
            />
          ) : (
            <div className="flex flex-col gap-2">
              {data.reps.map((rep, index) => (
                <div
                  key={rep.repId}
                  className="border border-vanta-steel rounded-sm bg-vanta-obsidian overflow-hidden"
                >
                  <Link
                    href={`/app/result/${rep.repId}`}
                    className="px-4 py-3 flex items-center justify-between"
                  >
                    <div>
                      <p className="text-vanta-white text-sm font-medium">
                        Rep {index + 1}
                      </p>
                      <p className="text-vanta-smoke text-xs">
                        {rep.primaryCueText ?? "Stack another clean rep."}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <ConfidenceBadge confidence={rep.confidenceLevel} />
                      <ScoreChip score={rep.totalScore} size="sm" />
                    </div>
                  </Link>
                  {rep.hasStoredVideo ? (
                    <div className="border-t border-vanta-steel px-3 py-3">
                      <SecureRepVideoPlayer
                        key={rep.repId}
                        repCaptureId={rep.repId}
                        hasStoredVideo={rep.hasStoredVideo}
                        fetchSignedUrl={getAthleteRepVideoPlaybackAction}
                        replayLabel="Replay your rep"
                      />
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ── Actions ──────────────────────────────────────────────────────── */}
        <div className="flex flex-col gap-2">
          <Button
            variant="primary"
            size="lg"
            fullWidth
            onClick={() =>
              router.push(`/app/grade?movement=${data.movementId}`)
            }
          >
            Run next mission
          </Button>
          <Button
            variant="secondary"
            fullWidth
            onClick={() => router.push("/app/progress")}
          >
            View progress
          </Button>
        </div>
      </main>
    </>
  );
}
