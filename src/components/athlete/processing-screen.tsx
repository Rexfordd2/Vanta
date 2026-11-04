"use client";

/**
 * RealProcessingScreen
 *
 * Production processing page for /app/processing/[repId].
 * Loads the real rep_captures row by repId, verifies athlete ownership, and
 * drives the full analysis handoff lifecycle:
 *
 *   queued   → triggers analysis via triggerRepAnalysisFromCaptureAction
 *   failed   → same trigger path (acts as retry from processing page bootstrap)
 *   processing → polls every 2 s until terminal status is reached
 *   completed / published / needs_review / graded → redirects to /app/result/[repId]
 *   failed / grading_failed (terminal after retry) → shows error + in-page retry + support path
 *   timed_out → shows after POLL_TIMEOUT_MS of no terminal status; provides
 *               a manual re-trigger + escape to /app/grade
 *
 * Demo mode is handled separately in demo-screens.tsx and is never rendered here.
 *
 * Stranding prevention
 * ─────────────────────
 * A rep stuck in "processing" (e.g. work died after stamping status) would spin
 * forever without a safety timeout. POLL_TIMEOUT_MS caps the wait; then the user
 * sees recovery UI and can re-trigger or escape.
 *
 * Retry poll loop
 * ────────────────
 * The in-page retry (from failed or timed_out states) re-triggers analysis then
 * enters the same poll-until-terminal loop rather than jumping directly to
 * "done". This makes the retry path safe for both the current synchronous engine
 * and any future async pipeline.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { Route } from "next";
import { useParams, useRouter } from "next/navigation";
import { resolveResultHrefFromCapture } from "@/lib/capture/resolve-result-destination";
import { FLAGS } from "@/config/feature-flags";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { BRAND } from "@/config/brand";
import { cn } from "@/lib/utils";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { clearInflightRep } from "@/lib/athlete/inflight-rep";
import { RepAnalysisTimeline } from "@/components/athlete/rep-pipeline-timeline";
import {
  athleteMainCentered,
  athleteMainSpaced,
  athleteMainStack,
} from "@/components/shell/athlete-main-classes";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MetricRow } from "@/components/ui/metric-row";
import { ACTIVE_MOVEMENTS } from "@/modules/movements";
import {
  getRepCaptureForAthleteAction,
  triggerRepAnalysisFromCaptureAction,
  type RepCaptureSnapshot,
} from "@/app/app/actions";
import type { AnalysisStatus } from "@/lib/supabase/database.types";

// ─── Constants ────────────────────────────────────────────────────────────────

const PROCESSING_MESSAGES = [
  "Reading positions",
  "Scoring the rep",
  "Locking the cue",
] as const;

/** How often to poll the DB for status change while in "processing" state. */
const POLL_INTERVAL_MS = 2_000;

/**
 * Maximum time to wait for a "processing" rep to reach a terminal state before
 * surfacing a timeout recovery screen. Video probe + grading can exceed a single
 * serverless slice; 5 minutes avoids false timeouts for typical uploads.
 */
const POLL_TIMEOUT_MS = 300_000;

function pipelineStatusSubtitle(status: AnalysisStatus): string {
  switch (status) {
    case "uploaded":
      return "Uploaded — starting processing…";
    case "queued":
      return "Queued — handing off to the processor…";
    case "processing":
      return "Processing video (metadata & motion samples)…";
    case "processed":
      return "Processed — preparing grade…";
    case "grading":
      return "Grading your rep…";
    default:
      return "Working…";
  }
}

// ─── Screen state machine ─────────────────────────────────────────────────────

type ScreenPhase =
  | { phase: "loading" }
  | { phase: "not_found" }
  | { phase: "working"; rep: RepCaptureSnapshot; tick: number }
  | { phase: "done"; repId: string }
  | { phase: "failed"; rep: RepCaptureSnapshot; error?: string; retrying: boolean }
  | { phase: "timed_out"; rep: RepCaptureSnapshot; retrying: boolean; error?: string };

// ─── Component ────────────────────────────────────────────────────────────────

