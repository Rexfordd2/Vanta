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
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  EvidenceRail,
  InstrumentPanel,
  PrimaryReadout,
  SignalState,
} from "@/components/ui/performance-system";
import { EmptyState } from "@/components/ui/empty-state";
import {
  ConfidenceIncompleteBanner,
  LowConfidenceBanner,
} from "@/components/ui/low-confidence-banner";
import {
  isRepUnconfident,
  UnconfidentClipGuidance,
} from "@/components/athlete/unconfident-clip-guidance";
import { MetricRow } from "@/components/ui/metric-row";
import { ScoreChip } from "@/components/ui/score-chip";
import Link from "next/link";
import { GameAttemptRecoveryBanner } from "@/components/athlete/game-attempt-recovery-banner";
import { RESULT_DISCLAIMER_SHORT } from "@/lib/trust/product-claims";
import { adaptRepResultToGenericAnalysis } from "@/lib/scoring/analysis-result-adapter";
import { adaptToGradeResult } from "@/lib/scoring/mode-result-adapters";
import { ACTIVE_MOVEMENTS } from "@/modules/movements";
import { COPY, BRAND } from "@/config/brand";
import { FLAGS } from "@/config/feature-flags";
import {
  getRepResultForAthleteAction,
  getRepCaptureForAthleteAction,
  getAthleteRepVideoPlaybackAction,
  type RepCaptureSnapshot,
  type RepResultData,
} from "@/app/app/actions";
import { SecureRepVideoPlayer } from "@/components/media/secure-rep-video-player";
import {
  athleteMainDenseFlow,
  athleteMainSpaced,
} from "@/components/shell/athlete-main-classes";
import { clearInflightRep } from "@/lib/athlete/inflight-rep";

// ─── Shared state shape ───────────────────────────────────────────────────────

const REVIEW_POLL_INTERVAL_MS = 5_000;

type ScreenState =
  | { phase: "loading" }
  | { phase: "not_found" }
  | { phase: "ready"; data: RepResultData }
  | { phase: "failed_capture"; capture: RepCaptureSnapshot };

/**
 * Loads a rep result and polls every 5 s when the rep is awaiting coach review.
 * Polling stops once published_to_athlete flips to true (coach has reviewed).
 */
