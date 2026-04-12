"use client";

import type { Route } from "next";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AnalysisCameraAngle } from "@/types/analysis";
import type { MovementId } from "@/types/movements";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Button } from "@/components/ui/button";
import { Badge, ConfidenceBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MetricCell, MetricGrid, MetricRow } from "@/components/ui/metric-row";
import { ScoreChip } from "@/components/ui/score-chip";
import { ACTIVE_MOVEMENTS } from "@/modules/movements";
import { COPY } from "@/config/brand";
import {
  finishDemoSession,
  getCorrectionStreak,
  getDemoComparison,
  getEarnedAchievements,
  getImprovementEvents,
  getMovementProgress,
  getProgressShareText,
  getRepRecord,
  getSessionRewardSummary,
  getSessionRecord,
  getSessionRepRecords,
  getSessionShareText,
  getTodayFocus,
  loadDemoAthleteState,
  type DemoAthleteState,
  type DemoRepSource,
  resetDemoAthleteState,
  saveDemoAthleteState,
  submitDemoRep,
} from "@/lib/demo-athlete-session";
import {
  loadAthleteStateAction,
  startSessionAction,
  submitRepAction,
  finishSessionAction,
  createRepCaptureAction,
  analyzeRepAction,
} from "@/app/app/actions";
import { uploadRepVideoWithProgress, UploadError } from "@/lib/supabase/upload-client";
import { FLAGS } from "@/config/feature-flags";
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";

const CAMERA_OPTIONS: Record<
  MovementId,
  Array<{ id: AnalysisCameraAngle; label: string; note: string }>
> = {
  "first-step-acceleration": [
    { id: "side", label: "Side", note: "Best read for push and first-step shape." },
    { id: "rear_45", label: "Rear 45", note: "Still solid if the launch line is clear." },
    { id: "front", label: "Front", note: "Works, but confidence drops." },
  ],
  "sprint-mechanics": [
    { id: "side", label: "Side", note: "Best for posture, strike, and rhythm." },
    { id: "rear_45", label: "Rear 45", note: "Useful when lane space is tight." },
    { id: "front", label: "Front", note: "Good enough for beta, not ideal." },
  ],
  "basic-jump-takeoff": [
    { id: "side", label: "Side", note: "Best for load and takeoff timing." },
    { id: "front", label: "Front", note: "Okay for symmetry, lighter on confidence." },
    { id: "rear_45", label: "Rear 45", note: "Falls back to side-style scoring." },
  ],
  "landing-mechanics": [
    { id: "front_45", label: "Front 45", note: "Best for knee line and control." },
    { id: "side", label: "Side", note: "Good for absorption and trunk shape." },
    { id: "front", label: "Front", note: "Works, but details get softer." },
  ],
};

function formatShortDate(input: string) {
  return new Date(input).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function formatShortTime(input: string) {
  return new Date(input).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

function useDemoAthlete() {
  const [state, setState] = useState<DemoAthleteState | null>(null);
  const [sessionIdCache, setSessionIdCache] = useState<string | null>(null);

  useEffect(() => {
    if (FLAGS.demoMode) {
      setState(loadDemoAthleteState());
    } else {
      // Production: load from Supabase; fall back to a blank slate while loading
      loadAthleteStateAction()
        .then((loaded) => {
          setState(loaded ?? {
            version: 1,
            athleteName: "Athlete",
            athleteTag: "Team",
            lastMovementId: "first-step-acceleration",
            currentSessionId: null,
            sessions: [],
            reps: [],
          });
        })
        .catch(() => {
          // If Supabase is unreachable, surface empty state gracefully
          setState({
            version: 1,
            athleteName: "Athlete",
            athleteTag: "Team",
            lastMovementId: "first-step-acceleration",
            currentSessionId: null,
            sessions: [],
            reps: [],
          });
        });
    }
  }, []);

  /**
   * Demo mode: write-through to localStorage and update React state.
   * Real mode: update React state immediately (optimistic), mutations
   *            happen via server actions called from the screens.
   */
  const persist = (nextState: DemoAthleteState) => {
    if (FLAGS.demoMode) {
      saveDemoAthleteState(nextState);
    }
    setState(nextState);
  };

  /**
   * Starts a real session on the server and returns the DB session ID.
   * In demo mode this is a no-op returning null (session managed locally).
   */
  const startRealSession = async (movementId: MovementId): Promise<string | null> => {
    if (FLAGS.demoMode) return null;
    try {
      const id = await startSessionAction(movementId);
      setSessionIdCache(id);
      return id;
    } catch {
      return null;
    }
  };

  /**
   * Submits a rep to the real analysis pipeline and refreshes local state.
   * Returns { repCaptureId, totalScore, requiresReview } or null on failure.
   * In demo mode this is a no-op (handled by submitDemoRep in callers).
   */
  const submitRealRep = async (
    sessionId: string,
    movementId: MovementId,
    source: DemoRepSource,
    cameraAngle: import("@/types/analysis").AnalysisCameraAngle,
    retryOfRepId?: string | null
  ): Promise<{ repCaptureId: string; totalScore: number; confidenceLevel: "high" | "medium" | "low"; requiresReview: boolean } | null> => {
    if (FLAGS.demoMode) return null;
    try {
      const result = await submitRepAction({
        sessionId,
        movementId,
        source,
        cameraAngle,
        retryOfRepId,
      });
      // Refresh state from server so subsequent reads have the new rep
      const refreshed = await loadAthleteStateAction();
      if (refreshed) setState(refreshed);
      return {
        repCaptureId: result.repCaptureId,
        totalScore: result.totalScore,
        confidenceLevel: result.confidenceLevel,
        requiresReview: result.requiresReview,
      };
    } catch {
      return null;
    }
  };

  /**
   * Closes a session on the server (computes scores, grants achievements).
   * In demo mode this is a no-op.
   */
  const finishRealSession = async (sessionId: string): Promise<void> => {
    if (FLAGS.demoMode) return;
    try {
      await finishSessionAction(sessionId);
      const refreshed = await loadAthleteStateAction();
      if (refreshed) setState(refreshed);
    } catch {
      // Non-fatal; UI state already updated
    }
  };

  /**
   * Re-reads the full athlete state from Supabase and updates React state.
   * Used after a two-phase upload so the processing screen can find the new
   * rep record. In demo mode this is a no-op.
   */
  const refreshFromServer = async (): Promise<void> => {
    if (FLAGS.demoMode) return;
    try {
      const refreshed = await loadAthleteStateAction();
      if (refreshed) setState(refreshed);
    } catch {
      // Non-fatal
    }
  };

  return {
    state,
    ready: state !== null,
    isDemo: FLAGS.demoMode,
    sessionIdCache,
    persist,
    startRealSession,
    submitRealRep,
    finishRealSession,
    refreshFromServer,
    reset: () => {
      if (!FLAGS.demoMode) return state;
      const nextState = resetDemoAthleteState();
      setState(nextState);
      track("demo_reset", { source: "athlete" });
      return nextState;
    },
  };
}

function ScreenLoading({
  title,
  detail = "Pulling your demo session.",
}: {
  title: string;
  detail?: string;
}) {
  return (
    <>
      <AthleteHeader title={title} />
      <main
        className="flex-1 px-4 py-8 flex flex-col gap-4"
        aria-busy="true"
        aria-live="polite"
      >
        <Card flush>
          <div className="p-5 flex flex-col gap-3">
            <Badge variant="demo">Beta mode</Badge>
            <p className="text-vanta-white text-base font-medium">Loading athlete view</p>
            <p className="text-vanta-smoke text-sm">{detail}</p>
            <div className="h-2 bg-vanta-steel rounded-sm overflow-hidden">
              <div className="h-full w-2/3 bg-signal-red animate-pulse" />
            </div>
          </div>
        </Card>
      </main>
    </>
  );
}

function MovementPill({
  active,
  children,
  onClick,
}: {
  active: boolean;
  children: ReactNode;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "px-3 py-2 rounded-sm border text-left text-xs font-mono uppercase tracking-widest transition-colors",
        active
          ? "border-signal-red bg-signal-red/10 text-vanta-white"
          : "border-vanta-steel bg-vanta-obsidian text-vanta-smoke hover:text-vanta-ash"
      )}
    >
      {children}
    </button>
  );
}