export function RealProcessingScreen() {
  const params = useParams<{ repId: string }>();
  const router = useRouter();

  const [screen, setScreen] = useState<ScreenPhase>({ phase: "loading" });
  const [redirectSlow, setRedirectSlow] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickRef = useRef(0);
  const activeRepId = params.repId;
  const retryOpRef = useRef(0);

  /** Clear both the poll interval and the safety timeout. */
  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  /**
   * Advance the state machine based on a fresh rep snapshot.
   * Terminal statuses stop the poll; transient statuses keep it running.
   */
  const applySnapshot = useCallback(
    (rep: RepCaptureSnapshot, errorMsg?: string) => {
      const { analysisStatus } = rep;

      if (
        analysisStatus === "completed" ||
        analysisStatus === "published" ||
        analysisStatus === "needs_review" ||
        analysisStatus === "graded"
      ) {
        stopPolling();
        setScreen({ phase: "done", repId: rep.id });
        return;
      }

      if (analysisStatus === "failed" || analysisStatus === "grading_failed") {
        stopPolling();
        const msg =
          errorMsg ??
          (typeof rep.uploadError === "string" ? rep.uploadError : undefined);
        const defaultMsg =
          analysisStatus === "grading_failed"
            ? "We couldn’t finish grading this rep. Try again or film with clearer lighting."
            : undefined;
        setScreen({
          phase: "failed",
          rep,
          error: msg ?? defaultMsg,
          retrying: false,
        });
        return;
      }

      // queued or processing — keep showing the working spinner
      setScreen((prev) =>
        prev.phase === "working" ? { ...prev, rep } : { phase: "working", rep, tick: 0 }
      );
    },
    [stopPolling]
  );

  const applySnapshotRef = useRef(applySnapshot);
  applySnapshotRef.current = applySnapshot;

  /**
   * Start the 2 s poll loop plus the safety timeout for a rep that is
   * already in "processing" status. Both are cleared by stopPolling().
   */
  const startPolling = useCallback(
    (rep: RepCaptureSnapshot, cancelled: () => boolean) => {
      pollRef.current = setInterval(async () => {
        const updated = await getRepCaptureForAthleteAction(rep.id);
        if (!cancelled() && updated) {
          applySnapshot(updated);
        }
      }, POLL_INTERVAL_MS);

      timeoutRef.current = setTimeout(() => {
        if (!cancelled()) {
          stopPolling();
          setScreen({ phase: "timed_out", rep, retrying: false });
        }
      }, POLL_TIMEOUT_MS);
    },
    [applySnapshot, stopPolling]
  );

  // ── Bootstrap: load rep, trigger if queued/failed, start polling ─────────────
  useEffect(() => {
    let cancelled = false;
    const isCancelled = () => cancelled;

    async function bootstrap() {
      const snapshot = await getRepCaptureForAthleteAction(activeRepId);
      if (cancelled) return;

      if (!snapshot) {
        setScreen({ phase: "not_found" });
        return;
      }

      clearInflightRep();

      const { analysisStatus } = snapshot;

      // Trigger analysis immediately for reps that haven't started yet.
      // "failed" reps re-enter this path so the user can retry without a
      // separate button press on first landing.
      if (analysisStatus === "queued" || analysisStatus === "failed" || analysisStatus === "grading_failed" || analysisStatus === "uploaded") {
        setScreen({ phase: "working", rep: snapshot, tick: 0 });

        const result = await triggerRepAnalysisFromCaptureAction(activeRepId);
        if (cancelled) return;

        if (result.success) {
          const payload = result.data;
          if (payload.outcome === "triggered" || payload.outcome === "already_complete") {
            // Analysis completed synchronously: poll once to get the real status,
            // then enter the loop in case the engine ever becomes async.
            const fresh = await getRepCaptureForAthleteAction(activeRepId);
            if (cancelled) return;

            if (fresh) {
              const { analysisStatus: freshStatus } = fresh;
              if (
                freshStatus === "completed" ||
                freshStatus === "published" ||
                freshStatus === "needs_review" ||
                freshStatus === "graded"
              ) {
                setScreen({ phase: "done", repId: activeRepId });
                return;
              }
              // Still processing (async engine) — enter polling loop
              applySnapshot(fresh);
              if (
                freshStatus === "queued" ||
                freshStatus === "uploaded" ||
                freshStatus === "processing" ||
                freshStatus === "processed" ||
                freshStatus === "grading"
              ) {
                startPolling(fresh, isCancelled);
              }
            } else {
              // Rare: row vanished after analysis — redirect anyway since
              // triggerRepAnalysisFromCaptureAction reported success.
              setScreen({ phase: "done", repId: activeRepId });
            }
          }
        } else {
          // Analysis failed — re-fetch to get the updated status row
          const updated = await getRepCaptureForAthleteAction(activeRepId);
          if (!cancelled) {
            applySnapshot(updated ?? snapshot, result.error.message);
          }
        }
        return;
      }

      // Completed/published/needs_review on first load → go straight to result
      if (
        analysisStatus === "completed" ||
        analysisStatus === "published" ||
        analysisStatus === "needs_review" ||
        analysisStatus === "graded"
      ) {
        setScreen({ phase: "done", repId: activeRepId });
        return;
      }

      // Still in "processing" on first load — poll until terminal with timeout
      if (analysisStatus === "processing" || analysisStatus === "processed" || analysisStatus === "grading") {
        setScreen({ phase: "working", rep: snapshot, tick: 0 });
        startPolling(snapshot, isCancelled);
        return;
      }

      // Catch-all for any unexpected status
      applySnapshot(snapshot);
    }

    bootstrap();

    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [activeRepId, applySnapshot, startPolling, stopPolling]);

  // ── Tick the spinner message while in working state ──────────────────────────
  useEffect(() => {
    if (screen.phase !== "working") return;
    const id = setInterval(() => {
      tickRef.current = (tickRef.current + 1) % PROCESSING_MESSAGES.length;
      setScreen((prev) =>
        prev.phase === "working" ? { ...prev, tick: tickRef.current } : prev
      );
    }, 700);
    return () => clearInterval(id);
  }, [screen.phase]);

  // ── Redirect on success ───────────────────────────────────────────────────────
  useEffect(() => {
    if (screen.phase !== "done") return;
    const repId = screen.repId;
    let settled = false;
    let fallbackTimer = 0;
    let hardTimer = 0;
    const go = (href: string) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(fallbackTimer);
      // Document navigation. A client-only replace can stay on this screen
      // while the result route compiles, with aria-busy left on indefinitely.
      window.location.assign(href);
    };
    fallbackTimer = window.setTimeout(() => {
      go(`/app/result/${repId}`);
    }, 8_000);
    hardTimer = window.setTimeout(() => {
      setRedirectSlow(true);
      if (!settled) {
        go(`/app/result/${repId}`);
      }
    }, 12_000);
    void getRepCaptureForAthleteAction(repId)
      .then((snapshot) => {
        if (!snapshot) {
          go(`/app/result/${repId}`);
          return;
        }
        go(
          resolveResultHrefFromCapture({
            repId,
            uploadMetadata: snapshot.uploadMetadata,
            captureManifest: snapshot.captureManifest,
          })
        );
      })
      .catch(() => {
        go(`/app/result/${repId}`);
      });
    return () => {
      settled = true;
      window.clearTimeout(fallbackTimer);
      window.clearTimeout(hardTimer);
    };
  }, [screen]);

  useEffect(() => {
    if (FLAGS.demoMode) return;
    const client = getSupabaseBrowserClient();
    let cancelled = false;
    let channel: ReturnType<typeof client.channel> | null = null;

    void (async () => {
      if (cancelled) return;
      // The Clerk access-token client rejects getSession(). Realtime uses the
      // accessToken callback already attached to this client. Polling remains
      // the fallback if the channel cannot subscribe.
      channel = client
        .channel(`rep_capture_${activeRepId}`)
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "rep_captures",
            filter: `id=eq.${activeRepId}`,
          },
          () => {
            void getRepCaptureForAthleteAction(activeRepId).then((updated) => {
              if (!cancelled && updated) {
                applySnapshotRef.current(updated);
              }
            });
          }
        )
        .subscribe();
    })();

    return () => {
      cancelled = true;
      if (channel) {
        void client.removeChannel(channel);
      }
    };
  }, [activeRepId]);

  // ── In-page retry: re-trigger then poll until terminal ────────────────────────
  async function handleRetry(rep: RepCaptureSnapshot) {
    const op = ++retryOpRef.current;
    setScreen({ phase: "failed", rep, retrying: true });

    const result = await triggerRepAnalysisFromCaptureAction(rep.id);

    if (retryOpRef.current !== op) return;

    if (result.success) {
      const payload = result.data;
      if (payload.outcome === "triggered" || payload.outcome === "already_complete") {
        const fresh = await getRepCaptureForAthleteAction(rep.id);

        if (retryOpRef.current !== op) return;

        if (fresh) {
          const { analysisStatus } = fresh;
          if (
            analysisStatus === "completed" ||
            analysisStatus === "published" ||
            analysisStatus === "needs_review" ||
            analysisStatus === "graded"
          ) {
            setScreen({ phase: "done", repId: rep.id });
            return;
          }
          setScreen({ phase: "working", rep: fresh, tick: 0 });
          startPolling(fresh, () => retryOpRef.current !== op);
        } else {
          setScreen({ phase: "done", repId: rep.id });
        }
      }
    } else {
      setScreen({
        phase: "failed",
        rep,
        error: result.error.message,
        retrying: false,
      });
    }
  }

  // ── Timeout recovery: same pattern as handleRetry ────────────────────────────
  async function handleTimeoutRetry(rep: RepCaptureSnapshot) {
    const op = ++retryOpRef.current;
    setScreen({ phase: "timed_out", rep, retrying: true });

    const result = await triggerRepAnalysisFromCaptureAction(rep.id);

    if (retryOpRef.current !== op) return;

    if (result.success) {
      const payload = result.data;
      if (payload.outcome === "triggered" || payload.outcome === "already_complete") {
        const fresh = await getRepCaptureForAthleteAction(rep.id);

        if (retryOpRef.current !== op) return;

        if (fresh) {
          const { analysisStatus } = fresh;
          if (
            analysisStatus === "completed" ||
            analysisStatus === "published" ||
            analysisStatus === "needs_review" ||
            analysisStatus === "graded"
          ) {
            setScreen({ phase: "done", repId: rep.id });
            return;
          }
          setScreen({ phase: "working", rep: fresh, tick: 0 });
          startPolling(fresh, () => retryOpRef.current !== op);
        } else {
          setScreen({ phase: "done", repId: rep.id });
        }
      }
    } else {
      setScreen({
        phase: "failed",
        rep,
        error: result.error.message,
        retrying: false,
      });
    }
  }

  // ─── Renders ──────────────────────────────────────────────────────────────────

  if (screen.phase === "loading") {
    return (
      <>
        <AthleteHeader title="Processing" />
        <main
          className={cn(athleteMainCentered(), "py-14 sm:py-16")}
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <div
            className="w-8 h-8 rounded-full bg-signal-red/20 animate-pulse"
            aria-hidden="true"
          />
          <p className="text-vanta-smoke text-sm">Starting analysis…</p>
        </main>
      </>
    );
  }

  if (screen.phase === "not_found") {
    return (
      <>
        <AthleteHeader
          title="Processing"
          back={{ href: "/app/grade" as Route, label: BRAND.nav.athlete.grade }}
        />
        <main className={athleteMainSpaced()}>
          <EmptyState
            title="Rep not found."
            description="That clip isn't linked to your account. Start a new rep from Capture."
            action={{ label: "Back to capture", href: "/app/grade" }}
          />
        </main>
      </>
    );
  }

  if (screen.phase === "done") {
    return (
      <>
        <AthleteHeader title="Processing" />
        <main
          className={cn(athleteMainCentered(), "py-14 sm:py-16")}
          role="status"
          aria-live="polite"
          aria-busy={redirectSlow ? "false" : "true"}
        >
          <div
            className="w-8 h-8 rounded-full bg-signal-red/20 animate-pulse"
            aria-hidden="true"
          />
          <p className="text-vanta-smoke text-sm">
            {redirectSlow
              ? "Opening your result is taking longer than usual."
              : "Redirecting to result…"}
          </p>
          {redirectSlow ? (
            <a className="text-sm underline" href={`/app/result/${screen.repId}`}>
              Open your result
            </a>
          ) : null}
        </main>
      </>
    );
  }

  if (screen.phase === "failed") {
    const { rep, error, retrying } = screen;
    const movementName =
      ACTIVE_MOVEMENTS.find((m) => m.id === rep.movementId)?.name ?? rep.movementId;

    return (
      <>
        <AthleteHeader
          title="Processing"
          back={{ href: "/app/grade" as Route, label: BRAND.nav.athlete.grade }}
        />
        <main className={athleteMainStack()}>
          <Card flush>
            <div
              className="p-4 flex flex-col gap-2"
              role="alert"
              aria-live="assertive"
            >
              <p className="text-vanta-white font-semibold">Analysis failed</p>
              <p className="text-vanta-smoke text-sm">
                {error ??
                  rep.uploadError ??
                  "Something went wrong while scoring this rep."}
              </p>
            </div>
          </Card>

          <Card flush>
            <div className="p-4">
              <MetricRow label="Movement" value={movementName} />
              {rep.cameraAngle && (
                <MetricRow label="Angle" value={rep.cameraAngle.replace(/_/g, " ")} />
              )}
              {rep.durationMs && (
                <MetricRow label="Duration" value={`${Math.round(rep.durationMs / 1000)}s`} />
              )}
            </div>
          </Card>

          <div className="flex flex-col gap-3">
            <Button
              type="button"
              variant="primary"
              fullWidth
              disabled={retrying}
              aria-busy={retrying}
              onClick={() => handleRetry(rep)}
            >
              {retrying ? "Retrying…" : "Retry analysis"}
            </Button>

            <Button
              type="button"
              variant="ghost"
              fullWidth
              onClick={() => router.push("/app/grade")}
            >
              Start a new rep
            </Button>
          </div>

          <p className="text-vanta-smoke text-xs text-center">
            Repeated failures? Contact support and reference rep ID:{" "}
            <span className="font-mono">{rep.id.slice(0, 8)}</span>
          </p>
        </main>
      </>
    );
  }

  if (screen.phase === "timed_out") {
    const { rep, retrying } = screen;
    const movementName =
      ACTIVE_MOVEMENTS.find((m) => m.id === rep.movementId)?.name ?? rep.movementId;

    return (
      <>
        <AthleteHeader
          title="Processing"
          back={{ href: "/app/grade" as Route, label: BRAND.nav.athlete.grade }}
        />
        <main className={athleteMainStack()}>
          <Card flush>
            <div className="p-4 flex flex-col gap-2">
              <p className="text-vanta-white font-semibold">Analysis is taking longer than expected</p>
              <p className="text-vanta-smoke text-sm">
                Your clip uploaded successfully. The scoring step is delayed.
                Tap retry to attempt analysis again, or start a fresh rep.
              </p>
            </div>
          </Card>

          <Card flush>
            <div className="p-4">
              <MetricRow label="Movement" value={movementName} />
              {rep.cameraAngle && (
                <MetricRow label="Angle" value={rep.cameraAngle.replace(/_/g, " ")} />
              )}
              {rep.durationMs && (
                <MetricRow label="Duration" value={`${Math.round(rep.durationMs / 1000)}s`} />
              )}
            </div>
          </Card>

          <div className="flex flex-col gap-3">
            <Button
              type="button"
              variant="primary"
              fullWidth
              disabled={retrying}
              aria-busy={retrying}
              onClick={() => handleTimeoutRetry(rep)}
            >
              {retrying ? "Retrying…" : "Retry analysis"}
            </Button>

            <Button
              type="button"
              variant="ghost"
              fullWidth
              onClick={() => router.push("/app/grade")}
            >
              Start a new rep
            </Button>
          </div>

          <p className="text-vanta-smoke text-xs text-center">
            Rep ID for support: <span className="font-mono">{rep.id.slice(0, 8)}</span>
          </p>
        </main>
      </>
    );
  }

  // Working state (queued or processing)
  const { rep, tick } = screen;
  const movementName =
    ACTIVE_MOVEMENTS.find((m) => m.id === rep.movementId)?.name ?? rep.movementId;
  const source = rep.uploadMetadata.source as string | undefined;

  return (
    <>
      <AthleteHeader
        title="Processing"
        back={{ href: "/app/grade" as Route, label: BRAND.nav.athlete.grade }}
      />
      <main
        className={cn(athleteMainCentered(), "gap-6 py-14 sm:py-16")}
        aria-busy="true"
      >
        <div
          className="w-24 h-24 rounded-full border border-signal-red/30 flex items-center justify-center"
          aria-hidden="true"
        >
          <div className="w-16 h-16 rounded-full border border-signal-red/60 flex items-center justify-center">
            <div className="w-8 h-8 rounded-full bg-signal-red/20 animate-pulse" />
          </div>
        </div>

        <div role="status" aria-live="polite" aria-atomic="true">
          <p className="text-vanta-white text-lg font-semibold">
            {PROCESSING_MESSAGES[tick]}
          </p>
          <p className="text-vanta-smoke text-sm mt-1">
            <span className="block text-vanta-smoke/90">{pipelineStatusSubtitle(rep.analysisStatus)}</span>
            {source === "upload"
              ? "Your clip is on the server."
              : "No video clip — running a model-only score."}{" "}
            This page updates automatically.
          </p>
        </div>

        <RepAnalysisTimeline analysisStatus={rep.analysisStatus} />

        <Card flush className="w-full max-w-sm">
          <div className="p-4">
            <MetricRow label="Movement" value={movementName} />
            <MetricRow label="Status" value={pipelineStatusSubtitle(rep.analysisStatus)} />
            <MetricRow
              label="Input"
              value={source === "upload" ? "Video upload" : "No clip (model-only)"}
            />
            {rep.cameraAngle && (
              <MetricRow
                label="Angle"
                value={rep.cameraAngle.replace(/_/g, " ")}
              />
            )}
            {rep.durationMs && (
              <MetricRow
                label="Duration"
                value={`${Math.round(rep.durationMs / 1000)}s`}
              />
            )}
          </div>
        </Card>
      </main>
    </>
  );
}
