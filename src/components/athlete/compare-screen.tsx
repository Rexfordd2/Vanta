"use client";

/**
 * Production compare screen for /app/compare/[repId].
 *
 * repId is the "after" (current) rep. The action resolves the "before" rep by:
 *   1. retryOfRepId in upload_metadata (explicit retry)
 *   2. Most recent completed rep in the same session
 *   3. Most recent completed rep for the same movement (cross-session)
 *
 * Returns a neutral "no before rep" empty state when no previous rep is found
 * rather than crashing. Demo mode uses AthleteCompareScreen from demo-screens.tsx.
 */

import { useEffect, useState } from "react";
import type { Route } from "next";
import { useParams, useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MetricRow, MetricGrid, MetricCell } from "@/components/ui/metric-row";
import {
  getAthleteRepVisionAction,
  getRepComparisonForAthleteAction,
  type RepComparisonData,
} from "@/app/app/actions";
import { FLAGS } from "@/config/feature-flags";
import { VisionSideBySide } from "@/components/vision/vision-side-by-side";
import { BRAND } from "@/config/brand";
import { cn } from "@/lib/utils";
import {
  athleteMainCentered,
  athleteMainDenseFlow,
  athleteMainSpaced,
} from "@/components/shell/athlete-main-classes";

// ─── State shape ──────────────────────────────────────────────────────────────

type ScreenState =
  | { phase: "loading" }
  | { phase: "no_comparison"; repId: string; movementId: string }
  | { phase: "not_found" }
  | { phase: "ready"; data: RepComparisonData };

// ─── Component ────────────────────────────────────────────────────────────────

export function RealCompareScreen() {
  const params = useParams<{ repId: string }>();
  const router = useRouter();
  const [screen, setScreen] = useState<ScreenState>({ phase: "loading" });

  useEffect(() => {
    let cancelled = false;

    getRepComparisonForAthleteAction(params.repId).then((data) => {
      if (cancelled) return;
      if (!data) {
        // Could be not-found or genuinely no previous rep.
        // Attempt to load just the capture metadata to decide.
        setScreen({ phase: "not_found" });
      } else {
        setScreen({ phase: "ready", data });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [params.repId]);

  // ── Loading ───────────────────────────────────────────────────────────────────

  if (screen.phase === "loading") {
    return (
      <>
        <AthleteHeader
          title="Compare"
          back={{ href: "/app/progress" as Route, label: BRAND.nav.athlete.progress }}
        />
        <main className={cn(athleteMainCentered(), "py-12 sm:py-14")}>
          <div className="w-8 h-8 rounded-full bg-signal-red/20 animate-pulse" />
          <p className="text-vanta-smoke text-sm">Building before vs after…</p>
        </main>
      </>
    );
  }

  // ── Not found ────────────────────────────────────────────────────────────────

  if (screen.phase === "not_found") {
    return (
      <>
        <AthleteHeader
          title="Compare"
          back={{ href: "/app" as Route, label: BRAND.nav.athlete.home }}
        />
        <main className={athleteMainSpaced()}>
          <EmptyState
            title="No before rep yet."
            description="Take one more rep with the cue and this screen will light up."
            action={{ label: "Back to capture", href: "/app/grade" }}
          />
        </main>
      </>
    );
  }

  // ── No comparison available (action returned null) ────────────────────────────

  if (screen.phase === "no_comparison") {
    return (
      <>
        <AthleteHeader
          title="Compare"
          back={{ href: `/app/result/${screen.repId}` as Route }}
        />
        <main className={athleteMainSpaced()}>
          <EmptyState
            title="No before rep yet."
            description="Take one more rep with the cue and this screen will light up."
            action={{
              label: "Retry this movement",
              href: `/app/grade?movement=${screen.movementId}&retryOf=${screen.repId}` as Route,
            }}
          />
        </main>
      </>
    );
  }

  // ── Ready ─────────────────────────────────────────────────────────────────────

  const { data } = screen;
  const { current, previous, deltaScore, improved, improvedMetrics, slippedMetrics } =
    data;

  return (
    <>
      <AthleteHeader
        title="Compare"
        back={{ href: `/app/result/${current.repId}` as Route, label: "Result" }}
      />
      <main className={athleteMainDenseFlow()}>
        <Card accent={improved ? "green" : "amber"} flush>
          <div className="p-4 flex items-center justify-between gap-4">
            <div>
              <p className="label mb-2">Score delta</p>
              <p className="text-vanta-white text-3xl font-semibold">
                {improved ? "+" : ""}
                {deltaScore}
              </p>
              <p className="text-vanta-smoke text-sm mt-1">
                {improved
                  ? "The cue moved the rep in the right direction."
                  : "The rep slipped. Clean the cue and try again."}
              </p>
            </div>
            <Badge variant={improved ? "success" : "warning"}>
              {improved ? "Improved" : "Still chasing it"}
            </Badge>
          </div>
        </Card>

        <MetricGrid>
          <MetricCell label="Before" value={previous.totalScore} />
          <MetricCell label="After" value={current.totalScore} />
          <MetricCell
            label="Cue"
            value={current.primaryCueText ?? "Repeat clean"}
          />
          <MetricCell label="Confidence" value={current.confidenceScore} />
        </MetricGrid>

        <Card flush>
          <div className="p-4">
            <p className="label mb-3">What improved</p>
            {improvedMetrics.length > 0 ? (
              improvedMetrics.map((m) => (
                <MetricRow
                  key={m.label}
                  label={m.label}
                  value={`+${m.delta}`}
                  sublabel={`${m.before} → ${m.after}`}
                />
              ))
            ) : (
              <EmptyState
                title="No clear gain yet."
                description="This cue needs another clean look."
                compact
              />
            )}
          </div>
        </Card>

        <Card flush>
          <div className="p-4">
            <p className="label mb-3">What still needs work</p>
            {slippedMetrics.length > 0 ? (
              slippedMetrics.map((m) => (
                <MetricRow
                  key={m.label}
                  label={m.label}
                  value={m.delta}
                  sublabel={`${m.before} → ${m.after}`}
                />
              ))
            ) : (
              <MetricRow
                label="Main cue"
                value={current.primaryCueText ?? "Stay clean"}
                sublabel={current.primaryFaultName ?? "No major leak"}
              />
            )}
          </div>
        </Card>

        {FLAGS.v2MotionCapture ? (
          <Card flush>
            <div className="p-4">
              <p className="label mb-3">Side by side</p>
              <VisionSideBySide
                before={{ repId: previous.repId, label: "Before", context: { movementId: current.movementId } }}
                after={{ repId: current.repId, label: "After", context: { movementId: current.movementId } }}
                fetchVision={getAthleteRepVisionAction}
                mode="core"
              />
            </div>
          </Card>
        ) : null}

        <div className="flex flex-col gap-2">
          <Button
            variant="primary"
            fullWidth
            size="lg"
            onClick={() =>
              router.push(
                `/app/grade?movement=${current.movementId}&retryOf=${current.repId}`
              )
            }
          >
            Another rep
          </Button>
          <Button
            variant="secondary"
            fullWidth
            onClick={() => router.push(`/app/session/${current.sessionId}`)}
          >
            Finish session
          </Button>
          <Button variant="ghost" fullWidth onClick={() => router.push("/app/progress")}>
            View progress
          </Button>
        </div>
      </main>
    </>
  );
}