function ShareCard({
  title,
  detail,
  copyText,
}: {
  title: string;
  detail: string;
  copyText: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      return;
    }

    await navigator.clipboard.writeText(copyText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  return (
    <Card accent="blue" flush>
      <div className="p-4 flex items-center justify-between gap-4">
        <div>
          <p className="label mb-1">{title}</p>
          <p className="text-vanta-white text-sm font-medium">Shareable progress card</p>
          <p className="text-vanta-smoke text-xs mt-1">{detail}</p>
        </div>
        <Button variant={copied ? "secondary" : "ghost"} onClick={handleCopy}>
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </Card>
  );
}

function SessionRepList({
  sessionId,
  state,
}: {
  sessionId: string;
  state: DemoAthleteState;
}) {
  const reps = getSessionRepRecords(state, sessionId);

  if (reps.length === 0) {
    return (
      <EmptyState
        title="No reps in this session yet."
        description="Start with one clean rep, then build from the cue."
        compact
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {reps.map((rep, index) => (
        <Link
          key={rep.repId}
          href={`/app/result/${rep.repId}`}
          className="border border-vanta-steel rounded-sm bg-vanta-obsidian px-4 py-3 flex items-center justify-between"
        >
          <div>
            <p className="text-vanta-white text-sm font-medium">Rep {index + 1}</p>
            <p className="text-vanta-smoke text-xs">
              {rep.result.primaryCue?.athleteCue ?? "Stack another clean rep."}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <ConfidenceBadge confidence={rep.result.confidenceRating.level} />
            <ScoreChip score={rep.result.totalScore} size="sm" />
          </div>
        </Link>
      ))}
    </div>
  );
}

export function AthleteHomeScreen() {
  const router = useRouter();
  const { state, ready } = useDemoAthlete();

  if (!ready || !state) {
    return <ScreenLoading title="Home" detail="Building your focus board." />;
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

  return (
    <>
      <AthleteHeader />
      <main className="flex-1 px-4 py-5 flex flex-col gap-5">
        <Card accent="red" flush>
          <div className="p-4 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <Badge variant="demo" className="mb-2">
                  Vanta Trials
                </Badge>
                <p className="text-vanta-white text-xl font-semibold">
                  Serious progress for phase-1 movement work.
                </p>
                <p className="text-vanta-smoke text-sm mt-1">
                  One mission per session. Progress only counts when the correction
                  changes the rep.
                </p>
              </div>
              <div className="text-right">
                <p className="text-vanta-smoke text-[10px] font-mono uppercase tracking-widest">
                  Best rep
                </p>
                <p className="text-vanta-white text-3xl font-mono font-bold">
                  {overallBestRep?.result.totalScore ?? "—"}
                </p>
              </div>
            </div>

            <div className="border border-vanta-steel rounded-sm bg-vanta-obsidian px-4 py-3">
              <p className="label mb-1">Today&apos;s trial</p>
              <p className="text-vanta-white text-lg font-semibold">
                {focusProgress.trial.title}
              </p>
              <p className="text-vanta-smoke text-sm mt-1">{focusProgress.currentMission.title}</p>
              <p className="text-vanta-ash text-xs mt-2">
                {focusProgress.currentMission.description}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <Button
                variant="primary"
                size="lg"
                fullWidth
                onClick={() => router.push(`/app/capture?movement=${focus.movement.id}`)}
              >
                {openSession?.movementId === focus.movement.id
                  ? "Continue live mission"
                  : "Enter trial"}
              </Button>
              <Button variant="ghost" fullWidth onClick={() => router.push("/app/trials")}>
                Open all four trials
              </Button>
            </div>
          </div>
        </Card>

        <MetricGrid>
          <MetricCell label="Corrected reps" value={weekCorrected.length} />
          <MetricCell label="Current streak" value={overallStreak.current} />
          <MetricCell label="Best streak" value={overallStreak.best} />
          <MetricCell label="Achievements" value={earnedAchievements.length} />
        </MetricGrid>

        <section>
          <div className="flex items-center justify-between mb-3">
            <p className="label">Live reward layer</p>
            {openSession && (
              <Link
                href={`/app/session/${openSession.sessionId}`}
                className="text-vanta-smoke text-xs font-mono"
              >
                Session summary →
              </Link>
            )}
          </div>
          {openSession ? (
            <Card accent="green" flush>
              <div className="p-4 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <Badge variant="success" className="mb-2">
                      Live session
                    </Badge>
                    <p className="text-vanta-white text-lg font-semibold">
                      {openSessionProgress?.trial.title}
                    </p>
                    <p className="text-vanta-smoke text-sm">
                      {openSessionProgress?.currentMission.title}
                    </p>
                  </div>
                  {openSessionBestRep ? (
                    <ScoreChip
                      score={openSessionBestRep.result.totalScore}
                      size="lg"
                      showBand
                    />
                  ) : (
                    <Badge variant="pending">No reps yet</Badge>
                  )}
                </div>
                <MetricGrid>
                  <MetricCell
                    label="Best rep"
                    value={openSessionBestRep?.result.totalScore ?? "—"}
                  />
                  <MetricCell label="Corrected" value={openSessionCorrected} />
                  <MetricCell
                    label="Target"
                    value={`${openSessionProgress?.currentMission.targetScore ?? focus.targetScore}+`}
                  />
                  <MetricCell
                    label="Streak"
                    value={openSessionProgress?.correctionStreak.current ?? 0}
                  />
                </MetricGrid>
              </div>
            </Card>
          ) : (
            <EmptyState
              title="No live mission."
              description="Enter a trial, lock one correction, and prove it on the next rep."
              compact
            />
          )}
        </section>

        <section>
          <p className="label mb-3">Phase-1 trials</p>
          <div className="flex flex-col gap-2">
            {ACTIVE_MOVEMENTS.map((movement) => {
              const progress = getMovementProgress(state, movement.id);
              return (
                <Link
                  key={movement.id}
                  href={`/app/capture?movement=${movement.id}`}
                  className="border border-vanta-steel bg-vanta-obsidian rounded-sm px-4 py-3 flex items-center justify-between gap-4"
                >
                  <div>
                    <p className="text-vanta-white text-sm font-medium">{progress.trial.title}</p>
                    <p className="text-vanta-smoke text-xs">{progress.currentMission.title}</p>
                  </div>
                  <div className="text-right">
                    {progress.bestRep ? (
                      <>
                        <p className="text-vanta-white font-mono text-lg font-bold">
                          {progress.bestRep.result.totalScore}
                        </p>
                        <p className="text-vanta-smoke text-[10px] uppercase tracking-widest font-mono">
                          best
                        </p>
                      </>
                    ) : (
                      <Badge variant="pending">No reps</Badge>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      </main>
    </>
  );
}

/** Max video upload size enforced client-side before touching Storage. */
const MAX_VIDEO_SIZE_BYTES = 200 * 1024 * 1024; // 200 MB

export function AthleteCaptureScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { state, ready, persist, startRealSession, submitRealRep, refreshFromServer } =
    useDemoAthlete();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const movementParam = searchParams.get("movement") as MovementId | null;
  const retryOfRepId = searchParams.get("retryOf");
  const [movementId, setMovementId] = useState<MovementId>("first-step-acceleration");
  const [cameraAngle, setCameraAngle] = useState<AnalysisCameraAngle>("side");
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<
    | "invalid_type"
    | "too_large"
    | "upload_failed"
    | "missing_movement"
    | "record_failed"
    | "auth_expired"
    | "permission_denied"
    | null
  >(null);

  useEffect(() => {
    if (!state) {
      return;
    }

    const nextMovement = movementParam ?? state.lastMovementId;
    setMovementId(nextMovement);
    setCameraAngle(CAMERA_OPTIONS[nextMovement][0].id);
  }, [movementParam, state]);

  if (!ready || !state) {
    return <ScreenLoading title="Capture" detail="Loading movement options." />;
  }

  const movement = ACTIVE_MOVEMENTS.find((item) => item.id === movementId)!;
  const movementProgress = getMovementProgress(state, movementId);
  const retryRep = retryOfRepId ? getRepRecord(state, retryOfRepId) : null;
  const selectedAngle = CAMERA_OPTIONS[movementId].find(
    (option) => option.id === cameraAngle
  );

  // ─── Demo submit (localStorage-backed, seeded data) ────────────────────────

  const handleDemoSubmit = (source: DemoRepSource) => {
    setBusy(true);
    const outcome = submitDemoRep(state, {
      movementId,
      source,
      cameraAngle,
      retryOfRepId,
    });
    persist(outcome.state);

    track("clip_upload", {
      movementId,
      source,
      cameraAngle,
      sessionId: outcome.session.sessionId,
    });
    if (retryOfRepId) {
      const previousRep = getRepRecord(state, retryOfRepId);
      track("retry_started", {
        originalRepId: retryOfRepId,
        movementId,
        previousScore: previousRep?.result.totalScore ?? 0,
      });
    }
    track("analysis_completed", {
      repId: outcome.rep.repId,
      movementId,
      score: outcome.rep.result.totalScore,
      confidenceLevel: outcome.rep.result.confidenceRating.level,
      requiresReview: outcome.rep.result.confidenceRating.requiresReview,
      provider: outcome.rep.result.provider,
    });
    if (retryOfRepId) {
      const previousRep = getRepRecord(state, retryOfRepId);
      const delta = outcome.rep.result.totalScore - (previousRep?.result.totalScore ?? 0);
      track("retry_completed", {
        newRepId: outcome.rep.repId,
        originalRepId: retryOfRepId,
        movementId,
        scoreDelta: delta,
        improved: delta > 0,
      });
    }
    router.push(`/app/processing/${outcome.rep.repId}`);
  };

  // ─── Production: score without a video file (model-only, not camera capture) ─

  const handleScoreWithoutClip = async () => {
    setBusy(true);
    setUploadError(null);
    try {
      let sessionId = state.currentSessionId;
      const openSession = sessionId
        ? state.sessions.find(
            (s) =>
              s.sessionId === sessionId &&
              s.finishedAt === null &&
              s.movementId === movementId
          )
        : null;
      if (!openSession) {
        sessionId = await startRealSession(movementId);
        if (!sessionId) throw new Error("Session start failed");
      }

      track("clip_upload", {
        movementId,
        source: "model_only",
        cameraAngle,
        sessionId: sessionId!,
      });
      if (retryOfRepId) {
        const previousRep = getRepRecord(state, retryOfRepId);
        track("retry_started", {
          originalRepId: retryOfRepId,
          movementId,
          previousScore: previousRep?.result.totalScore ?? 0,
        });
      }

      const result = await submitRealRep(
        sessionId!,
        movementId,
        "model_only",
        cameraAngle,
        retryOfRepId
      );
      if (!result) throw new Error("Rep submission failed");

      track("analysis_completed", {
        repId: result.repCaptureId,
        movementId,
        score: result.totalScore,
        confidenceLevel: result.confidenceLevel,
        requiresReview: result.requiresReview,
        provider: "production",
      });
      if (retryOfRepId) {
        const previousRep = getRepRecord(state, retryOfRepId);
        const delta = result.totalScore - (previousRep?.result.totalScore ?? 0);
        track("retry_completed", {
          newRepId: result.repCaptureId,
          originalRepId: retryOfRepId,
          movementId,
          scoreDelta: delta,
          improved: delta > 0,
        });
      }
      router.push(`/app/processing/${result.repCaptureId}`);
    } catch {
      setUploadError("record_failed");
      setBusy(false);
    }
  };

  // ─── Production upload path (real file → Storage → analyze) ───────────────

  const handleUploadFile = async (file: File) => {
    // Validate movement selection
    if (!movementId) {
      setUploadError("missing_movement");
      return;
    }

    // Validate MIME type
    if (!file.type.startsWith("video/")) {
      setUploadError("invalid_type");
      return;
    }

    // Validate size
    if (file.size > MAX_VIDEO_SIZE_BYTES) {
      setUploadError("too_large");
      return;
    }

    setUploadError(null);
    setUploadProgress(0);
    setBusy(true);

    try {
      // Ensure an active session exists for this movement
      let sessionId = state.currentSessionId;
      const openSession = sessionId
        ? state.sessions.find(
            (s) =>
              s.sessionId === sessionId &&
              s.finishedAt === null &&
              s.movementId === movementId
          )
        : null;
      if (!openSession) {
        sessionId = await startRealSession(movementId);
        if (!sessionId) throw new Error("Session start failed");
      }

      // Phase 1 — create rep_captures row with analysis_status = 'queued'
      const { repCaptureId, athleteId } = await createRepCaptureAction({
        sessionId: sessionId!,
        movementId,
        source: "upload",
        cameraAngle,
        retryOfRepId: retryOfRepId ?? null,
      });

      // Phase 2 — upload file to Storage with real XHR progress
      const { bucket, path } = await uploadRepVideoWithProgress(
        { athleteId, sessionId: sessionId!, repCaptureId, file },
        (percent) => setUploadProgress(percent)
      );

      // Phase 3 — stamp storage coords onto the row, then run analysis
      const result = await analyzeRepAction({
        repCaptureId,
        sessionId: sessionId!,
        movementId,
        source: "upload",
        cameraAngle,
        retryOfRepId: retryOfRepId ?? null,
        videoPath: path,
        storageBucket: bucket,
      });

      // Refresh local state so the processing screen can find the rep record
      await refreshFromServer();

      track("clip_upload", {
        movementId,
        source: "upload",
        cameraAngle,
        sessionId: sessionId!,
      });
      if (retryOfRepId) {
        const previousRep = getRepRecord(state, retryOfRepId);
        track("retry_started", {
          originalRepId: retryOfRepId,
          movementId,
          previousScore: previousRep?.result.totalScore ?? 0,
        });
      }
      track("analysis_completed", {
        repId: result.repCaptureId,
        movementId,
        score: result.totalScore,
        confidenceLevel: result.confidenceLevel,
        requiresReview: result.requiresReview,
        provider: "production",
      });
      if (retryOfRepId) {
        const previousRep = getRepRecord(state, retryOfRepId);
        const delta = result.totalScore - (previousRep?.result.totalScore ?? 0);
        track("retry_completed", {
          newRepId: result.repCaptureId,
          originalRepId: retryOfRepId,
          movementId,
          scoreDelta: delta,
          improved: delta > 0,
        });
      }

      router.push(`/app/processing/${result.repCaptureId}`);
    } catch (err) {
      if (err instanceof UploadError) {
        if (err.code === "not_authenticated") {
          setUploadError("auth_expired");
        } else if (err.code === "permission_denied") {
          setUploadError("permission_denied");
        } else if (err.code === "file_too_large") {
          setUploadError("too_large");
        } else {
          setUploadError("upload_failed");
        }
      } else if (
        err instanceof Error &&
        err.message.toLowerCase().includes("not authenticated")
      ) {
        // Catches "Not authenticated" thrown by createRepCaptureAction /
        // getAuthenticatedUser() before the XHR even starts.
        setUploadError("auth_expired");
      } else {
        setUploadError("upload_failed");
      }
      setBusy(false);
      setUploadProgress(null);
    }
  };

  return (
    <>
      <AthleteHeader title="Capture" back={{ href: "/app" }} />
      <main className="flex-1 px-4 py-5 flex flex-col gap-5">
        <Card flush>
          <div className="p-4 flex items-start justify-between">
            <div>
              <Badge variant="demo" className="mb-2">
                Vanta Trials
              </Badge>
              <p className="text-vanta-white text-lg font-semibold">{movement.name}</p>
              <p className="text-vanta-smoke text-sm">{movement.athletePrompt}</p>
            </div>
            {retryRep && (
              <div className="text-right">
                <p className="text-vanta-smoke text-[10px] font-mono uppercase tracking-widest">
                  Retrying
                </p>
                <p className="text-vanta-white text-2xl font-mono font-bold">
                  {retryRep.result.totalScore}
                </p>
              </div>
            )}
          </div>
        </Card>

        <Card accent="blue" flush>
          <div className="p-4 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="label mb-1">Session mission</p>
                <p className="text-vanta-white text-lg font-semibold">
                  {movementProgress.currentMission.title}
                </p>
                <p className="text-vanta-smoke text-sm mt-1">
                  {movementProgress.currentMission.description}
                </p>
              </div>
              <Badge variant="info">One mission</Badge>
            </div>
            <MetricGrid>
              <MetricCell
                label="Best rep"
                value={movementProgress.bestRep?.result.totalScore ?? "—"}
              />
              <MetricCell
                label="Target"
                value={`${movementProgress.currentMission.targetScore}+`}
              />
              <MetricCell
                label="Streak"
                value={movementProgress.correctionStreak.current}
              />
              <MetricCell
                label="Most improved"
                value={
                  movementProgress.mostImproved
                    ? `+${movementProgress.mostImproved.deltaScore}`
                    : "—"
                }
              />
            </MetricGrid>
          </div>
        </Card>

        <section>
          <p id="capture-movement-heading" className="label mb-3">
            Choose movement
          </p>
          <div
            className="grid grid-cols-2 gap-2"
            role="group"
            aria-labelledby="capture-movement-heading"
          >
            {ACTIVE_MOVEMENTS.map((movementOption) => (
              <MovementPill
                key={movementOption.id}
                active={movementOption.id === movementId}
                onClick={() => {
                  setMovementId(movementOption.id);
                  setCameraAngle(CAMERA_OPTIONS[movementOption.id][0].id);
                  setUploadError(null);
                }}
              >
                {movementOption.name}
              </MovementPill>
            ))}
          </div>
        </section>

        <section>
          <p id="capture-angle-heading" className="label mb-3">
            Angle
          </p>
          <div
            className="flex flex-col gap-2"
            role="group"
            aria-labelledby="capture-angle-heading"
          >
            {CAMERA_OPTIONS[movementId].map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={option.id === cameraAngle}
                onClick={() => setCameraAngle(option.id)}
                className={cn(
                  "border rounded-sm px-4 py-3 text-left transition-colors",
                  option.id === cameraAngle
                    ? "border-signal-red bg-signal-red/10"
                    : "border-vanta-steel bg-vanta-obsidian"
                )}
              >
                <div className="flex items-center justify-between">
                  <p className="text-vanta-white text-sm font-medium">{option.label}</p>
                  {option.id === cameraAngle && <Badge variant="default">Selected</Badge>}
                </div>
                <p className="text-vanta-smoke text-xs mt-1">{option.note}</p>
              </button>
            ))}
          </div>
        </section>

        {selectedAngle?.id === "front" && (
          <div className="border border-signal-amber/40 bg-signal-amber/10 rounded-sm px-4 py-3">
            <p className="text-signal-amber text-sm font-medium">Confidence will run lower.</p>
            <p className="text-vanta-ash text-xs mt-1">
              You&apos;ll still get a result, but this angle may route to manual fallback in beta.
            </p>
          </div>
        )}

        {retryRep ? (
          <Card accent="amber" flush>
            <div className="p-4">
              <p className="label mb-2">Cue to attack</p>
              <p className="text-vanta-white text-lg font-semibold">
                {retryRep.result.primaryCue?.athleteCue ?? "Stay sharp and move clean."}
              </p>
              <p className="text-vanta-smoke text-sm mt-1">
                Biggest leak: {retryRep.result.primaryFault?.name ?? "None tagged"}
              </p>
            </div>
          </Card>
        ) : (
          <Card flush>
            <div className="p-4">
              <p className="label mb-2">What to capture</p>
              <p className="text-vanta-white text-sm">
                One clean rep. No extra talk. Let the rep show the shape.
              </p>
            </div>
          </Card>
        )}

        {/* ── Error states ────────────────────────────────────────────────── */}
        {uploadError && (
          <div
            className="border border-signal-red/40 bg-signal-red/10 rounded-sm px-4 py-3"
            role="alert"
          >
            <p className="text-signal-red text-sm font-semibold">
              {uploadError === "invalid_type"
                ? "Invalid file type. Upload a video file (MP4, MOV, or WebM)."
                : uploadError === "too_large"
                  ? "File too large. Maximum upload size is 200 MB."
                  : uploadError === "auth_expired"
                    ? "Your session expired. Refresh the page and sign in again to upload."
                    : uploadError === "permission_denied"
                      ? "Upload blocked — storage permission error. Contact support if this persists."
                      : uploadError === "upload_failed"
                        ? "Upload failed. Check your connection and try again."
                        : uploadError === "record_failed"
                          ? "Could not run a score without a clip. Try again or upload a video."
                          : "Select a movement before uploading."}
            </p>
          </div>
        )}

        {/* ── Upload progress bar ─────────────────────────────────────────── */}
        {uploadProgress !== null && (
          <Card flush>
            <div className="p-4">
              <div className="flex items-center justify-between mb-2">
                <p
                  id="capture-upload-progress-label"
                  className="text-vanta-white text-sm font-medium"
                >
                  {uploadProgress < 100 ? "Uploading clip…" : "Analyzing rep…"}
                </p>
                <p className="text-vanta-smoke text-xs font-mono">{uploadProgress}%</p>
              </div>
              <div
                className="h-1.5 bg-vanta-steel rounded-full overflow-hidden"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={uploadProgress}
                aria-labelledby="capture-upload-progress-label"
              >
                <div
                  className="h-full bg-signal-red transition-all duration-300"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          </Card>
        )}

        {/* ── Action buttons ──────────────────────────────────────────────── */}
        <div className="flex flex-col gap-3">
          {!FLAGS.demoMode && (
            <Card flush>
              <div className="p-4">
                <p className="label mb-1">How capture works in beta</p>
                <p className="text-vanta-smoke text-sm leading-relaxed">
                  <strong className="text-vanta-ash font-medium">Upload a short clip</strong>{" "}
                  (MP4, MOV, or WebM) for analysis tied to your video.{" "}
                  <strong className="text-vanta-ash font-medium">
                    In-browser recording is not available
                  </strong>{" "}
                  in this release. Optionally use{" "}
                  <strong className="text-vanta-ash font-medium">Score without clip</strong> to
                  run the movement model only — useful for trying the app, not a substitute for
                  real footage.
                </p>
              </div>
            </Card>
          )}

          {/* Hidden file input — real MIME types listed to guide OS pickers */}
          <input
            ref={fileInputRef}
            type="file"
            aria-label="Choose a video file to upload"
            accept="video/mp4,video/quicktime,video/webm,video/x-msvideo,video/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Reset so the same file can be re-selected after a validation error
              e.target.value = "";
              if (!file) return;
              if (FLAGS.demoMode) {
                handleDemoSubmit("upload");
              } else {
                void handleUploadFile(file);
              }
            }}
          />

          {FLAGS.demoMode ? (
            <>
              <Card flush>
                <div className="p-4">
                  <p className="label mb-1">Demo capture</p>
                  <p className="text-vanta-smoke text-sm leading-relaxed">
                    No camera or microphone is used.{" "}
                    <strong className="text-vanta-ash font-medium">Run demo rep</strong> scores a
                    seeded rep locally; <strong className="text-vanta-ash font-medium">Upload clip</strong>{" "}
                    uses the file picker with the same demo pipeline.
                  </p>
                </div>
              </Card>
              <Button
                variant="primary"
                size="lg"
                fullWidth
                disabled={busy}
                aria-busy={busy && uploadProgress === null}
                aria-label="Run a simulated rep without camera or microphone"
                onClick={() => handleDemoSubmit("record")}
              >
                {busy && uploadProgress === null ? "Starting…" : "Run demo rep"}
              </Button>
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                disabled={busy}
                aria-busy={busy && uploadProgress !== null}
                onClick={() => {
                  setUploadError(null);
                  fileInputRef.current?.click();
                }}
              >
                Upload clip
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="primary"
                size="lg"
                fullWidth
                disabled={busy}
                aria-busy={busy && uploadProgress !== null}
                aria-label="Upload a video clip from your device for analysis"
                onClick={() => {
                  setUploadError(null);
                  fileInputRef.current?.click();
                }}
              >
                Upload clip
              </Button>
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                disabled={busy}
                aria-busy={busy && uploadProgress === null}
                aria-label="Run the movement model without a video clip (beta shortcut, not a recording)"
                onClick={() => void handleScoreWithoutClip()}
              >
                {busy && uploadProgress === null ? "Starting…" : "Score without clip"}
              </Button>
            </>
          )}

          {/* Seeded sample shortcut — demo mode only */}
          {FLAGS.demoMode && (
            <button
              type="button"
              disabled={busy}
              aria-label="Use a built-in sample clip for demo upload"
              onClick={() => handleDemoSubmit("upload")}
              className="text-vanta-smoke text-xs font-mono uppercase tracking-widest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black rounded-sm"
            >
              Use seeded sample upload
            </button>
          )}
        </div>
      </main>
    </>
  );
}

const PROCESSING_MESSAGES = [
  "Reading positions",
  "Scoring the rep",
  "Locking the cue",
];

export function AthleteProcessingScreen() {
  const params = useParams<{ repId: string }>();
  const router = useRouter();
  const { state, ready } = useDemoAthlete();
  const rep = ready && state ? getRepRecord(state, params.repId) : null;
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!rep) {
      return;
    }

    const cycle = window.setInterval(() => {
      setTick((current) => (current + 1) % PROCESSING_MESSAGES.length);
    }, 700);
    const done = window.setTimeout(() => {
      router.replace(`/app/result/${rep.repId}`);
    }, 2200);

    return () => {
      window.clearInterval(cycle);
      window.clearTimeout(done);
    };
  }, [rep, router]);

  if (!ready || !state) {
    return <ScreenLoading title="Processing" detail="Warming up analysis." />;
  }

  if (!rep) {
    // In production the rep may not be in state if this page is reached before
    // the state refresh completes. Show a neutral waiting screen rather than
    // the "gone" error so the athlete isn't confused.
    if (!FLAGS.demoMode) {
      return <ScreenLoading title="Processing" detail="Scoring your rep." />;
    }

    return (
      <>
        <AthleteHeader title="Processing" back={{ href: "/app/capture" }} />
        <main className="flex-1 px-4 py-8">
          <EmptyState
            title="That rep is gone."
            description="Start another rep from Capture."
            action={{ label: "Back to capture", href: "/app/capture" }}
          />
        </main>
      </>
    );
  }

  return (
    <>
      <AthleteHeader title="Processing" back={{ href: "/app/capture" }} />
      <main className="flex-1 px-4 py-8 flex flex-col items-center justify-center gap-5 text-center">
        <div className="w-24 h-24 rounded-full border border-signal-red/30 flex items-center justify-center">
          <div className="w-16 h-16 rounded-full border border-signal-red/60 flex items-center justify-center">
            <div className="w-8 h-8 rounded-full bg-signal-red/20 animate-pulse" />
          </div>
        </div>

        <div>
          <p className="text-vanta-white text-lg font-semibold">{PROCESSING_MESSAGES[tick]}</p>
          <p className="text-vanta-smoke text-sm mt-1">
            {rep.source === "upload"
              ? "Sample upload locked in."
              : "Demo rep simulated locally — no camera."}{" "}
            Result lands in a moment.
          </p>
        </div>

        <Card flush className="w-full max-w-sm">
          <div className="p-4">
            <MetricRow label="Movement" value={ACTIVE_MOVEMENTS.find((m) => m.id === rep.movementId)?.name ?? rep.movementId} />
            <MetricRow label="Input" value={rep.source === "upload" ? "Upload" : "Simulated"} />
            <MetricRow label="Angle" value={rep.cameraAngle.replace("_", " ")} />
            <MetricRow label="Pipeline" value={rep.analysisMode} />
          </div>
        </Card>
      </main>
    </>
  );
}

export function AthleteRepResultScreen() {
  const params = useParams<{ repId: string }>();
  const router = useRouter();
  const { state, ready } = useDemoAthlete();

  if (!ready || !state) {
    return <ScreenLoading title="Rep Result" detail="Loading scored rep." />;
  }

  const rep = getRepRecord(state, params.repId);
  if (!rep) {
    return (
      <>
        <AthleteHeader title="Rep Result" back={{ href: "/app" }} />
        <main className="flex-1 px-4 py-8">
          <EmptyState
            title="Result missing."
            description="That rep is not in this demo session anymore."
            action={{ label: "Start another rep", href: "/app/capture" }}
          />
        </main>
      </>
    );
  }

  const comparison = getDemoComparison(state, rep.repId);
  const movement = ACTIVE_MOVEMENTS.find((item) => item.id === rep.movementId)!;
  const weakestMetrics = [...rep.result.metricScores]
    .sort((a, b) => a.score - b.score)
    .slice(0, 3);
  const session = getSessionRecord(state, rep.sessionId);

  return (
    <>
      <AthleteHeader title="Rep Result" back={{ href: "/app", label: "Home" }} />
      <main className="flex-1 px-4 py-5 flex flex-col gap-4">
        {rep.result.confidenceRating.level === "low" && (
          <div className="border border-signal-red/40 bg-signal-red/10 rounded-sm px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-signal-red text-sm font-semibold">Low-confidence read</p>
                <p className="text-vanta-ash text-xs mt-1">
                  The beta still scored the rep, but this one should be treated like a soft read.
                </p>
              </div>
              <Badge variant="low-confidence">
                {rep.analysisMode === "manual-fallback" ? "Manual fallback" : "Low confidence"}
              </Badge>
            </div>
          </div>
        )}

        <Card flush>
          <div className="p-4 flex items-start justify-between gap-4">
            <div>
              <p className="label mb-2">{movement.name}</p>
              <ConfidenceBadge confidence={rep.result.confidenceRating.level} />
              <p className="text-vanta-smoke text-xs mt-2">
                Confidence score {rep.result.confidenceScore}
              </p>
            </div>
            <ScoreChip score={rep.result.totalScore} size="xl" showBand />
          </div>
        </Card>

        <Card accent={rep.result.primaryFault?.severity === "critical" ? "red" : "amber"} flush>
          <div className="p-4 flex flex-col gap-4">
            <div>
              <p className="label mb-1">{COPY.repAnalysis.primaryFault}</p>
              <p className="text-vanta-white text-lg font-semibold">
                {rep.result.primaryFault?.name ?? "No hard leak tagged"}
              </p>
              <p className="text-vanta-smoke text-sm mt-1">
                {rep.result.primaryFault?.observation ?? "This rep is clean enough to keep stacking."}
              </p>
            </div>

            <div className="border-t border-vanta-steel pt-4">
              <p className="label mb-1">{COPY.repAnalysis.primaryCue}</p>
              <p className="text-vanta-white text-2xl font-semibold">
                {rep.result.primaryCue?.athleteCue ?? "Repeat the same clean shape."}
              </p>
              <p className="text-vanta-smoke text-sm mt-1">
                {rep.result.primaryCue?.coachNote ?? "No extra coaching note needed here."}
              </p>
            </div>
          </div>
        </Card>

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

        <div className="flex flex-col gap-2">
          {rep.retryOfRepId ? (
            <Button
              variant="primary"
              fullWidth
              size="lg"
              onClick={() => router.push(`/app/compare/${rep.repId}`)}
            >
              See the change
            </Button>
          ) : (
            <Button
              variant="primary"
              fullWidth
              size="lg"
              onClick={() =>
                router.push(`/app/capture?movement=${rep.movementId}&retryOf=${rep.repId}`)
              }
            >
              Retry with cue
            </Button>
          )}
          <Button
            variant="secondary"
            fullWidth
            onClick={() => router.push(`/app/result/${rep.repId}/breakdown` as Route)}
          >
            Full breakdown
          </Button>
          {!rep.retryOfRepId && comparison && (
            <Button
              variant="ghost"
              fullWidth
              onClick={() => router.push(`/app/compare/${rep.repId}`)}
            >
              Compare to recent rep
            </Button>
          )}
          {session && (
            <Button
              variant="ghost"
              fullWidth
              onClick={() => router.push(`/app/session/${session.sessionId}`)}
            >
              Finish session
            </Button>
          )}
        </div>
      </main>
    </>
  );
}

export function AthleteBreakdownScreen() {
  const params = useParams<{ repId: string }>();
  const { state, ready } = useDemoAthlete();

  if (!ready || !state) {
    return <ScreenLoading title="Breakdown" detail="Pulling the full metric sheet." />;
  }

  const rep = getRepRecord(state, params.repId);
  if (!rep) {
    return (
      <>
        <AthleteHeader title="Breakdown" back={{ href: "/app" }} />
        <main className="flex-1 px-4 py-8">
          <EmptyState title="No breakdown found." compact />
        </main>
      </>
    );
  }

  return (
    <>
      <AthleteHeader title="Breakdown" back={{ href: `/app/result/${rep.repId}` as Route }} />
      <main className="flex-1 px-4 py-5 flex flex-col gap-4">
        <Card flush>
          <div className="p-4 flex items-start justify-between">
            <div>
              <p className="label mb-2">Full metric read</p>
              <p className="text-vanta-white text-lg font-semibold">
                {ACTIVE_MOVEMENTS.find((item) => item.id === rep.movementId)?.name}
              </p>
              <p className="text-vanta-smoke text-sm">
                Scored {formatShortTime(rep.result.analyzedAt)}
              </p>
            </div>
            <ScoreChip score={rep.result.totalScore} size="lg" showBand />
          </div>
        </Card>

        <Card flush>
          <div className="p-4">
            <p className="label mb-3">All metrics</p>
            {rep.result.metricScores.map((metric) => (
              <MetricRow
                key={metric.metricId}
                label={metric.label}
                value={
                  <div className="flex items-center gap-2 justify-end">
                    <span className="font-mono">{metric.score}</span>
                    <Badge variant={metric.score >= 75 ? "success" : metric.score >= 55 ? "warning" : "fault"}>
                      {metric.band.replace("-", " ")}
                    </Badge>
                  </div>
                }
                sublabel={`Weight ${Math.round(metric.weight * 100)}% • Confidence ${metric.confidenceScore}`}
              />
            ))}
          </div>
        </Card>

        <Card flush>
          <div className="p-4">
            <p className="label mb-3">Faults</p>
            {rep.result.detectedFaults.length > 0 ? (
              rep.result.detectedFaults.map((fault) => (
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
            {rep.result.recommendedCues.length > 0 ? (
              rep.result.recommendedCues.map((cue) => (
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

export function AthleteCompareScreen() {
  const params = useParams<{ repId: string }>();
  const router = useRouter();
  const { state, ready } = useDemoAthlete();

  if (!ready || !state) {
    return <ScreenLoading title="Compare" detail="Building before vs after." />;
  }

  const comparison = getDemoComparison(state, params.repId);
  if (!comparison) {
    const rep = getRepRecord(state, params.repId);
    return (
      <>
        <AthleteHeader
          title="Compare"
          back={{ href: (rep ? `/app/result/${rep.repId}` : "/app") as Route }}
        />
        <main className="flex-1 px-4 py-8">
          <EmptyState
            title="No before rep yet."
            description="Take one more rep with the cue and this screen will light up."
            action={{
              label: "Retry this movement",
              href: (rep
                ? `/app/capture?movement=${rep.movementId}&retryOf=${rep.repId}`
                : "/app/capture") as Route,
            }}
          />
        </main>
      </>
    );
  }

  const improved = comparison.deltaScore >= 0;

  return (
    <>
      <AthleteHeader
        title="Compare"
        back={{ href: `/app/result/${comparison.after.repId}` as Route, label: "Result" }}
      />
      <main className="flex-1 px-4 py-5 flex flex-col gap-4">
        <Card accent={improved ? "green" : "amber"} flush>
          <div className="p-4 flex items-center justify-between gap-4">
            <div>
              <p className="label mb-2">Score delta</p>
              <p className="text-vanta-white text-3xl font-semibold">
                {improved ? "+" : ""}
                {comparison.deltaScore}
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
          <MetricCell label="Before" value={comparison.before.result.totalScore} />
          <MetricCell label="After" value={comparison.after.result.totalScore} />
          <MetricCell label="Cue" value={comparison.after.result.primaryCue?.athleteCue ?? "Repeat clean"} />
          <MetricCell label="Confidence" value={comparison.after.result.confidenceScore} />
        </MetricGrid>

        <Card flush>
          <div className="p-4">
            <p className="label mb-3">What improved</p>
            {comparison.improvedMetrics.length > 0 ? (
              comparison.improvedMetrics.map((metric) => (
                <MetricRow
                  key={metric.label}
                  label={metric.label}
                  value={`+${metric.delta}`}
                  sublabel={`${metric.before} → ${metric.after}`}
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
            {comparison.slippedMetrics.length > 0 ? (
              comparison.slippedMetrics.map((metric) => (
                <MetricRow
                  key={metric.label}
                  label={metric.label}
                  value={metric.delta}
                  sublabel={`${metric.before} → ${metric.after}`}
                />
              ))
            ) : (
              <MetricRow
                label="Main cue"
                value={comparison.after.result.primaryCue?.athleteCue ?? "Stay clean"}
                sublabel={comparison.after.result.primaryFault?.name ?? "No major leak"}
              />
            )}
          </div>
        </Card>

        <div className="flex flex-col gap-2">
          <Button
            variant="primary"
            fullWidth
            size="lg"
            onClick={() =>
              router.push(
                `/app/capture?movement=${comparison.after.movementId}&retryOf=${comparison.after.repId}`
              )
            }
          >
            Another rep
          </Button>
          <Button
            variant="secondary"
            fullWidth
            onClick={() => router.push(`/app/session/${comparison.after.sessionId}`)}
          >
            Finish session
          </Button>
        </div>
      </main>
    </>
  );
}

export function AthleteSessionSummaryScreen() {
  const params = useParams<{ sessionId: string }>();
  const router = useRouter();
  const { state, ready, persist, finishRealSession } = useDemoAthlete();

  useEffect(() => {
    if (!state) {
      return;
    }

    const session = getSessionRecord(state, params.sessionId);
    if (session?.finishedAt === null) {
      if (FLAGS.demoMode) {
        persist(finishDemoSession(state, params.sessionId));
      } else {
        // Persist to real DB and update local state
        finishRealSession(params.sessionId).catch(() => {
          // Non-fatal; update local state regardless
          persist(finishDemoSession(state, params.sessionId));
        });
        // Optimistically update local state
        persist(finishDemoSession(state, params.sessionId));
      }
    }
  }, [params.sessionId, persist, finishRealSession, state]);

  if (!ready || !state) {
    return <ScreenLoading title="Session Summary" detail="Closing the session." />;
  }

  const session = getSessionRecord(state, params.sessionId);
  if (!session) {
    return (
      <>
        <AthleteHeader title="Session Summary" back={{ href: "/app" }} />
        <main className="flex-1 px-4 py-8">
          <EmptyState title="Session not found." compact />
        </main>
      </>
    );
  }

  const reps = getSessionRepRecords(state, session.sessionId);
  const scores = reps.map((rep) => rep.result.totalScore);
  const average = scores.length
    ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length)
    : 0;
  const reward = getSessionRewardSummary(state, session.sessionId);
  const movement = ACTIVE_MOVEMENTS.find((item) => item.id === session.movementId)!;

  return (
    <>
      <AthleteHeader title="Session Summary" back={{ href: "/app", label: "Home" }} />
      <main className="flex-1 px-4 py-5 flex flex-col gap-4">
        <Card flush>
          <div className="p-4 flex items-start justify-between gap-4">
            <div>
              <Badge variant="success" className="mb-2">
                Session closed
              </Badge>
              <p className="text-vanta-white text-lg font-semibold">{movement.name}</p>
              <p className="text-vanta-smoke text-sm">
                {formatShortDate(session.startedAt)} • {reps.length} reps
              </p>
            </div>
            <ScoreChip score={average} size="lg" showBand />
          </div>
        </Card>

        {reward && (
          <Card accent="green" flush>
            <div className="p-4 flex flex-col gap-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="label mb-1">Session reward layer</p>
                  <p className="text-vanta-white text-lg font-semibold">
                    {reward.mission.title}
                  </p>
                  <p className="text-vanta-smoke text-sm mt-1">
                    {reward.mission.description}
                  </p>
                </div>
                {reward.achievement ? (
                  <Badge variant="success">{reward.achievement.title}</Badge>
                ) : (
                  <Badge variant="pending">No achievement</Badge>
                )}
              </div>

              <MetricGrid>
                <MetricCell
                  label="Best rep"
                  value={reward.bestRep?.result.totalScore ?? "—"}
                />
                <MetricCell
                  label="Score delta"
                  value={`${reward.scoreDelta >= 0 ? "+" : ""}${reward.scoreDelta}`}
                />
                <MetricCell
                  label="Corrected reps"
                  value={reward.correctedRepCount}
                />
                <MetricCell
                  label="Finished"
                  value={session.finishedAt ? formatShortTime(session.finishedAt) : "—"}
                />
              </MetricGrid>

              <div className="border-t border-vanta-steel pt-4">
                <p className="label mb-1">Next mission</p>
                {reward.nextMission ? (
                  <>
                    <p className="text-vanta-white text-lg font-semibold">
                      {reward.nextMission.title}
                    </p>
                    <p className="text-vanta-smoke text-sm mt-1">
                      {reward.nextMission.description}
                    </p>
                    <p className="text-vanta-ash text-xs mt-2">
                      Target score: {reward.nextMission.targetScore}+
                    </p>
                  </>
                ) : (
                  <EmptyState title="No next mission built yet." compact />
                )}
              </div>
            </div>
          </Card>
        )}

        <MetricGrid>
          <MetricCell label="Best" value={scores.length ? Math.max(...scores) : "—"} />
          <MetricCell label="Avg" value={average || "—"} />
          <MetricCell
            label="Low confidence"
            value={reps.filter((rep) => rep.result.confidenceRating.level === "low").length}
          />
          <MetricCell
            label="Reps"
            value={reps.length}
          />
        </MetricGrid>

        <ShareCard
          title="Session share"
          detail="Copy a sharp summary card for the session result."
          copyText={getSessionShareText(state, session.sessionId)}
        />

        <section>
          <p className="label mb-3">Rep stack</p>
          <SessionRepList sessionId={session.sessionId} state={state} />
        </section>

        <div className="flex flex-col gap-2">
          <Button
            variant="primary"
            size="lg"
            fullWidth
            onClick={() => router.push(`/app/capture?movement=${session.movementId}`)}
          >
            Run next mission
          </Button>
          <Button variant="secondary" fullWidth onClick={() => router.push("/app/progress")}>
            View progress
          </Button>
        </div>
      </main>
    </>
  );
}

export function AthleteProgressScreen() {
  const { state, ready, reset } = useDemoAthlete();
  const [selectedMovementId, setSelectedMovementId] =
    useState<MovementId>("first-step-acceleration");

  useEffect(() => {
    if (state) {
      setSelectedMovementId(state.lastMovementId);
    }
  }, [state]);

  if (!ready || !state) {
    return <ScreenLoading title="Progress" detail="Charting session trends." />;
  }

  const selectedProgress = getMovementProgress(state, selectedMovementId);
  const chartData = selectedProgress.sessionScores.map((session, index) => ({
    name: `S${index + 1}`,
    score: session.totalScore,
  }));
  const totalSessions = state.sessions.filter((session) => session.repIds.length > 0).length;
  const earnedAchievements = getEarnedAchievements(state, selectedMovementId);

  return (
    <>
      <AthleteHeader title="Progress" />
      <main className="flex-1 px-4 py-5 flex flex-col gap-5">
        <MetricGrid>
          <MetricCell label="Total reps" value={state.reps.length} />
          <MetricCell label="Sessions" value={totalSessions} />
          <MetricCell
            label="Best score"
            value={Math.max(...state.reps.map((rep) => rep.result.totalScore))}
          />
          <MetricCell
            label="Best rep"
            value={selectedProgress.bestRep?.result.totalScore ?? "—"}
          />
        </MetricGrid>

        <section>
          <p className="label mb-3">Movement</p>
          <div className="grid grid-cols-2 gap-2">
            {ACTIVE_MOVEMENTS.map((movement) => (
              <MovementPill
                key={movement.id}
                active={movement.id === selectedMovementId}
                onClick={() => setSelectedMovementId(movement.id)}
              >
                {movement.name}
              </MovementPill>
            ))}
          </div>
        </section>

        <Card accent="green" flush>
          <div className="p-4 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="label mb-1">Progress reward layer</p>
                <p className="text-vanta-white text-lg font-semibold">
                  {selectedProgress.trial.title}
                </p>
                <p className="text-vanta-smoke text-sm mt-1">
                  {selectedProgress.trend
                    ? `${selectedProgress.trend.direction} • ${selectedProgress.trend.deltaScore >= 0 ? "+" : ""}${selectedProgress.trend.deltaScore} from baseline`
                    : "Build the baseline first, then chase visible change."}
                </p>
              </div>
              {selectedProgress.coachValidation ? (
                <Badge variant="coach">Coach validated</Badge>
              ) : (
                <Badge variant="pending">Validation pending</Badge>
              )}
            </div>

            <MetricGrid>
              <MetricCell
                label="Current streak"
                value={selectedProgress.correctionStreak.current}
              />
              <MetricCell
                label="Best streak"
                value={selectedProgress.correctionStreak.best}
              />
              <MetricCell
                label="Trend"
                value={
                  selectedProgress.trend
                    ? `${selectedProgress.trend.deltaScore >= 0 ? "+" : ""}${selectedProgress.trend.deltaScore}`
                    : "—"
                }
              />
              <MetricCell
                label="Coach"
                value={
                  selectedProgress.coachValidation
                    ? selectedProgress.coachValidation.coachName
                    : "Pending"
                }
              />
            </MetricGrid>

            <div className="border-t border-vanta-steel pt-4">
              <p className="label mb-1">Most improved rep</p>
              {selectedProgress.mostImproved ? (
                <MetricRow
                  label={`Rep ${selectedProgress.mostImproved.after.repId.slice(-6)}`}
                  value={`+${selectedProgress.mostImproved.deltaScore}`}
                  sublabel={
                    selectedProgress.mostImproved.after.result.primaryCue?.athleteCue ??
                    "Correction applied"
                  }
                />
              ) : (
                <EmptyState
                  title="No corrected rep yet."
                  description="Retry from the cue and improvement will show up here."
                  compact
                />
              )}
            </div>

            {selectedProgress.coachValidation && (
              <p className="text-vanta-ash text-xs">
                {selectedProgress.coachValidation.coachName} validated rep{" "}
                {selectedProgress.coachValidation.rep.result.totalScore} on{" "}
                {formatShortDate(selectedProgress.coachValidation.validatedAt)}.
              </p>
            )}
          </div>
        </Card>

        <Card flush>
          <div className="p-4">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <p className="text-vanta-white text-lg font-semibold">
                  {selectedProgress.trial.title}
                </p>
                <p className="text-vanta-smoke text-sm">
                  {selectedProgress.trend
                    ? `${selectedProgress.trend.direction} • ${selectedProgress.trend.deltaScore >= 0 ? "+" : ""}${selectedProgress.trend.deltaScore} from baseline`
                    : "No trend yet"}
                </p>
              </div>
              {selectedProgress.latestRep ? (
                <ScoreChip score={selectedProgress.latestRep.result.totalScore} size="lg" showBand />
              ) : (
                <Badge variant="pending">No data</Badge>
              )}
            </div>

            {chartData.length > 0 ? (
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <XAxis dataKey="name" tick={{ fill: "#6B6B6B", fontSize: 12 }} axisLine={false} tickLine={false} />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fill: "#6B6B6B", fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        background: "#111111",
                        border: "1px solid #2A2A2A",
                        color: "#F5F5F5",
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="score"
                      stroke="#E63946"
                      strokeWidth={2}
                      dot={{ r: 4, fill: "#E63946" }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <EmptyState
                title="No trend yet."
                description="Complete one session for this movement and the line will show up here."
                compact
              />
            )}
          </div>
        </Card>

        <ShareCard
          title="Progress share"
          detail="Copy a progress card with trend, best rep, and validation status."
          copyText={getProgressShareText(state, selectedMovementId)}
        />

        <Card flush>
          <div className="p-4">
            <p className="label mb-3">Achievements</p>
            {earnedAchievements.length > 0 ? (
              earnedAchievements.slice(0, 4).map((achievement) => (
                <MetricRow
                  key={`${achievement.code}-${achievement.earnedAt}`}
                  label={achievement.title}
                  value={achievement.movementId === selectedMovementId ? "Earned" : "Unlocked"}
                  sublabel={achievement.description}
                />
              ))
            ) : (
              <EmptyState
                title="No achievements yet."
                description="Real improvement unlocks them as sessions stack up."
                compact
              />
            )}
          </div>
        </Card>

        <section>
          <p className="label mb-3">By movement</p>
          <div className="flex flex-col gap-2">
            {ACTIVE_MOVEMENTS.map((movement) => {
              const progress = getMovementProgress(state, movement.id);
              return (
                <Link
                  key={movement.id}
                  href={`/app/capture?movement=${movement.id}`}
                  className="border border-vanta-steel bg-vanta-obsidian rounded-sm px-4 py-3 flex items-center justify-between"
                >
                  <div>
                    <p className="text-vanta-white text-sm font-medium">{progress.trial.title}</p>
                    <p className="text-vanta-smoke text-xs">
                      {progress.trend
                        ? `${progress.trend.direction} • target ${progress.targetScore}+`
                        : "No data yet"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-vanta-white text-lg font-mono font-bold">
                      {progress.bestRep?.result.totalScore ?? "—"}
                    </p>
                    <p className="text-vanta-smoke text-[10px] font-mono uppercase tracking-widest">
                      best
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        <Button variant="ghost" fullWidth onClick={reset}>
          Reset demo history
        </Button>
      </main>
    </>
  );
}

export function AthleteTrialsScreen() {
  const router = useRouter();
  const { state, ready } = useDemoAthlete();

  if (!ready || !state) {
    return <ScreenLoading title="Trials" detail="Loading phase-1 targets." />;
  }

  const cards = ACTIVE_MOVEMENTS.map((movement) => {
    const progress = getMovementProgress(state, movement.id);
    const passed = (progress.bestRep?.result.totalScore ?? 0) >= progress.targetScore;
    const live =
      state.currentSessionId !== null &&
      getSessionRecord(state, state.currentSessionId)?.movementId === movement.id;
    return { movement, progress, passed, live };
  });

  return (
    <>
      <AthleteHeader title="Trials" />
      <main className="flex-1 px-4 py-5 flex flex-col gap-5">
        <Card accent="blue" flush>
          <div className="p-4">
            <Badge variant="demo" className="mb-2">
              Trials home
            </Badge>
            <p className="text-vanta-white text-lg font-semibold">Phase-1 movement trials</p>
            <p className="text-vanta-smoke text-sm mt-1">
              Sharp, serious, and measurable. One mission per session. No filler rewards.
            </p>
          </div>
        </Card>

        <section>
          <p className="label mb-3">Trial cards</p>
          <div className="flex flex-col gap-3">
            {cards.map(({ movement, progress, passed, live }) => (
              <Card key={movement.id} flush>
                <div className="p-4 flex flex-col gap-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-vanta-white text-lg font-semibold">
                        {progress.trial.title}
                      </p>
                      <p className="text-vanta-smoke text-sm mt-1">
                        {progress.trial.summary}
                      </p>
                      <p className="text-vanta-ash text-xs mt-2">
                        {progress.trial.standard}
                      </p>
                    </div>
                    {live ? (
                      <Badge variant="info">Live</Badge>
                    ) : passed ? (
                      <Badge variant="success">Cleared</Badge>
                    ) : (
                      <Badge variant="warning">In play</Badge>
                    )}
                  </div>

                  <div className="border border-vanta-steel rounded-sm px-4 py-3 bg-vanta-charcoal">
                    <p className="label mb-1">Assigned mission</p>
                    <p className="text-vanta-white text-base font-medium">
                      {progress.currentMission.title}
                    </p>
                    <p className="text-vanta-smoke text-sm mt-1">
                      {progress.currentMission.description}
                    </p>
                  </div>

                  <MetricGrid>
                    <MetricCell
                      label="Best rep"
                      value={progress.bestRep?.result.totalScore ?? "—"}
                    />
                    <MetricCell label="Target" value={`${progress.targetScore}+`} />
                    <MetricCell
                      label="Streak"
                      value={progress.correctionStreak.current}
                    />
                    <MetricCell
                      label="Most improved"
                      value={
                        progress.mostImproved ? `+${progress.mostImproved.deltaScore}` : "—"
                      }
                    />
                  </MetricGrid>

                  <div className="flex items-center justify-between gap-4 text-xs text-vanta-smoke">
                    <span>
                      {progress.trend
                        ? `${progress.trend.direction} ${progress.trend.deltaScore >= 0 ? "+" : ""}${progress.trend.deltaScore}`
                        : "No trend yet"}
                    </span>
                    <span>
                      {progress.coachValidation
                        ? `${progress.coachValidation.coachName} validated`
                        : "Coach validation pending"}
                    </span>
                  </div>

                  <Button
                    variant="primary"
                    fullWidth
                    onClick={() => router.push(`/app/capture?movement=${movement.id}`)}
                  >
                    {live ? "Continue mission" : "Enter trial"}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