function useRepResult(repId: string, pollForReview = true) {
  const router = useRouter();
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
        const capture = await getRepCaptureForAthleteAction(repId);
        if (cancelled) return;

        if (!capture) {
          setScreen({ phase: "not_found" });
          return;
        }

        const t = capture.analysisStatus;
        if (t === "failed" || t === "grading_failed") {
          setScreen({ phase: "failed_capture", capture });
          return;
        }

        if (
          t === "completed" ||
          t === "published" ||
          t === "needs_review" ||
          t === "graded"
        ) {
          setScreen({ phase: "not_found" });
          return;
        }

        router.replace(`/app/processing/${repId}`);
        return;
      }

      clearInflightRep();

      setScreen({ phase: "ready", data });

      // Poll while awaiting coach review (solo athletes have no coach to wait on)
      if (pollForReview && data.requiresReview && !data.publishedToAthlete) {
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
  }, [repId, router, stopPolling, pollForReview]);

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
function CoachReviewStatusAnnouncer({ data, solo = false }: { data: RepResultData; solo?: boolean }) {
  if (solo) return null;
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

/** Solo mode copy: no coach will review, so a low-confidence clip is a provisional grade. */
export const SOLO_PROVISIONAL_TITLE = "Provisional grade";
export const SOLO_PROVISIONAL_REASON =
  "This clip read with lower confidence than usual, so treat the grade as provisional. Retry with the cue below, with your whole body in frame and steady light, for a firmer read.";

/**
 * Confidence callouts driven only by persisted analysis + real gating rules.
 * Order: incomplete stored data → coach-review states → known low without review (edge).
 */
export function RepConfidenceCallouts({ data, solo = false }: { data: RepResultData; solo?: boolean }) {
  if (!data.confidenceKnown) {
    return (
      <ConfidenceIncompleteBanner
        awaitingCoachReview={!solo && data.requiresReview && !data.publishedToAthlete}
      />
    );
  }

  if (data.requiresReview && !data.publishedToAthlete) {
    if (solo) {
      return (
        <LowConfidenceBanner
          awaitingReview={false}
          title={SOLO_PROVISIONAL_TITLE}
          reason={SOLO_PROVISIONAL_REASON}
        />
      );
    }
    return <LowConfidenceBanner awaitingReview={true} />;
  }

  if (data.requiresReview && data.publishedToAthlete) {
    return <LowConfidenceBanner awaitingReview={false} />;
  }

  if (data.confidenceLevel === "low") {
    const primaryReason = data.confidenceReasons[0];
    const reason = solo
      ? primaryReason
        ? `${primaryReason} Use “Retry with cue” below for a cleaner sample.`
        : "The system scored this rep, but confidence was lower than usual. Retry with the cue to build a cleaner sample."
      : primaryReason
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
 * Shows provenance when a numeric grade is shown: automated vs coach-reviewed.
 * Hidden for unconfident / insufficient clips (those use Ungraded + review banners).
 */
function AnalysisProvenanceBanner({ data, solo = false }: { data: RepResultData; solo?: boolean }) {
  if (isRepUnconfident(data)) return null;

  const provenance =
    data.resultProvenance ??
    (data.requiresReview && data.publishedToAthlete
      ? "coach_reviewed"
      : "automated");
  const coachReviewed = provenance === "coach_reviewed";
  const insufficient = provenance === "insufficient_data";

  return (
    <Card flush>
      <div className="p-3 flex items-start gap-2">
        <span
          className={`text-xs font-semibold shrink-0 ${
            coachReviewed
              ? "text-signal-blue"
              : insufficient
                ? "text-signal-amber"
                : "text-signal-green"
          }`}
        >
          {coachReviewed
            ? "Coach-reviewed"
            : insufficient
              ? "Insufficient data"
              : "Automated analysis"}
        </span>
        <p className="text-vanta-smoke text-xs">
          {coachReviewed
            ? "Your coach confirmed or adjusted this grade. It is not a raw machine-only score."
            : insufficient
              ? "This capture needs more usable movement data before an automated grade can publish."
              : solo
                ? "Graded from pose landmarks extracted from your clip. Clips Vanta can't read clearly are marked provisional or ungraded instead of inventing a score."
                : "Graded from pose landmarks extracted from your clip. Low-confidence clips are held for coach review instead of inventing a score."}{" "}
          {RESULT_DISCLAIMER_SHORT}
        </p>
      </div>
    </Card>
  );
}

/**
 * Shows a short practice note when confidence is known but modest.
 * Never labels an insufficient / ungraded clip as a scored result.
 */
function BetaScoreBanner({ data }: { data: RepResultData }) {
  if (isRepUnconfident(data)) return null;
  if (data.confidenceScore > 35 && data.confidenceKnown) return null;
  return (
    <Card flush>
      <div className="p-3 flex items-start gap-2">
        <span className="text-signal-amber text-xs font-semibold shrink-0">Practice read</span>
        <p className="text-vanta-smoke text-xs">
          Useful for practice, not final measurement. Upload a clip from a stable side angle for a more
          precise read.
        </p>
      </div>
    </Card>
  );
}

function JointMapResultEvidence({
  data,
  movementName,
}: {
  data: RepResultData;
  movementName: string;
}) {
  const unconfident = isRepUnconfident(data);
  const observabilityState = unconfident
    ? "review"
    : data.requiresReview
      ? "review"
      : "complete";
  const signalTone = unconfident
    ? "critical"
    : data.requiresReview
      ? "warning"
      : data.confidenceKnown && data.confidenceLevel === "high"
        ? "verified"
        : "info";
  const signalLabel = unconfident
    ? "Ungraded"
    : data.requiresReview
      ? "Review"
      : data.confidenceKnown && data.confidenceLevel === "high"
        ? "High confidence"
        : "Evidence recorded";

  return (
    <InstrumentPanel
      eyebrow="Joint Map"
      title="Evidence path"
      description="What supports this rep result—and what Vanta intentionally does not claim."
      tone="info"
      status={<SignalState tone={signalTone}>{signalLabel}</SignalState>}
    >
      <div className="px-4 py-4 sm:px-5">
        <EvidenceRail
          steps={[
            {
              label: "Capture series",
              state: "complete",
              detail: data.hasStoredVideo
                ? "Stored video is linked to this rep."
                : "The rep record exists; stored-video playback is not available.",
            },
            {
              label: "Observability",
              state: observabilityState,
              detail: unconfident
                ? data.confidenceReasons[0] ??
                  "The evidence did not support a reliable published score."
                : data.confidenceKnown
                  ? `Confidence ${data.confidenceScore}/100. Low-confidence evidence is routed to review instead of being forced into a precise score.`
                  : "A numeric confidence value was not persisted for this rep.",
            },
            {
              label: "Movement profile",
              state: "complete",
              detail: movementName,
            },
            {
              label: "Phase-aware scoring",
              state: "gated",
              detail:
                "Joint Map phase events are video-derived proxies and do not change scoring windows until validation and repeatability gates pass.",
            },
            {
              label: "Kinetics",
              state: "gated",
              detail:
                "Phone video does not directly measure force, impulse, RFD, ground reaction force, or joint kinetics.",
            },
          ]}
        />
      </div>
    </InstrumentPanel>
  );
}

function resolveDisplayOverall(data: RepResultData): number | null {
  if (data.videoGrading) {
    if (data.videoGrading.sufficient && data.videoGrading.overallScore != null) {
      return data.videoGrading.overallScore;
    }
    return null;
  }
  return data.totalScore;
}

function formatCategoryScore(v: number | null): string {
  if (v == null) return "—";
  return String(Math.round(v));
}

function VideoPerformanceCard({ data }: { data: RepResultData }) {
  const vg = data.videoGrading;
  if (!vg) return null;

  if (!vg.sufficient) {
    return (
      <Card flush className="border border-signal-amber/20">
        <div className="p-4">
          <p className="label mb-2">Performance grade</p>
          <p className="text-vanta-white text-lg font-semibold mb-2">Insufficient data</p>
          <p className="text-vanta-smoke text-sm mb-3">
            We could not turn this video into a fair numeric grade. Common causes are missing body
            tracking, joints out of frame, very low lighting, or a clip that is too short after
            processing.
          </p>
          {vg.insufficientReasons.length > 0 && (
            <ul className="list-disc pl-5 text-vanta-smoke text-sm space-y-1 mb-4">
              {vg.insufficientReasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
          {vg.coachingTips.length > 0 && (
            <div>
              <p className="label mb-2">Next capture tips</p>
              <ul className="list-disc pl-5 text-vanta-ash text-sm space-y-1">
                {vg.coachingTips.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Card>
    );
  }

  const categories: Array<{ label: string; value: number | null; hint?: string }> = [
    { label: "Movement quality", value: vg.movementQualityScore },
    { label: "Joint alignment", value: vg.jointAlignmentScore },
    { label: "Velocity / intent", value: vg.velocityScore, hint: "From motion speed when available." },
    { label: "Tempo sync", value: vg.tempoSyncScore, hint: "Only when BPM and rep timing are available." },
    { label: "Rep consistency", value: vg.repConsistencyScore, hint: "Across repeats in this clip or vs recent reps." },
  ];

  return (
    <Card flush>
      <div className="p-4 space-y-4">
        <div>
          <p className="label mb-2">Performance breakdown</p>
          <p className="text-vanta-smoke text-xs">
            Scores are 0–100. Missing categories were not counted in your overall grade; weights were
            renormalized.
          </p>
        </div>
        {categories.map((c) => (
          <MetricRow
            key={c.label}
            label={c.label}
            value={formatCategoryScore(c.value)}
            sublabel={c.hint}
          />
        ))}
        {Object.keys(vg.normalizedWeights).length > 0 && (
          <p className="text-vanta-smoke text-xs">
            Weights used (normalized):{" "}
            {Object.entries(vg.normalizedWeights)
              .map(([k, v]) => `${k.replace(/_/g, " ")} ${Math.round(v * 100)}%`)
              .join(" · ")}
          </p>
        )}
        {vg.coachingTips.length > 0 && (
          <div>
            <p className="label mb-2">Coaching tips</p>
            <ul className="list-disc pl-5 text-vanta-ash text-sm space-y-1">
              {vg.coachingTips.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        )}
        {(vg.strengths.length > 0 || vg.improvements.length > 0) && (
          <div className="grid gap-3 sm:grid-cols-2">
            {vg.strengths.length > 0 && (
              <div>
                <p className="label mb-2 text-signal-green">What went well</p>
                <ul className="list-disc pl-5 text-vanta-ash text-sm space-y-1">
                  {vg.strengths.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            )}
            {vg.improvements.length > 0 && (
              <div>
                <p className="label mb-2 text-signal-amber">Focus next</p>
                <ul className="list-disc pl-5 text-vanta-ash text-sm space-y-1">
                  {vg.improvements.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

// ─── Result screen ────────────────────────────────────────────────────────────

export function RealRepResultScreen({ solo = false }: { solo?: boolean } = {}) {
  const params = useParams<{ repId: string }>();
  const router = useRouter();
  const screen = useRepResult(params.repId, !solo);

  if (screen.phase === "loading") return <Loading title="Rep Result" />;
  if (screen.phase === "not_found") return <NotFound title="Rep Result" />;
  if (screen.phase === "failed_capture") {
    const { capture } = screen;
    return (
      <>
        <AthleteHeader title="Rep Result" back={{ href: "/app", label: BRAND.nav.athlete.home }} />
        <main className={athleteMainSpaced()}>
          <EmptyState
            title="Scoring didn't finish"
            description={
              capture.uploadError ??
              "This rep stopped during processing or grading. Open the analysis screen to retry safely."
            }
            action={{ label: "Retry analysis", href: `/app/processing/${capture.id}` as Route }}
          />
        </main>
      </>
    );
  }

  const { data } = screen;
  const movementName =
    ACTIVE_MOVEMENTS.find((m) => m.id === data.movementId)?.name ??
    data.movementId;
  const weakestMetrics = [...data.metricScores]
    .sort((a, b) => a.score - b.score)
    .slice(0, 3);
  const displayOverall = resolveDisplayOverall(data);
  const unconfident = isRepUnconfident(data);
  const gradeView = adaptToGradeResult(adaptRepResultToGenericAnalysis(data));
  const showAttemptRecovery =
    data.gameAttemptId != null && data.challengeAttemptId == null;

  return (
    <>
      <AthleteHeader title="Rep Result" back={{ href: "/app", label: BRAND.nav.athlete.home }} />
      <main className={athleteMainDenseFlow()}>
        <CoachReviewStatusAnnouncer data={data} solo={solo} />
        {showAttemptRecovery ? (
          <GameAttemptRecoveryBanner
            repId={data.repId}
            attemptId={data.gameAttemptId!}
            gameModeId={data.gameModeId}
            challengeId={data.challengeId}
            movementId={data.movementId}
            arenaGame={data.arenaGame}
          />
        ) : null}
        <UnconfidentClipGuidance
          data={data}
          gameModeId={data.gameModeId}
          challengeId={data.challengeId}
          attemptId={data.gameAttemptId}
        />
        {!unconfident ? <AnalysisProvenanceBanner data={data} solo={solo} /> : null}
        {!unconfident ? <BetaScoreBanner data={data} /> : null}
        {!unconfident ? <RepConfidenceCallouts data={data} solo={solo} /> : null}
        {gradeView.unavailableMessages.length > 0 ? (
          <Card flush className="border border-edge/60">
            <div className="space-y-1 p-4 text-sm text-fg-muted">
              {gradeView.unavailableMessages.map((message) => (
                <p key={message}>{message}</p>
              ))}
            </div>
          </Card>
        ) : null}
        {data.captureTag ? (
          <p className="font-mono text-[10px] text-fg-subtle" data-testid="result-capture-tag">
            Vanta Capture Tag: {data.captureTag}
          </p>
        ) : null}

        <section aria-label="Rep video replay" className="space-y-2">
          <p className="label">Your capture</p>
          <SecureRepVideoPlayer
            key={data.repId}
            repCaptureId={data.repId}
            hasStoredVideo={data.hasStoredVideo}
            fetchSignedUrl={getAthleteRepVideoPlaybackAction}
            replayLabel="Replay your rep"
          />
        </section>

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

        <PrimaryReadout
          label={movementName}
          value={!unconfident && displayOverall != null ? displayOverall : "—"}
          status={
            <SignalState
              tone={
                unconfident
                  ? "critical"
                  : data.requiresReview
                    ? "warning"
                    : data.confidenceKnown && data.confidenceLevel === "high"
                      ? "verified"
                      : "info"
              }
            >
              {unconfident
                ? "Ungraded"
                : data.requiresReview
                  ? solo && !data.publishedToAthlete
                    ? "Provisional"
                    : "Review"
                  : data.confidenceKnown
                    ? `${data.confidenceLevel} confidence`
                    : "Confidence unavailable"}
            </SignalState>
          }
          support={
            unconfident
              ? "No reliable overall grade for this capture."
              : data.confidenceKnown
                ? `Confidence ${data.confidenceScore}/100 · movement-specific result`
                : "Movement-specific result · confidence value was not persisted"
          }
        />

        <JointMapResultEvidence data={data} movementName={movementName} />

        {!unconfident ? <VideoPerformanceCard data={data} /> : null}
        {!unconfident ? (
        <Card
          accent={
            data.leakClassification?.kind === "no_material_leak"
              ? undefined
              : data.primaryFaultSeverity === "critical"
                ? "red"
                : "amber"
          }
          flush
        >
          <div className="p-4 flex flex-col gap-4">
            <div>
              <p className="label mb-1">{COPY.repAnalysis.primaryFault}</p>
              <p className="text-vanta-white text-lg font-semibold">
                {data.leakClassification?.kind === "no_material_leak"
                  ? "No material leak"
                  : data.primaryFaultName ?? "Primary leak unavailable"}
              </p>
              <p className="text-vanta-smoke text-sm mt-1">
                {data.leakClassification?.kind === "no_material_leak"
                  ? `Clean relative to the pass threshold${
                      data.leakClassification.threshold != null
                        ? ` (${data.leakClassification.threshold})`
                        : ""
                    }.`
                  : data.primaryFaultObservation ??
                    "No structured primary leak was stored for this result."}
              </p>
              {data.leakClassification?.kind === "material_leak" &&
              data.primaryFaultId ? (
                <p className="text-vanta-smoke text-xs mt-2 font-mono">
                  Leak id: {data.primaryFaultId}
                </p>
              ) : null}
            </div>

            <div className="border-t border-vanta-steel pt-4">
              <p className="label mb-1">{COPY.repAnalysis.primaryCue}</p>
              <p className="text-vanta-white text-2xl font-semibold">
                {data.primaryCueText ?? "Cue unavailable"}
              </p>
              <p className="text-vanta-smoke text-sm mt-1">
                {data.primaryCueCoachNote ??
                  (data.nextAction
                    ? `Next action: ${data.nextAction}`
                    : "No coaching note stored.")}
              </p>
            </div>
          </div>
        </Card>
        ) : null}

        {!unconfident && weakestMetrics.length > 0 && (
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
            <Link href={"/app/game-modes/just-lift" as Route} className="block">
              <Button type="button" variant="ghost" fullWidth>
                Open Just Lift in Arcade
              </Button>
            </Link>
          )}
        </div>
      </main>
    </>
  );
}

// ─── Breakdown screen ─────────────────────────────────────────────────────────

export function RealBreakdownScreen({ solo = false }: { solo?: boolean } = {}) {
  const params = useParams<{ repId: string }>();
  const screen = useRepResult(params.repId, !solo);

  if (screen.phase === "loading") return <Loading title="Breakdown" />;
  if (screen.phase === "not_found") return <NotFound title="Breakdown" />;
  if (screen.phase === "failed_capture") {
    const { capture } = screen;
    return (
      <>
        <AthleteHeader
          title="Breakdown"
          back={{ href: "/app/grade" as Route, label: BRAND.nav.athlete.grade }}
        />
        <main className={athleteMainSpaced()}>
          <EmptyState
            title="Scoring didn't finish"
            description={
              capture.uploadError ??
              "This rep stopped during processing or grading. Open the analysis screen to retry safely."
            }
            action={{ label: "Retry analysis", href: `/app/processing/${capture.id}` as Route }}
          />
        </main>
      </>
    );
  }

  const { data } = screen;
  const movementName =
    ACTIVE_MOVEMENTS.find((m) => m.id === data.movementId)?.name ??
    data.movementId;
  const scoredAt = new Date(data.analyzedAt).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const displayOverall = resolveDisplayOverall(data);

  return (
    <>
      <AthleteHeader
        title="Breakdown"
        back={{ href: `/app/result/${data.repId}` as Route }}
      />
      <main className={athleteMainDenseFlow()}>
        <CoachReviewStatusAnnouncer data={data} solo={solo} />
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
            {displayOverall != null ? (
              <ScoreChip score={displayOverall} size="lg" showBand />
            ) : (
              <div className="text-right" data-testid="breakdown-not-graded">
                <p className="font-display text-vanta-smoke text-lg">Not graded</p>
                <p className="text-vanta-smoke text-xs">See why below</p>
              </div>
            )}
          </div>
        </Card>

        <VideoPerformanceCard data={data} />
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
