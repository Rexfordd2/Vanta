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
import type { LoadInput, LoadUnit } from "@/types/load-input";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { MusicBankPanel } from "@/components/athlete/music-bank-panel";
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
  listAthleteHistoryAction,
  listPersonalChallengeAttemptsAction,
  listPersonalChallengeLeaderboardAction,
  submitChallengeAttemptAction,
  type AthleteHistoryItem,
  type ChallengeAttemptDto,
  type PersonalLeaderboardEntryDto,
  type MusicTrackDto,
  startSessionAction,
  submitRepAction,
  finishSessionAction,
  createRepCaptureAction,
  analyzeRepAction,
} from "@/app/app/actions";
import { uploadRepVideoWithProgress } from "@/lib/supabase/upload-client";
import { FLAGS } from "@/config/feature-flags";
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import {
  ACCEPTED_VIDEO_MIME_TYPES,
  MAX_VIDEO_SIZE_LABEL,
  validateVideoUploadFile,
} from "@/lib/uploads/upload-validation";
import {
  classifyUploadFailure,
  getUploadFailureMessage,
  type UploadFailureReason,
} from "@/lib/uploads/upload-errors";
import {
  EXERCISE_LABELS,
  MVP_EXERCISE_OPTIONS,
  normalizeExerciseType,
  type ExerciseTypeId,
} from "@/lib/analysis/exercises";
import { listChallengeTemplates } from "@/lib/game/challenge-templates";
import { sanitizeMetronomeBpm } from "@/lib/game/metronome";
import { computeRhythmScore } from "@/lib/game/rhythm-scoring";
import { buildReplayBreakdown } from "@/lib/game/replay-breakdown";
import { AthleteReplayBreakdown } from "@/components/athlete/replay-breakdown";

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

function resolveMovementById(movementId: string | null | undefined) {
  const fallbackMovement = ACTIVE_MOVEMENTS[0];
  const movement = ACTIVE_MOVEMENTS.find((item) => item.id === movementId) ?? fallbackMovement;
  if (!movement) {
    throw new Error("No active movements configured");
  }
  return movement;
}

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

type JustLiftSourceLabel = {
  label: "Real timing" | "Velocity-derived" | "Heuristic" | "Demo" | "Unavailable";
  tone: "success" | "info" | "warning" | "demo" | "default";
};

function getJustLiftSourceLabel(source: string): JustLiftSourceLabel {
  if (source === "pose") {
    return { label: "Real timing", tone: "success" };
  }
  if (source === "velocity") {
    return { label: "Velocity-derived", tone: "info" };
  }
  if (source === "heuristic") {
    return { label: "Heuristic", tone: "warning" };
  }
  if (source === "demo") {
    return { label: "Demo", tone: "demo" };
  }
  return { label: "Unavailable", tone: "default" };
}

function useAthleteHistory(enabled: boolean, refreshKey: number) {
  const [items, setItems] = useState<AthleteHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setItems([]);
      return;
    }

    let cancelled = false;
    setLoading(true);
    listAthleteHistoryAction(180)
      .then((rows) => {
        if (!cancelled) {
          setItems(rows);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setItems([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, refreshKey]);

  return { items, loading };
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
    } catch (error) {
      console.error("[AthleteCaptureScreen] startSessionAction failed", {
        movementId,
        error,
      });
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
    retryOfRepId?: string | null,
    exerciseType?: ExerciseTypeId,
    loadInput?: LoadInput
  ): Promise<{ repCaptureId: string; totalScore: number; confidenceLevel: "high" | "medium" | "low"; requiresReview: boolean } | null> => {
    if (FLAGS.demoMode) return null;
    try {
      const result = await submitRepAction({
        sessionId,
        movementId,
        source,
        cameraAngle,
        retryOfRepId,
        exerciseType,
        loadInput,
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
  const history = useAthleteHistory(!FLAGS.demoMode, state?.reps.length ?? 0);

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
  const latestAnalysis = history.items[0] ?? null;
  const weekWindowMs = 7 * 24 * 60 * 60 * 1000;
  const nowMs = Date.now();
  const weekAnalyses = history.items.filter(
    (item) => nowMs - new Date(item.capturedAt).getTime() <= weekWindowMs
  );
  const weekTrendDelta =
    weekAnalyses.length >= 2
      ? weekAnalyses[0].movementScore - weekAnalyses[weekAnalyses.length - 1].movementScore
      : null;
  const recentUploads = history.items.slice(0, 4);

  return (
    <>
      <AthleteHeader />
      <main className="flex-1 px-4 py-5 flex flex-col gap-5">
        <Card accent="red" flush>
          <div className="p-4 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <Badge variant="demo" className="mb-2">
                  {FLAGS.gameMode ? "Just Lift" : "Analyzer focus"}
                </Badge>
                <p className="text-vanta-white text-xl font-semibold">
                  {FLAGS.gameMode
                    ? "Serious progress for phase-1 movement work."
                    : "Build consistent movement quality from each analyzed rep."}
                </p>
                <p className="text-vanta-smoke text-sm mt-1">
                  {FLAGS.gameMode
                    ? "One mission per session. Progress only counts when the correction changes the rep."
                    : "Just Lift is optional. Core upload, scoring, and coach feedback stay unchanged."}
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

            {FLAGS.gameMode && (
              <div className="border border-vanta-steel rounded-sm bg-vanta-obsidian px-4 py-3">
                <p className="label mb-1">Today&apos;s Just Lift focus</p>
                <p className="text-vanta-white text-lg font-semibold">
                  {focusProgress.trial.title}
                </p>
                <p className="text-vanta-smoke text-sm mt-1">{focusProgress.currentMission.title}</p>
                <p className="text-vanta-ash text-xs mt-2">
                  {focusProgress.currentMission.description}
                </p>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <Button
                variant="primary"
                size="lg"
                fullWidth
                onClick={() => router.push(`/app/grade?movement=${focus.movement.id}`)}
              >
                {FLAGS.gameMode
                  ? openSession?.movementId === focus.movement.id
                    ? "Continue live mission"
                    : "Open Just Lift"
                  : "Start capture"}
              </Button>
              {FLAGS.gameMode && (
                <Button variant="ghost" fullWidth onClick={() => router.push("/app/trials")}>
                  Open all four trials
                </Button>
              )}
            </div>
          </div>
        </Card>

        <MetricGrid>
          <MetricCell label="Corrected reps" value={weekCorrected.length} />
          <MetricCell label="Current streak" value={overallStreak.current} />
          <MetricCell label="Best streak" value={overallStreak.best} />
          <MetricCell label="Achievements" value={earnedAchievements.length} />
        </MetricGrid>

        {!FLAGS.demoMode && (
          <Card accent="blue" flush>
            <div className="p-4 flex flex-col gap-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="label mb-1">Performance analyzer snapshot</p>
                  <p className="text-vanta-white text-lg font-semibold">
                    {latestAnalysis
                      ? `${EXERCISE_LABELS[latestAnalysis.exerciseType]} • ${latestAnalysis.movementScore}`
                      : "Upload your first video"}
                  </p>
                  <p className="text-vanta-smoke text-xs mt-1">
                    {latestAnalysis
                      ? `Top issue: ${latestAnalysis.topIssue ?? "No major issue flagged"}`
                      : "Your first analyzed rep will unlock trends and top cues here."}
                  </p>
                </div>
                {latestAnalysis ? (
                  <ScoreChip score={latestAnalysis.movementScore} size="lg" showBand />
                ) : (
                  <Badge variant="pending">No analysis yet</Badge>
                )}
              </div>

              <MetricGrid>
                <MetricCell label="Weekly activity" value={weekAnalyses.length} />
                <MetricCell
                  label="Score trend"
                  value={weekTrendDelta == null ? "—" : `${weekTrendDelta >= 0 ? "+" : ""}${weekTrendDelta}`}
                />
                <MetricCell
                  label="Recent uploads"
                  value={recentUploads.length}
                />
                <MetricCell
                  label="History"
                  value={history.loading ? "Refreshing…" : `${history.items.length} saved`}
                />
              </MetricGrid>

              <div className="flex flex-col gap-2">
                <Button
                  variant="primary"
                  fullWidth
                  onClick={() =>
                    router.push(`/app/grade?movement=${latestAnalysis?.movementId ?? focus.movement.id}`)
                  }
                >
                  Quick upload
                </Button>
                <Button variant="secondary" fullWidth onClick={() => router.push("/app/progress")}>
                  Open progress history
                </Button>
              </div>
            </div>
          </Card>
        )}

        {FLAGS.gameMode && (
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
        )}

        {FLAGS.gameMode && (
          <section>
            <p className="label mb-3">Phase-1 trials</p>
            <div className="flex flex-col gap-2">
              {ACTIVE_MOVEMENTS.map((movement) => {
                const progress = getMovementProgress(state, movement.id);
                return (
                  <Link
                    key={movement.id}
                    href={`/app/grade?movement=${movement.id}`}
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
        )}
      </main>
    </>
  );
}

export function AthleteCaptureScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { state, ready, persist, startRealSession, submitRealRep, refreshFromServer } =
    useDemoAthlete();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const movementParam = searchParams.get("movement");
  const retryOfRepId = searchParams.get("retryOf");
  const [movementId, setMovementId] = useState<MovementId>("first-step-acceleration");
  const [cameraAngle, setCameraAngle] = useState<AnalysisCameraAngle>("side");
  const [exerciseType, setExerciseType] = useState<ExerciseTypeId>("sprint");
  const [loadValue, setLoadValue] = useState("");
  const [loadUnit, setLoadUnit] = useState<LoadUnit>("lb");
  const [isBodyweight, setIsBodyweight] = useState(false);
  const [loadNotes, setLoadNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [isGrading, setIsGrading] = useState(false);
  const [uploadError, setUploadError] = useState<UploadFailureReason | null>(null);

  useEffect(() => {
    if (!state) {
      return;
    }

    const nextMovement = resolveMovementById(movementParam ?? state.lastMovementId);
    setMovementId(nextMovement.id);
    setCameraAngle(CAMERA_OPTIONS[nextMovement.id][0].id);
    setExerciseType(normalizeExerciseType(undefined, nextMovement.id));
  }, [movementParam, state]);

  if (!ready || !state) {
    return <ScreenLoading title="Capture" detail="Loading movement options." />;
  }

  const movement = resolveMovementById(movementId);
  const movementProgress = getMovementProgress(state, movement.id);
  const retryRep = retryOfRepId ? getRepRecord(state, retryOfRepId) : null;
  const selectedAngle = CAMERA_OPTIONS[movement.id].find(
    (option) => option.id === cameraAngle
  );
  const parsedLoadValue = Number.parseFloat(loadValue);
  const hasLoadValueText = loadValue.trim().length > 0;
  const hasValidLoadValue =
    Number.isFinite(parsedLoadValue) && !Number.isNaN(parsedLoadValue) && parsedLoadValue > 0;
  const loadValidationError =
    !isBodyweight && hasLoadValueText && !hasValidLoadValue
      ? "Enter a load above 0, or mark the rep as bodyweight."
      : null;
  const normalizedLoadInput: LoadInput = {
    value:
      isBodyweight || !hasValidLoadValue
        ? null
        : Math.max(0, Number(parsedLoadValue.toFixed(2))),
    unit: isBodyweight ? null : loadUnit,
    isBodyweight,
    notes: loadNotes.trim().length > 0 ? loadNotes.trim() : null,
  };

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
    if (loadValidationError) {
      setUploadError("record_failed");
      return;
    }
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
        retryOfRepId,
        exerciseType,
        normalizedLoadInput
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
    if (loadValidationError) {
      setUploadError("record_failed");
      return;
    }
    // Validate movement selection
    if (!movementId) {
      setUploadError("missing_movement");
      return;
    }

    const validation = validateVideoUploadFile(file);
    if (!validation.ok) {
      setUploadError(
        validation.error === "invalid_type"
          ? "invalid_type"
          : validation.error === "too_large"
            ? "too_large"
            : "upload_failed"
      );
      return;
    }

    const resolvedMime = validation.resolvedMime;
    setUploadError(null);
    setUploadProgress(0);
    setIsGrading(false);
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
        if (!sessionId) throw new Error("Phase 1 failed: startSessionAction");
      }

      // Phase 1 — create rep_captures row with analysis_status = 'queued'
      console.info("[AthleteCaptureScreen] phase 1 calling createRepCaptureAction", {
        sessionId,
        movementId,
        cameraAngle,
        retryOfRepId: retryOfRepId ?? null,
      });
      const { repCaptureId, athleteId } = await createRepCaptureAction({
        sessionId: sessionId!,
        movementId,
        source: "upload",
        cameraAngle,
        retryOfRepId: retryOfRepId ?? null,
        exerciseType,
        loadInput: normalizedLoadInput,
      });
      console.info("[AthleteCaptureScreen] phase 1 created rep capture", {
        repCaptureId,
        athleteId,
        sessionId,
      });

      // Phase 2 — upload file to Storage with real XHR progress
      const { bucket, path } = await uploadRepVideoWithProgress(
        { athleteId, sessionId: sessionId!, repCaptureId, file, resolvedMime },
        (percent) => setUploadProgress(percent)
      );

      // Phase 3 — stamp storage coords onto the row, then run analysis
      setIsGrading(true);
      const result = await analyzeRepAction({
        repCaptureId,
        sessionId: sessionId!,
        movementId,
        source: "upload",
        cameraAngle,
        retryOfRepId: retryOfRepId ?? null,
        videoPath: path,
        storageBucket: bucket,
        exerciseType,
        loadInput: normalizedLoadInput,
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
      setUploadError(classifyUploadFailure(err));
      console.error("[AthleteCaptureScreen] upload flow failed before completion", {
        movementId,
        cameraAngle,
        retryOfRepId: retryOfRepId ?? null,
        error: err,
      });
      setBusy(false);
      setUploadProgress(null);
      setIsGrading(false);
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
                Just Lift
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
            {CAMERA_OPTIONS[movement.id].map((option) => (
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

        <section>
          <p id="capture-exercise-heading" className="label mb-3">
            Exercise type
          </p>
          <div
            className="grid grid-cols-2 gap-2"
            role="group"
            aria-labelledby="capture-exercise-heading"
          >
            {MVP_EXERCISE_OPTIONS.map((option) => (
              <MovementPill
                key={option}
                active={exerciseType === option}
                onClick={() => setExerciseType(option)}
              >
                {EXERCISE_LABELS[option]}
              </MovementPill>
            ))}
          </div>
        </section>

        <section>
          <p id="capture-load-heading" className="label mb-3">
            Load input (optional)
          </p>
          <Card flush>
            <div className="p-4 flex flex-col gap-3" role="group" aria-labelledby="capture-load-heading">
              <label className="flex items-center gap-2 text-vanta-smoke text-sm">
                <input
                  type="checkbox"
                  checked={isBodyweight}
                  onChange={(event) => setIsBodyweight(event.target.checked)}
                />
                Bodyweight movement
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={loadValue}
                  disabled={isBodyweight}
                  onChange={(event) => setLoadValue(event.target.value)}
                  placeholder={isBodyweight ? "No external load" : "Load value"}
                  className="bg-vanta-charcoal border border-vanta-steel rounded-sm px-3 py-2 text-vanta-white text-sm disabled:opacity-60"
                />
                <select
                  value={loadUnit}
                  disabled={isBodyweight}
                  onChange={(event) => setLoadUnit(event.target.value as LoadUnit)}
                  className="bg-vanta-charcoal border border-vanta-steel rounded-sm px-3 py-2 text-vanta-white text-sm disabled:opacity-60"
                >
                  <option value="lb">lb</option>
                  <option value="kg">kg</option>
                </select>
              </div>
              <input
                type="text"
                value={loadNotes}
                onChange={(event) => setLoadNotes(event.target.value)}
                placeholder="Notes (optional)"
                className="bg-vanta-charcoal border border-vanta-steel rounded-sm px-3 py-2 text-vanta-white text-sm"
              />
              <p className="text-vanta-smoke text-xs">
                Velocity is beta-only and may be unavailable on low-confidence reps.
              </p>
              {loadValidationError && (
                <p className="text-signal-amber text-xs" role="alert">
                  {loadValidationError}
                </p>
              )}
            </div>
          </Card>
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
              {uploadError === "too_large"
                ? `File too large. Maximum upload size is ${MAX_VIDEO_SIZE_LABEL}.`
                : getUploadFailureMessage(uploadError)}
            </p>
          </div>
        )}

        {/* ── Upload / grading progress ────────────────────────────────────── */}
        {(uploadProgress !== null || isGrading) && (
          <Card flush>
            <div className="p-4">
              <div className="flex items-center justify-between mb-2">
                <p
                  id="capture-upload-progress-label"
                  className="text-vanta-white text-sm font-medium"
                >
                  {isGrading
                    ? "Grading…"
                    : uploadProgress !== null && uploadProgress < 100
                      ? "Uploading clip…"
                      : "Upload complete"}
                </p>
                {!isGrading && uploadProgress !== null && (
                  <p className="text-vanta-smoke text-xs font-mono">{uploadProgress}%</p>
                )}
              </div>
              <div
                className="h-1.5 bg-vanta-steel rounded-full overflow-hidden"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={isGrading ? 100 : (uploadProgress ?? 0)}
                aria-labelledby="capture-upload-progress-label"
              >
                <div
                  className={`h-full transition-all duration-300 ${isGrading ? "bg-signal-blue animate-pulse" : "bg-signal-red"}`}
                  style={{ width: isGrading ? "100%" : `${uploadProgress ?? 0}%` }}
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
                <p className="label mb-1">Grade a clip</p>
                <p className="text-vanta-smoke text-sm leading-relaxed">
                  Upload a short clip (MP4, MOV, or WebM). Vanta grades form, control, rhythm,
                  and velocity where available.
                </p>
                <p className="text-vanta-smoke text-xs mt-2 italic">
                  Beta score — useful for practice, not final measurement.
                </p>
              </div>
            </Card>
          )}

          {/* Hidden file input — real MIME types listed to guide OS pickers */}
          <input
            ref={fileInputRef}
            type="file"
            aria-label="Choose a video file to upload"
            accept={ACCEPTED_VIDEO_MIME_TYPES.join(",")}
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
        <AthleteHeader title="Processing" back={{ href: "/app/grade" }} />
        <main className="flex-1 px-4 py-8">
          <EmptyState
            title="That rep is gone."
            description="Start another rep from Capture."
            action={{ label: "Back to capture", href: "/app/grade" }}
          />
        </main>
      </>
    );
  }

  return (
    <>
      <AthleteHeader title="Processing" back={{ href: "/app/grade" }} />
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
            action={{ label: "Start another rep", href: "/app/grade" }}
          />
        </main>
      </>
    );
  }

  const comparison = getDemoComparison(state, rep.repId);
  const movement = resolveMovementById(rep.movementId);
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
                router.push(`/app/grade?movement=${rep.movementId}&retryOf=${rep.repId}`)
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
                ? `/app/grade?movement=${rep.movementId}&retryOf=${rep.repId}`
                : "/app/grade") as Route,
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
                `/app/grade?movement=${comparison.after.movementId}&retryOf=${comparison.after.repId}`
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
  const movement = resolveMovementById(session.movementId);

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
            onClick={() => router.push(`/app/grade?movement=${session.movementId}`)}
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
  const history = useAthleteHistory(!FLAGS.demoMode, state?.reps.length ?? 0);
  const [exerciseFilter, setExerciseFilter] = useState<ExerciseTypeId | "all">("all");
  const [dateFilter, setDateFilter] = useState<"7" | "30" | "90" | "all">("30");
  const [minScoreFilter, setMinScoreFilter] = useState("0");
  const [maxScoreFilter, setMaxScoreFilter] = useState("100");

  useEffect(() => {
    if (state) {
      setSelectedMovementId(state.lastMovementId);
    }
  }, [state]);

  if (!ready || !state) {
    return <ScreenLoading title="Progress" detail="Charting session trends." />;
  }

  if (!FLAGS.demoMode) {
    const now = Date.now();
    const minScore = Number(minScoreFilter);
    const maxScore = Number(maxScoreFilter);
    const dateWindowMs =
      dateFilter === "all" ? null : Number(dateFilter) * 24 * 60 * 60 * 1000;
    const filteredHistory = history.items.filter((item) => {
      if (exerciseFilter !== "all" && item.exerciseType !== exerciseFilter) {
        return false;
      }
      if (dateWindowMs != null && now - new Date(item.capturedAt).getTime() > dateWindowMs) {
        return false;
      }
      if (!Number.isNaN(minScore) && item.movementScore < minScore) {
        return false;
      }
      if (!Number.isNaN(maxScore) && item.movementScore > maxScore) {
        return false;
      }
      return true;
    });
    const chartData = [...filteredHistory]
      .sort(
        (a, b) =>
          new Date(a.capturedAt).getTime() - new Date(b.capturedAt).getTime()
      )
      .map((item, index) => ({
        name: `${index + 1}`,
        score: item.movementScore,
        velocity: item.velocityAvgMps,
      }));
    const bestByExercise = Object.values(
      filteredHistory.reduce<Record<string, AthleteHistoryItem>>((acc, item) => {
        const current = acc[item.exerciseType];
        if (!current || item.movementScore > current.movementScore) {
          acc[item.exerciseType] = item;
        }
        return acc;
      }, {})
    ).sort((a, b) => b.movementScore - a.movementScore);

    return (
      <>
        <AthleteHeader title="Progress" />
        <main className="flex-1 px-4 py-5 flex flex-col gap-5">
          <MetricGrid>
            <MetricCell label="Saved analyses" value={history.items.length} />
            <MetricCell label="Filtered results" value={filteredHistory.length} />
            <MetricCell
              label="Best score"
              value={filteredHistory.length > 0 ? Math.max(...filteredHistory.map((item) => item.movementScore)) : "—"}
            />
            <MetricCell
              label="Velocity points"
              value={filteredHistory.filter((item) => item.velocityAvgMps != null).length}
            />
          </MetricGrid>

          <Card flush>
            <div className="p-4 flex flex-col gap-3">
              <p className="label">Filters</p>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={exerciseFilter}
                  onChange={(event) => setExerciseFilter(event.target.value as ExerciseTypeId | "all")}
                  className="bg-vanta-charcoal border border-vanta-steel rounded-sm px-3 py-2 text-vanta-white text-sm"
                >
                  <option value="all">All exercises</option>
                  {MVP_EXERCISE_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {EXERCISE_LABELS[option]}
                    </option>
                  ))}
                </select>
                <select
                  value={dateFilter}
                  onChange={(event) => setDateFilter(event.target.value as "7" | "30" | "90" | "all")}
                  className="bg-vanta-charcoal border border-vanta-steel rounded-sm px-3 py-2 text-vanta-white text-sm"
                >
                  <option value="7">Last 7 days</option>
                  <option value="30">Last 30 days</option>
                  <option value="90">Last 90 days</option>
                  <option value="all">All time</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={minScoreFilter}
                  onChange={(event) => setMinScoreFilter(event.target.value)}
                  placeholder="Min score"
                  className="bg-vanta-charcoal border border-vanta-steel rounded-sm px-3 py-2 text-vanta-white text-sm"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={maxScoreFilter}
                  onChange={(event) => setMaxScoreFilter(event.target.value)}
                  placeholder="Max score"
                  className="bg-vanta-charcoal border border-vanta-steel rounded-sm px-3 py-2 text-vanta-white text-sm"
                />
              </div>
            </div>
          </Card>

          <Card flush>
            <div className="p-4">
              <p className="label mb-3">Movement score trend</p>
              {chartData.length > 0 ? (
                <div className="h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData}>
                      <XAxis dataKey="name" tick={{ fill: "#6B6B6B", fontSize: 12 }} axisLine={false} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fill: "#6B6B6B", fontSize: 12 }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          background: "#111111",
                          border: "1px solid #2A2A2A",
                          color: "#F5F5F5",
                        }}
                      />
                      <Line type="monotone" dataKey="score" stroke="#E63946" strokeWidth={2} dot={{ r: 4, fill: "#E63946" }} />
                      <Line type="monotone" dataKey="velocity" stroke="#4DA3FF" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState title={history.loading ? "Refreshing analyses…" : "No data for selected filters."} compact />
              )}
            </div>
          </Card>

          <Card flush>
            <div className="p-4">
              <p className="label mb-3">Previous best by exercise</p>
              {bestByExercise.length > 0 ? (
                bestByExercise.map((item) => (
                  <MetricRow
                    key={`best-${item.exerciseType}`}
                    label={EXERCISE_LABELS[item.exerciseType]}
                    value={item.movementScore}
                    sublabel={`Top issue: ${item.topIssue ?? "No major issue"} • ${formatShortDate(item.capturedAt)}`}
                  />
                ))
              ) : (
                <EmptyState title="No saved best scores yet." compact />
              )}
            </div>
          </Card>

          <Card flush>
            <div className="p-4">
              <p className="label mb-3">Analysis history</p>
              {filteredHistory.length > 0 ? (
                filteredHistory.map((item) => (
                  <Link
                    key={item.repId}
                    href={`/app/result/${item.repId}`}
                    className="border border-vanta-steel bg-vanta-obsidian rounded-sm px-3 py-3 flex items-center justify-between gap-3 mb-2"
                  >
                    <div>
                      <p className="text-vanta-white text-sm font-medium">
                        {EXERCISE_LABELS[item.exerciseType]}
                      </p>
                      <p className="text-vanta-smoke text-xs">
                        {formatShortDate(item.capturedAt)} • {item.topIssue ?? "No major issue"}
                        {item.loadLabel ? ` • Load ${item.loadLabel}` : ""}
                      </p>
                      {item.coachingTopPriority && (
                        <p className="text-vanta-ash text-xs mt-1">
                          {item.coachingTopPriority}
                        </p>
                      )}
                    </div>
                    <div className="text-right">
                      <p className="text-vanta-white font-mono text-lg font-bold">{item.movementScore}</p>
                      <p className="text-vanta-smoke text-[10px] uppercase tracking-widest font-mono">
                        {item.analysisSource}
                      </p>
                    </div>
                  </Link>
                ))
              ) : (
                <EmptyState title="No analyses match these filters." compact />
              )}
            </div>
          </Card>
        </main>
      </>
    );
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
                  href={`/app/grade?movement=${movement.id}`}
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
  type JustLiftCandidate = {
    id: string;
    capturedAt: string;
    exerciseType: string;
    movementScore: number | null;
    analysisSource: string;
    velocityAvgMps: number | null;
    coachingTopPriority: string | null;
  };

  const { state, ready } = useDemoAthlete();
  const history = useAthleteHistory(!FLAGS.demoMode, state?.reps.length ?? 0);
  const challengeTemplates = listChallengeTemplates();
  const [challengeAttempts, setChallengeAttempts] = useState<ChallengeAttemptDto[]>([]);
  const [personalLeaderboard, setPersonalLeaderboard] = useState<PersonalLeaderboardEntryDto[]>([]);
  const [selectedChallengeSlug, setSelectedChallengeSlug] = useState(
    challengeTemplates[0]?.slug ?? ""
  );
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<"latest" | string>("latest");
  const [scoredResult, setScoredResult] = useState<ReturnType<typeof computeRhythmScore> | null>(null);
  const [scoreWindowRepIds, setScoreWindowRepIds] = useState<string[]>([]);
  const [scorePending, setScorePending] = useState(false);
  const [savePending, setSavePending] = useState(false);
  const [challengeError, setChallengeError] = useState<string | null>(null);
  const [lastSaveNote, setLastSaveNote] = useState<string | null>(null);
  const [challengeBpmOverride, setChallengeBpmOverride] = useState<number | null>(null);
  const [challengeMusicTrack, setChallengeMusicTrack] = useState<MusicTrackDto | null>(
    null
  );

  useEffect(() => {
    setChallengeBpmOverride(null);
    setChallengeMusicTrack(null);
  }, [selectedChallengeSlug]);

  useEffect(() => {
    if (!ready || !state || FLAGS.demoMode || !FLAGS.gameMode) {
      return;
    }

    let cancelled = false;
    Promise.all([
      listPersonalChallengeAttemptsAction(120),
      listPersonalChallengeLeaderboardAction(),
    ])
      .then(([attemptRows, leaderboardRows]) => {
        if (!cancelled) {
          setChallengeAttempts(attemptRows);
          setPersonalLeaderboard(leaderboardRows);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setChallengeAttempts([]);
          setPersonalLeaderboard([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [ready, state]);

  const selectedChallenge =
    challengeTemplates.find((template) => template.slug === selectedChallengeSlug) ??
    challengeTemplates[0] ??
    null;

  const effectiveTargetBpm = sanitizeMetronomeBpm(
    challengeBpmOverride ?? selectedChallenge?.targetBpm ?? 60
  );

  useEffect(() => {
    if (!selectedChallenge && challengeTemplates[0]) {
      setSelectedChallengeSlug(challengeTemplates[0].slug);
    }
  }, [challengeTemplates, selectedChallenge]);

  const allJustLiftCandidates: JustLiftCandidate[] = FLAGS.demoMode
    ? [...(state?.reps ?? [])]
        .map((rep) => ({
          id: rep.repId,
          capturedAt: rep.createdAt,
          exerciseType: normalizeExerciseType(undefined, rep.movementId),
          movementScore: rep.result.totalScore ?? null,
          analysisSource: rep.analysisMode === "seeded" ? "demo" : "heuristic",
          velocityAvgMps: null,
          coachingTopPriority: rep.result.primaryCue?.coachNote ?? null,
        }))
        .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))
    : [...history.items]
        .map((item) => ({
          id: item.repId,
          capturedAt: item.capturedAt,
          exerciseType: item.exerciseType,
          movementScore: item.movementScore,
          analysisSource: item.analysisSource,
          velocityAvgMps: item.velocityAvgMps,
          coachingTopPriority: item.coachingTopPriority,
        }))
        .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));

  const challengeCandidates: JustLiftCandidate[] = selectedChallenge
    ? allJustLiftCandidates.filter(
        (item) => item.exerciseType === selectedChallenge.exerciseType
      )
    : [];

  const selectedCandidate =
    selectedAnalysisId === "latest"
      ? challengeCandidates[0] ?? null
      : challengeCandidates.find((item) => item.id === selectedAnalysisId) ?? null;
  const expectedSource = selectedCandidate
    ? selectedCandidate.velocityAvgMps != null
      ? "velocity"
      : selectedCandidate.analysisSource === "demo"
        ? "demo"
        : "heuristic"
    : "unavailable";

  const attemptsForSelectedChallenge = selectedChallenge
    ? challengeAttempts
        .filter((attempt) => attempt.challengeSlug === selectedChallenge.slug)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    : [];
  const latestAttempt = attemptsForSelectedChallenge.at(-1) ?? null;
  const previousAttempt =
    attemptsForSelectedChallenge.length > 1
      ? attemptsForSelectedChallenge.at(-2) ?? null
      : null;

  const replayBreakdown = selectedChallenge
    ? buildReplayBreakdown({
        latest: latestAttempt
          ? {
              challengeSlug: latestAttempt.challengeSlug,
              challengeName: latestAttempt.challengeName,
              targetBpm: latestAttempt.targetBpm,
              rhythmScore: latestAttempt.rhythmScore,
              tempoAccuracy: latestAttempt.tempoAccuracy,
              movementScore: latestAttempt.movementScore,
              fatigueDropPercent: latestAttempt.fatigueDropPercent,
              source: latestAttempt.source,
              confidence: latestAttempt.confidence,
              createdAt: latestAttempt.createdAt,
              rawOutput: latestAttempt.rawOutput,
            }
          : null,
        previous: previousAttempt
          ? {
              challengeSlug: previousAttempt.challengeSlug,
              challengeName: previousAttempt.challengeName,
              targetBpm: previousAttempt.targetBpm,
              rhythmScore: previousAttempt.rhythmScore,
              tempoAccuracy: previousAttempt.tempoAccuracy,
              movementScore: previousAttempt.movementScore,
              fatigueDropPercent: previousAttempt.fatigueDropPercent,
              source: previousAttempt.source,
              confidence: previousAttempt.confidence,
              createdAt: previousAttempt.createdAt,
              rawOutput: previousAttempt.rawOutput,
            }
          : null,
        topCue: selectedCandidate?.coachingTopPriority ?? selectedChallenge?.primaryCue ?? null,
      })
    : null;

  const leaderboardEntry = selectedChallenge
    ? personalLeaderboard.find((entry) => entry.challengeSlug === selectedChallenge.slug) ?? null
    : null;

  const sourceBadge = getJustLiftSourceLabel(
    scoredResult?.source ?? replayBreakdown?.source ?? expectedSource
  );
  const activeScore = scoredResult?.justLiftScore ?? replayBreakdown?.rhythmScore ?? null;
  const previousBest = leaderboardEntry?.bestRhythmScore ?? null;
  const deltaToBest =
    activeScore != null && previousBest != null ? Number((activeScore - previousBest).toFixed(1)) : null;
  async function handleScoreAttempt() {
    if (!selectedChallenge) {
      setChallengeError("Choose a challenge first.");
      return;
    }
    if (challengeCandidates.length === 0 || !selectedCandidate) {
      setChallengeError(
        "No timing data yet. Upload or complete an analyzed set first."
      );
      setScoredResult(null);
      return;
    }

    setChallengeError(null);
    setLastSaveNote(null);
    setScorePending(true);

    try {
      const ordered = [...challengeCandidates].sort((a, b) =>
        a.capturedAt.localeCompare(b.capturedAt)
      );
      const selectedIndex = ordered.findIndex((item) => item.id === selectedCandidate.id);
      const cappedIndex = selectedIndex < 0 ? ordered.length - 1 : selectedIndex;
      const scoringWindow = ordered.slice(Math.max(0, cappedIndex - 5), cappedIndex + 1);
      const timestamps = scoringWindow.map((item) => new Date(item.capturedAt).getTime());
      const inferredSource =
        selectedCandidate.velocityAvgMps != null
          ? "velocity"
          : selectedCandidate.analysisSource === "demo"
            ? "demo"
            : "heuristic";
      const confidence =
        inferredSource === "velocity" ? 0.78 : inferredSource === "demo" ? 0.45 : 0.6;
      const result = computeRhythmScore({
        targetBpm: effectiveTargetBpm,
        repTimestampsMs: timestamps,
        movementScore: selectedCandidate.movementScore ?? null,
        source: inferredSource,
        confidence,
      });

      setScoredResult(result);
      setScoreWindowRepIds(scoringWindow.map((item) => item.id));
    } catch {
      setChallengeError("Could not score this attempt right now.");
      setScoredResult(null);
    } finally {
      setScorePending(false);
    }
  }

  async function handleSaveAttempt() {
    if (!selectedChallenge || !scoredResult) {
      return;
    }
    if (FLAGS.demoMode) {
      setChallengeError("Demo mode can score Just Lift attempts, but does not persist them.");
      return;
    }
    if (scoredResult.justLiftScore == null) {
      setChallengeError(
        "Save unavailable: timing data is unavailable, so Just Lift score is intentionally hidden."
      );
      return;
    }

    setSavePending(true);
    setChallengeError(null);
    setLastSaveNote(null);

    try {
      const saved = await submitChallengeAttemptAction({
        repAnalysisId: null,
        challengeSlug: selectedChallenge.slug,
        challengeName: selectedChallenge.name,
        exerciseType: selectedChallenge.exerciseType,
        targetBpm: effectiveTargetBpm,
        rhythmScore: scoredResult.justLiftScore,
        tempoAccuracy: scoredResult.tempoAccuracy,
        movementScore: selectedCandidate?.movementScore ?? null,
        velocityAvgMps: selectedCandidate?.velocityAvgMps ?? null,
        fatigueDropPercent: null,
        source: scoredResult.source,
        confidence: scoredResult.confidence,
        rawOutput: {
          rhythm: scoredResult,
          historyRepIds: scoreWindowRepIds,
          selectedRepId: selectedCandidate?.id ?? null,
          scoreModel:
            "Just Lift Score blends rhythm/control with movement score when available.",
          targetBpmEffective: effectiveTargetBpm,
          ...(challengeMusicTrack
            ? {
                musicTrack: {
                  id: challengeMusicTrack.id,
                  title: challengeMusicTrack.title,
                  provider: challengeMusicTrack.provider,
                },
              }
            : {}),
        },
      });

      if (!saved.ok) {
        setChallengeError(saved.error);
        return;
      }

      const [attemptRows, leaderboardRows] = await Promise.all([
        listPersonalChallengeAttemptsAction(120),
        listPersonalChallengeLeaderboardAction(),
      ]);
      setChallengeAttempts(attemptRows);
      setPersonalLeaderboard(leaderboardRows);
      setLastSaveNote("Attempt saved. Replay what happened. Fix one thing. Run it back.");
    } catch {
      setChallengeError("Save failed. Keep this score on screen and try again.");
    } finally {
      setSavePending(false);
    }
  }

  const [showScoringInfo, setShowScoringInfo] = useState(false);

  if (!ready || !state) {
    return <ScreenLoading title="Just Lift" detail="Loading challenge workspace." />;
  }

  if (!FLAGS.gameMode) {
    return (
      <>
        <AthleteHeader title="Just Lift" />
        <main className="flex-1 px-4 py-8">
          <EmptyState
            title="Just Lift is off."
            description="This mode is optional in closed beta. Core analyzer flows remain active."
            action={{ label: "Back to home", href: "/app" }}
          />
        </main>
      </>
    );
  }

  const hasResults = allJustLiftCandidates.length > 0;

  return (
    <>
      <AthleteHeader title="Just Lift" />
      <main className="flex-1 px-4 py-5 flex flex-col gap-5">

        {/* ── Header ─────────────────────────────────────────────────────────── */}
        <Card accent="blue" flush>
          <div className="p-4">
            <p className="text-vanta-white text-xl font-semibold">Just Lift</p>
            <p className="text-vanta-smoke text-sm mt-1">
              Pick a beat. Move clean. Beat your last attempt.
            </p>
          </div>
        </Card>

        {/* ── Quick actions ───────────────────────────────────────────────────── */}
        <div className="grid grid-cols-2 gap-2">
          <Link href={"/app/grade" as Route}>
            <Button variant="primary" size="sm" fullWidth>
              Grade a Clip
            </Button>
          </Link>
          <Link href={"/app/metronome" as Route}>
            <Button variant="secondary" size="sm" fullWidth>
              Metronome
            </Button>
          </Link>
          {!FLAGS.demoMode && (
            <button
              type="button"
              className="col-span-2 border border-vanta-steel rounded-sm bg-vanta-obsidian text-vanta-smoke text-xs font-mono uppercase tracking-widest px-4 py-2 text-center"
              onClick={() => {
                const el = document.getElementById("just-lift-results");
                el?.scrollIntoView({ behavior: "smooth" });
              }}
            >
              View Results
            </button>
          )}
        </div>

        {/* ── Grade Clip bridge (no results) ──────────────────────────────────── */}
        {!hasResults && (
          <Card flush>
            <div className="p-4 flex flex-col gap-3">
              <p className="text-vanta-white text-sm font-semibold">
                Need a result first?
              </p>
              <p className="text-vanta-smoke text-sm">
                Grade a clip to get your movement score, then use it here.
              </p>
              <Link href={"/app/grade" as Route}>
                <Button variant="primary" fullWidth>
                  Grade a Clip
                </Button>
              </Link>
            </div>
          </Card>
        )}

        {/* ── Mode cards ──────────────────────────────────────────────────────── */}
        <section>
          <p className="label mb-3">Modes</p>
          <div className="flex flex-col gap-3">

            {/* Metronome */}
            <Card flush>
              <div className="p-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-vanta-white text-sm font-semibold">Metronome</p>
                  <p className="text-vanta-smoke text-xs mt-0.5">Train to a custom BPM.</p>
                </div>
                <Link href={"/app/metronome" as Route}>
                  <Button variant="secondary" size="sm">Open</Button>
                </Link>
              </div>
            </Card>

            {/* Music Bank */}
            {!FLAGS.demoMode && (
              <Card flush>
                <div className="p-4">
                  <div className="flex items-center justify-between gap-4 mb-3">
                    <div>
                      <p className="text-vanta-white text-sm font-semibold">Music Bank</p>
                      <p className="text-vanta-smoke text-xs mt-0.5">Use a saved track&apos;s BPM.</p>
                    </div>
                  </div>
                  <MusicBankPanel
                    mode="just-lift"
                    onUseBpmChallenge={(bpm, track) => {
                      setChallengeBpmOverride(bpm);
                      setChallengeMusicTrack(track);
                    }}
                  />
                </div>
              </Card>
            )}

            {/* Challenges */}
            <Card flush>
              <div className="p-4 flex flex-col gap-3">
                <div>
                  <p className="text-vanta-white text-sm font-semibold">Challenges</p>
                  <p className="text-vanta-smoke text-xs mt-0.5">Try a preset movement challenge.</p>
                </div>
                <div className="flex flex-col gap-2">
                  {challengeTemplates.map((template) => {
                    const selected = selectedChallenge?.slug === template.slug;
                    return (
                      <button
                        key={template.slug}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setSelectedChallengeSlug(template.slug);
                          setSelectedAnalysisId("latest");
                          setScoredResult(null);
                          setScoreWindowRepIds([]);
                          setChallengeError(null);
                          setLastSaveNote(null);
                        }}
                        className={cn(
                          "w-full text-left px-3 py-2 rounded-sm border text-sm transition-colors",
                          selected
                            ? "border-signal-red bg-signal-red/10 text-vanta-white"
                            : "border-vanta-steel bg-vanta-obsidian text-vanta-smoke hover:text-vanta-ash"
                        )}
                      >
                        <span className="font-medium">{template.name}</span>
                        <span className="text-xs ml-2 opacity-70">
                          {template.targetBpm} BPM · {template.difficulty}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </Card>

          </div>
        </section>

        {/* ── Score Attempt ───────────────────────────────────────────────────── */}
        <section>
          <p className="label mb-3">Score Attempt</p>
          <Card flush>
            <div className="p-4 flex flex-col gap-3">
              {selectedChallenge ? (
                <>
                  <MetricRow label="Challenge" value={selectedChallenge.name} />
                  {selectedCandidate ? (
                    <MetricRow
                      label="Clip"
                      value={`${formatShortDate(selectedCandidate.capturedAt)} · score ${selectedCandidate.movementScore ?? "—"}`}
                      sublabel={getJustLiftSourceLabel(expectedSource).label}
                    />
                  ) : (
                    <div className="border border-vanta-steel/40 rounded-sm px-3 py-2">
                      <p className="text-vanta-smoke text-sm">No compatible clip found.</p>
                      <Link
                        href={"/app/grade" as Route}
                        className="text-signal-blue text-xs underline mt-1 inline-block"
                      >
                        Grade a Clip first →
                      </Link>
                    </div>
                  )}
                  {challengeCandidates.length > 1 && (
                    <select
                      id="just-lift-analysis-select"
                      value={selectedAnalysisId}
                      onChange={(event) => setSelectedAnalysisId(event.target.value)}
                      className="w-full px-3 py-2 bg-vanta-charcoal border border-vanta-steel rounded-sm text-vanta-white text-sm"
                    >
                      <option value="latest">Latest result</option>
                      {challengeCandidates.map((item) => (
                        <option key={item.id} value={item.id}>
                          {formatShortDate(item.capturedAt)} · score {item.movementScore ?? "—"}
                        </option>
                      ))}
                    </select>
                  )}
                  <div className="flex gap-2">
                    <Button
                      variant="primary"
                      fullWidth
                      onClick={() => void handleScoreAttempt()}
                      disabled={!selectedChallenge || scorePending}
                    >
                      {scorePending ? "Scoring…" : "Score Attempt"}
                    </Button>
                    {scoredResult && !FLAGS.demoMode && scoredResult.justLiftScore != null && (
                      <Button
                        variant="ghost"
                        onClick={() => void handleSaveAttempt()}
                        disabled={savePending}
                      >
                        {savePending ? "Saving…" : "Save"}
                      </Button>
                    )}
                  </div>
                  {challengeError && (
                    <p className="text-signal-amber text-xs" role="alert">{challengeError}</p>
                  )}
                  {lastSaveNote && <p className="text-signal-green text-xs">{lastSaveNote}</p>}
                </>
              ) : (
                <EmptyState
                  title="No challenge selected."
                  description="Pick a challenge above to score an attempt."
                  compact
                />
              )}
            </div>
          </Card>
        </section>

        {/* ── Results ────────────────────────────────────────────────────────── */}
        <section id="just-lift-results">
          <p className="label mb-3">Results</p>
          <Card flush>
            <div className="p-4">
              {!scoredResult && !replayBreakdown ? (
                <EmptyState
                  title="No result yet."
                  description="Score an attempt to see your Just Lift score here."
                  compact
                />
              ) : (
                <>
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-vanta-white text-2xl font-mono font-bold">
                      {scoredResult?.justLiftScore ?? replayBreakdown?.rhythmScore ?? "—"}
                    </p>
                    <Badge variant={sourceBadge.tone}>{sourceBadge.label}</Badge>
                  </div>
                  <MetricRow label="Rhythm" value={scoredResult?.rhythmScore ?? replayBreakdown?.rhythmScore ?? "—"} />
                  <MetricRow label="Tempo accuracy" value={scoredResult?.tempoAccuracy ?? replayBreakdown?.tempoAccuracy ?? "—"} />
                  <MetricRow label="Movement score" value={selectedCandidate?.movementScore ?? replayBreakdown?.movementScore ?? "—"} />
                  <MetricRow label="Reps detected" value={scoredResult?.detectedRepCount ?? replayBreakdown?.detectedRepCount ?? "—"} />
                  {previousBest != null && (
                    <MetricRow
                      label="vs. best"
                      value={deltaToBest == null ? "—" : `${deltaToBest >= 0 ? "+" : ""}${deltaToBest}`}
                    />
                  )}
                  {(scoredResult?.source === "heuristic" || scoredResult?.source === "demo") && (
                    <p className="text-vanta-ash text-xs mt-2 italic">
                      Beta score — useful for practice, not final measurement.
                    </p>
                  )}
                </>
              )}
            </div>
          </Card>
          {!FLAGS.demoMode && <AthleteReplayBreakdown breakdown={replayBreakdown} />}
        </section>

        {/* ── Personal leaderboard ────────────────────────────────────────────── */}
        {!FLAGS.demoMode && personalLeaderboard.length > 0 && (
          <section>
            <p className="label mb-3">Personal bests</p>
            <Card flush>
              <div className="p-4">
                {personalLeaderboard.map((entry) => (
                  <MetricRow
                    key={entry.challengeSlug}
                    label={entry.challengeName}
                    value={entry.bestRhythmScore ?? "—"}
                    sublabel={`${entry.attemptCount} attempt${entry.attemptCount === 1 ? "" : "s"} · ${entry.bestSource}`}
                  />
                ))}
              </div>
            </Card>
          </section>
        )}

        {/* ── How scoring works (accordion) ───────────────────────────────────── */}
        <Card flush>
          <button
            type="button"
            className="w-full p-4 flex items-center justify-between text-left"
            onClick={() => setShowScoringInfo((v) => !v)}
            aria-expanded={showScoringInfo}
          >
            <p className="text-vanta-smoke text-sm font-medium">How scoring works</p>
            <span className="text-vanta-smoke text-xs font-mono">{showScoringInfo ? "▲" : "▼"}</span>
          </button>
          {showScoringInfo && (
            <div className="px-4 pb-4 flex flex-col gap-2">
              <p className="text-vanta-smoke text-sm">
                Just Lift blends rhythm accuracy with your movement score from a graded clip.
                The score reflects timing consistency and form quality — not max effort.
              </p>
              <p className="text-vanta-smoke text-sm">
                <strong className="text-vanta-ash">Beta note:</strong> Scores are practice feedback,
                not medical or professional judgment. Heuristic scores are labeled and less precise
                than pose-extracted scores.
              </p>
              <p className="text-vanta-smoke text-sm">
                What Vanta grades: Form · Control · Rhythm · Velocity · Consistency.
              </p>
            </div>
          )}
        </Card>

      </main>
    </>
  );
}
