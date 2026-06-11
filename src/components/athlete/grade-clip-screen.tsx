"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { GradeUploadTimeline, type GradeUploadPhaseUi } from "@/components/athlete/rep-pipeline-timeline";
import { saveInflightRep, clearInflightRep, readInflightRep } from "@/lib/athlete/inflight-rep";
import type { Route } from "next";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { AnalysisCameraAngle } from "@/types/analysis";
import type { MovementId } from "@/types/movements";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Button, focusRingClass, linkButtonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FeedbackBanner } from "@/components/ui/feedback-banner";
import { Skeleton } from "@/components/ui/skeleton";
import { ScoreChip } from "@/components/ui/score-chip";
import { CaptureRhythmPanel } from "@/components/athlete/capture-rhythm-panel";
import {
  CaptureReadinessConfirm,
  CaptureReadinessOverlay,
} from "@/components/athlete/capture-readiness-overlay";
import type { CaptureReadinessSnapshot } from "@/lib/capture/capture-readiness";
import {
  GRADE_CAMERA_OPTIONS,
  GRADE_METRICS,
  PENDING_GAME_ATTEMPT_STORAGE_KEY,
} from "@/lib/capture/grade-clip-config";
import { sanitizeMetronomeBpm } from "@/lib/game/metronome";
import {
  getTrainingGameChallenge,
  getTrainingGameMode,
} from "@/lib/game/training-game-config";
import { ACTIVE_MOVEMENTS } from "@/modules/movements";
import { FLAGS } from "@/config/feature-flags";
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import { BRAND } from "@/config/brand";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import {
  MAX_VIDEO_SIZE_LABEL,
  validateVideoUploadFile,
  resolveVideoMimeType,
  VIDEO_FILE_INPUT_ACCEPT,
} from "@/lib/uploads/upload-validation";
import {
  classifyUploadFailure,
  getUploadFailureMessage,
  uploadFailureReasonFromApiCode,
  type UploadFailureReason,
} from "@/lib/uploads/upload-errors";
import { normalizeExerciseType, type ExerciseTypeId } from "@/lib/analysis/exercises";
import {
  requestLiveCaptureSession,
  getLiveCaptureErrorMessage,
  type LiveCaptureSession,
  type LiveCaptureErrorCode,
} from "@/lib/capture/media-recorder";
import {
  initialCaptureSessionState,
  reduceCaptureSessionState,
} from "@/lib/capture/capture-session-machine";
import {
  createRepCaptureAction,
  getRepCaptureForAthleteAction,
  stampRepVideoUploadAction,
  startSessionAction,
  loadAthleteStateAction,
  listAthleteHistoryAction,
  triggerRepAnalysisFromCaptureAction,
  type AthleteHistoryItem,
} from "@/app/app/actions";
import { attachTrainingGameAttemptToRepAction } from "@/app/app/game-mode-actions";
import { extractClientPoseFramesFromVideoFile } from "@/lib/capture/extract-client-pose-frames";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import {
  deleteRepVideoFromBrowser,
  uploadRepVideoWithProgress,
  uploadRepPoseSidecarFromClient,
} from "@/lib/supabase/upload-client";
import {
  loadDemoAthleteState,
  saveDemoAthleteState,
  submitDemoRep,
} from "@/lib/demo-athlete-session";


type UploadPhase =
  | { phase: "idle" }
  | { phase: "validating" }
  | { phase: "uploading"; percent: number }
  | { phase: "uploaded" }
  | { phase: "processing" }
  | { phase: "grading" }
  | { phase: "graded" }
  | { phase: "error"; reason: UploadFailureReason }
  | { phase: "capture_error"; code: LiveCaptureErrorCode };

type UploadSource = "record" | "upload";

type CaptureRhythmMeta = {
  targetBpm: number;
  metronomeStartTimestampMs: number | null;
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function recentRowClasses() {
  return cn(
    focusRingClass,
    "flex items-center justify-between gap-3 rounded-sm border border-edge/70 bg-depth/40 px-4 py-3",
    "transition-[border-color,background-color,box-shadow] duration-vanta ease-vanta",
    "hover:border-edge-strong hover:bg-depth/65 hover:shadow-vanta-sm"
  );
}

function pillClasses(active: boolean) {
  return cn(
    focusRingClass,
    "min-h-[2.5rem] rounded-sm border px-3 py-2 text-xs font-mono uppercase tracking-[0.12em] transition-colors",
    active
      ? "border-signal-red bg-signal-red/10 text-fg"
      : "border-edge bg-depth text-fg-subtle hover:border-edge-strong hover:text-fg-muted"
  );
}

function resolveMovement(id: string | null | undefined): (typeof ACTIVE_MOVEMENTS)[0] {
  return ACTIVE_MOVEMENTS.find((m) => m.id === id) ?? ACTIVE_MOVEMENTS[0]!;
}

function timelinePhaseFromUpload(uploadPhase: UploadPhase): GradeUploadPhaseUi {
  if (uploadPhase.phase === "error") return "failed";
  if (uploadPhase.phase === "capture_error") return "idle";
  return uploadPhase.phase;
}

function uploadStatusAnnounced(uploadPhase: UploadPhase): string {
  switch (uploadPhase.phase) {
    case "idle":
      return "";
    case "validating":
      return "Validating your clip.";
    case "uploading":
      return `Uploading video, ${uploadPhase.percent} percent.`;
    case "uploaded":
      return "Upload complete. Saving to your account.";
    case "processing":
      return "Preparing analysis.";
    case "grading":
      return "Starting scoring on the server.";
    case "graded":
      return "Opening the analysis screen.";
    case "error":
      return "Upload or processing failed.";
    case "capture_error":
      return "";
  }
}

// ─── Recent results list ──────────────────────────────────────────────────────

function RecentResults({ refreshKey }: { refreshKey: number }) {
  const [items, setItems] = useState<AthleteHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (FLAGS.demoMode) return;
    let cancelled = false;
    setLoading(true);
    listAthleteHistoryAction(6)
      .then((rows) => { if (!cancelled) setItems(rows); })
      .catch(() => { if (!cancelled) setItems([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [refreshKey]);

  if (FLAGS.demoMode) {
    const state = loadDemoAthleteState();
    const reps = [...(state?.reps ?? [])].reverse().slice(0, 6);
    if (reps.length === 0) {
      return (
        <EmptyState
          title="No graded clips yet."
          description="Upload or record a clip to see your results here."
          compact
        />
      );
    }
    return (
      <div className="flex flex-col gap-2">
        {reps.map((rep) => (
          <Link
            key={rep.repId}
            href={`/app/result/${rep.repId}` as Route}
            className={recentRowClasses()}
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-fg">
                {ACTIVE_MOVEMENTS.find((m) => m.id === rep.movementId)?.name ?? rep.movementId}
              </p>
              <p className="truncate text-xs text-fg-subtle">
                {new Date(rep.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <ScoreChip score={rep.result.totalScore} size="sm" />
            </div>
          </Link>
        ))}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading recent results">
        <Skeleton className="h-[4.25rem] w-full rounded-sm" />
        <Skeleton className="h-[4.25rem] w-full rounded-sm" />
        <Skeleton className="h-[4.25rem] w-full rounded-sm" />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <EmptyState
        title="No graded clips yet."
        description="Upload or record a clip to see your results here."
        compact
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {items.slice(0, 6).map((item) => (
        <Link
          key={item.repId}
          href={`/app/result/${item.repId}` as Route}
          className={recentRowClasses()}
        >
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-fg">
              {ACTIVE_MOVEMENTS.find((m) => m.id === item.movementId)?.name ?? item.movementId}
            </p>
            <p className="truncate text-xs text-fg-subtle">
              {new Date(item.capturedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <ScoreChip score={item.movementScore} size="sm" />
          </div>
        </Link>
      ))}
    </div>
  );
}

// ─── Live Capture panel ───────────────────────────────────────────────────────

function LiveCapturePanel({
  onFile,
  busy,
  targetBpm,
  cameraAngle,
  onUploadInstead,
}: {
  onFile: (
    file: File,
    meta: { source: UploadSource; durationMs?: number; rhythm?: CaptureRhythmMeta }
  ) => void;
  busy: boolean;
  targetBpm?: number | null;
  cameraAngle: AnalysisCameraAngle;
  onUploadInstead: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const activeSessionRef = useRef<LiveCaptureSession | null>(null);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const metronomeStartWallMsRef = useRef<number | null>(null);
  const captureBpmRef = useRef<number>(sanitizeMetronomeBpm(targetBpm ?? 60));
  const [capture, dispatchCapture] = useReducer(
    reduceCaptureSessionState,
    initialCaptureSessionState
  );
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [readinessSnapshot, setReadinessSnapshot] = useState<CaptureReadinessSnapshot | null>(
    null
  );
  const [pendingSubmit, setPendingSubmit] = useState<{
    file: File;
    durationMs: number;
  } | null>(null);
  const [rhythmActive, setRhythmActive] = useState(false);
  const isRecording = capture.phase === "recording";
  const previewActive = capture.phase === "ready" || capture.phase === "recording";

  useEffect(() => {
    captureBpmRef.current = sanitizeMetronomeBpm(targetBpm ?? captureBpmRef.current);
  }, [targetBpm]);

  // Attach stream to video element for preview
  useEffect(() => {
    if (
      (capture.phase === "ready" || capture.phase === "recording") &&
      videoRef.current
    ) {
      videoRef.current.srcObject = capture.session.stream;
      activeSessionRef.current = capture.session;
      return;
    }
    activeSessionRef.current = null;
  }, [capture]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (countdownTimerRef.current) {
        clearInterval(countdownTimerRef.current);
      }
      if (activeSessionRef.current) {
        activeSessionRef.current.release();
      }
    };
  }, []);

  async function handleStart() {
    setCaptureError(null);
    dispatchCapture({ type: "request" });
    try {
      const session = await requestLiveCaptureSession();
      dispatchCapture({ type: "ready", session });
    } catch (err) {
      const code = (err as { code?: LiveCaptureErrorCode }).code ?? "camera_unavailable";
      setCaptureError(getLiveCaptureErrorMessage(code as LiveCaptureErrorCode));
      dispatchCapture({ type: "reset" });
    }
  }

  function handleRecord() {
    if (capture.phase !== "ready") return;
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
    }

    let remaining = 3;
    setCountdown(remaining);
    countdownTimerRef.current = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (countdownTimerRef.current) {
          clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setCountdown(null);
        capture.session.start();
        dispatchCapture({ type: "start_recording", atMs: Date.now() });
        return;
      }
      setCountdown(remaining);
    }, 750);
  }

  function submitRecordedFile(file: File, durationMs: number) {
    onFile(file, {
      source: "record",
      durationMs,
      rhythm: {
        targetBpm: captureBpmRef.current,
        metronomeStartTimestampMs: metronomeStartWallMsRef.current,
      },
    });
  }

  async function handleStop() {
    if (capture.phase !== "recording") return;
    const session = capture.session;
    const startedAtMs = capture.startedAtMs;
    dispatchCapture({ type: "stop" });
    try {
      const file = await session.stop();
      const durationMs = Math.max(Date.now() - startedAtMs, 0);
      const shouldConfirm =
        readinessSnapshot != null &&
        (readinessSnapshot.overall === "bad" ||
          (readinessSnapshot.overall === "warning" &&
            readinessSnapshot.poorReasons.length >= 2));
      if (shouldConfirm) {
        setPendingSubmit({ file, durationMs });
        return;
      }
      submitRecordedFile(file, durationMs);
    } catch (err) {
      const code = (err as { code?: LiveCaptureErrorCode }).code ?? "record_failed";
      setCaptureError(getLiveCaptureErrorMessage(code as LiveCaptureErrorCode));
      dispatchCapture({ type: "reset" });
    }
  }

  function handleCancel() {
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdown(null);
    setPendingSubmit(null);
    setReadinessSnapshot(null);
    metronomeStartWallMsRef.current = null;
    if (capture.phase === "ready" || capture.phase === "recording") {
      capture.session.release();
    }
    dispatchCapture({ type: "reset" });
    setCaptureError(null);
  }

  return (
    <div className="flex flex-col gap-3">
      <CaptureRhythmPanel
        targetBpm={targetBpm}
        disabled={busy || capture.phase === "requesting"}
        autoStart={isRecording}
        rhythmEnabled
        onRhythmActiveChange={setRhythmActive}
        onBpmChange={(bpm) => {
          captureBpmRef.current = bpm;
        }}
        onMetronomeStartWallMs={(ms) => {
          metronomeStartWallMsRef.current = ms;
        }}
      />

      {pendingSubmit && readinessSnapshot ? (
        <CaptureReadinessConfirm
          snapshot={readinessSnapshot}
          onReRecord={() => {
            setPendingSubmit(null);
            dispatchCapture({ type: "reset" });
          }}
          onSubmitAnyway={() => {
            const pending = pendingSubmit;
            setPendingSubmit(null);
            if (pending) submitRecordedFile(pending.file, pending.durationMs);
          }}
          onUploadInstead={() => {
            setPendingSubmit(null);
            dispatchCapture({ type: "reset" });
            onUploadInstead();
          }}
        />
      ) : null}

      {captureError && (
        <FeedbackBanner tone="error" role="alert">
          <p className="font-medium">{captureError}</p>
        </FeedbackBanner>
      )}

      {previewActive && (
        <div className="relative aspect-video w-full overflow-hidden rounded-sm border border-edge bg-edge/40">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="h-full w-full object-cover"
          />
          <CaptureReadinessOverlay
            videoRef={videoRef}
            cameraAngle={cameraAngle}
            isRecording={isRecording}
            rhythmEnabled
            rhythmActive={rhythmActive}
            compact={isRecording}
            onSnapshotChange={setReadinessSnapshot}
          />
        </div>
      )}

      {capture.phase === "idle" && (
        <Button
          variant="secondary"
          size="lg"
          fullWidth
          disabled={busy}
          onClick={handleStart}
        >
          Open Camera
        </Button>
      )}

      {capture.phase === "requesting" && (
        <Button variant="secondary" size="lg" fullWidth disabled>
          Requesting camera…
        </Button>
      )}

      {capture.phase === "ready" && (
        <div className="flex gap-2">
          <Button
            variant="primary"
            size="lg"
            fullWidth
            disabled={countdown != null}
            onClick={handleRecord}
          >
            {countdown != null ? `Starting in ${countdown}…` : "Start Recording"}
          </Button>
          <Button variant="ghost" size="lg" onClick={handleCancel}>
            Cancel
          </Button>
        </div>
      )}

      {capture.phase === "recording" && (
        <div className="flex gap-2">
          <Button variant="primary" size="lg" fullWidth onClick={handleStop}>
            <span className="inline-block w-2 h-2 rounded-full bg-signal-red animate-pulse mr-2" />
            Stop &amp; Grade
          </Button>
          <Button variant="ghost" size="lg" onClick={handleCancel}>
            Cancel
          </Button>
        </div>
      )}

      {capture.phase === "stopped" && (
        <Button variant="secondary" size="lg" fullWidth disabled>
          Submitting…
        </Button>
      )}
    </div>
  );
}

// ─── Main GradeClipScreen ─────────────────────────────────────────────────────

export function GradeClipScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pipelineLockRef = useRef(false);
  const resumeCheckedRef = useRef(false);

  const movementParam = searchParams.get("movement");
  const gameModeIdParam = searchParams.get("gameModeId");
  const challengeIdParam = searchParams.get("challengeId");
  const attemptIdParam = searchParams.get("attemptId");
  const gameContext =
    gameModeIdParam && challengeIdParam && attemptIdParam
      ? {
          gameModeId: gameModeIdParam,
          challengeId: challengeIdParam,
          attemptId: attemptIdParam,
        }
      : null;
  const [movementId] = useState<MovementId>(
    (resolveMovement(movementParam).id) as MovementId
  );
  const [pendingGameAttemptId, setPendingGameAttemptId] = useState<string | null>(null);
  const gameChallenge =
    gameContext != null
      ? getTrainingGameChallenge(gameContext.gameModeId, gameContext.challengeId)
      : null;
  const gameMode =
    gameContext != null ? getTrainingGameMode(gameContext.gameModeId) : null;
  const gameTargetBpm = gameChallenge?.targetBpm ?? null;
  const [cameraAngle, setCameraAngle] = useState<AnalysisCameraAngle>("side");
  const [uploadPhase, setUploadPhase] = useState<UploadPhase>({ phase: "idle" });
  const [resultRefreshKey, setResultRefreshKey] = useState(0);

  const busy =
    uploadPhase.phase !== "idle" &&
    uploadPhase.phase !== "error" &&
    uploadPhase.phase !== "capture_error";

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (gameContext?.attemptId) {
      sessionStorage.setItem(PENDING_GAME_ATTEMPT_STORAGE_KEY, gameContext.attemptId);
      setPendingGameAttemptId(gameContext.attemptId);
      return;
    }
    setPendingGameAttemptId(sessionStorage.getItem(PENDING_GAME_ATTEMPT_STORAGE_KEY));
  }, [gameContext?.attemptId]);

  useEffect(() => {
    if (FLAGS.demoMode || resumeCheckedRef.current) return;
    resumeCheckedRef.current = true;
    const inflight = readInflightRep();
    if (!inflight) return;

    void (async () => {
      const snap = await getRepCaptureForAthleteAction(inflight.repId);
      if (!snap) {
        clearInflightRep();
        return;
      }
      const t = snap.analysisStatus;
      if (t === "completed" || t === "published" || t === "needs_review" || t === "graded") {
        clearInflightRep();
        router.replace(`/app/result/${snap.id}` as Route);
        return;
      }
      if (t === "failed" || t === "grading_failed") {
        clearInflightRep();
        return;
      }
      if (!snap.videoPath && (t === "queued" || t === "uploaded")) {
        clearInflightRep();
        return;
      }
      router.replace(`/app/processing/${snap.id}` as Route);
    })();
  }, [router]);

  // ── Session + rep pipeline ─────────────────────────────────────────────────

  async function ensureSession(mId: MovementId): Promise<string> {
    const state = FLAGS.demoMode ? loadDemoAthleteState() : await loadAthleteStateAction();
    const openSession = state?.sessions.find(
      (s) => s.movementId === mId && s.finishedAt === null
    );
    if (openSession) return openSession.sessionId;
    return startSessionAction(mId);
  }

  async function runUploadPipeline(
    file: File,
    opts: {
      source: UploadSource;
      durationMs?: number | null;
      rhythm?: CaptureRhythmMeta;
    }
  ) {
    setUploadPhase({ phase: "uploading", percent: 0 });

    const resolved = resolveVideoMimeType(file) ?? (file.type || "video/mp4");

    try {
      const sessionId = await ensureSession(movementId);
      const exerciseType: ExerciseTypeId = normalizeExerciseType(undefined, movementId);

      console.info("[GradeClipScreen] phase 1 create rep capture", { movementId, sessionId });
      const created = await createRepCaptureAction({
        sessionId,
        movementId,
        source: opts.source,
        cameraAngle,
        durationMs: opts.durationMs ?? null,
        exerciseType,
        gameContext,
        rhythmCapture:
          opts.rhythm?.targetBpm != null
            ? {
                targetBpm: opts.rhythm.targetBpm,
                metronomeStartTimestampMs: opts.rhythm.metronomeStartTimestampMs,
              }
            : gameTargetBpm != null
              ? { targetBpm: gameTargetBpm }
              : null,
        fileIntent: {
          originalFilename: file.name,
          fileSizeBytes: file.size,
          mimeType: resolved,
        },
      });
      if (!created.success) {
        setUploadPhase({
          phase: "error",
          reason: uploadFailureReasonFromApiCode(created.error.code),
        });
        return;
      }
      const { repCaptureId, athleteId } = created.data;

      if (gameContext && !FLAGS.demoMode) {
        const linked = await attachTrainingGameAttemptToRepAction({
          attemptId: gameContext.attemptId,
          repCaptureId,
        });
        if (!linked.ok) {
          setUploadPhase({ phase: "error", reason: "upload_failed" });
          return;
        }
      }

      console.info("[GradeClipScreen] phase 2 storage upload", { repCaptureId });
      const { bucket, path } = await uploadRepVideoWithProgress(
        { athleteId, sessionId, repCaptureId, file, resolvedMime: resolved },
        (percent) => setUploadPhase({ phase: "uploading", percent })
      );

      console.info("[GradeClipScreen] phase 3 stamp DB", { repCaptureId });
      const stamped = await stampRepVideoUploadAction({
        repCaptureId,
        storageBucket: bucket,
        videoPath: path,
        file: {
          originalFilename: file.name,
          fileSizeBytes: file.size,
          mimeType: resolved,
        },
      });
      if (!stamped.success) {
        console.error("[GradeClipScreen] stamp failed, removing storage object", {
          repCaptureId,
          error: stamped.error,
        });
        try {
          await deleteRepVideoFromBrowser(bucket, path);
        } catch (removeErr) {
          console.error("[GradeClipScreen] storage cleanup after failed stamp", {
            repCaptureId,
            error: removeErr,
          });
        }
        setUploadPhase({
          phase: "error",
          reason: uploadFailureReasonFromApiCode(stamped.error.code),
        });
        return;
      }

      saveInflightRep(repCaptureId);
      setUploadPhase({ phase: "uploaded" });

      console.info("[GradeClipScreen] phase 4 hand off to server pipeline", { repCaptureId });

      setUploadPhase({ phase: "processing" });

      if (FLAGS.clientPoseExtraction && !FLAGS.demoMode) {
        try {
          const frames = await extractClientPoseFramesFromVideoFile(file);
          if (frames.length >= MIN_FRAMES_REQUIRED) {
            await uploadRepPoseSidecarFromClient({
              bucket,
              videoStoragePath: path,
              poseFrames: frames,
            });
          }
        } catch (poseErr) {
          console.warn("[GradeClipScreen] pose sidecar skipped", { repCaptureId, error: poseErr });
        }
      }

      setUploadPhase({ phase: "grading" });

      const handoff = await triggerRepAnalysisFromCaptureAction(repCaptureId);
      if (!handoff.success) {
        setUploadPhase({
          phase: "error",
          reason: uploadFailureReasonFromApiCode(handoff.error.code),
        });
        return;
      }

      track("clip_upload", { movementId, source: opts.source, cameraAngle, sessionId });
      track("analysis_completed", {
        repId: repCaptureId,
        movementId,
        score:
          handoff.data.outcome === "triggered" ? handoff.data.totalScore ?? 0 : 0,
        confidenceLevel: "medium",
        requiresReview: false,
        provider: "production",
      });

      setResultRefreshKey((k) => k + 1);
      setUploadPhase({ phase: "graded" });
      clearInflightRep();
      router.push(`/app/processing/${repCaptureId}` as Route);
      setUploadPhase({ phase: "idle" });
    } catch (err) {
      setUploadPhase({ phase: "error", reason: classifyUploadFailure(err) });
    }
  }

  async function handleFileSelected(
    file: File,
    opts: {
      source: UploadSource;
      durationMs?: number;
      rhythm?: CaptureRhythmMeta;
    } = { source: "upload" }
  ) {
    if (pipelineLockRef.current) return;
    pipelineLockRef.current = true;

    try {
      setUploadPhase({ phase: "validating" });

      const validation = validateVideoUploadFile(file);
      if (!validation.ok) {
        setUploadPhase({
          phase: "error",
          reason:
            validation.error === "invalid_type"
              ? "invalid_type"
              : validation.error === "too_large"
                ? "too_large"
                : "upload_failed",
        });
        return;
      }

      if (FLAGS.demoMode) {
        const state = loadDemoAthleteState();
        if (!state) {
          setUploadPhase({ phase: "idle" });
          return;
        }
        const result = submitDemoRep(state, {
          movementId,
          source: opts.source,
          cameraAngle,
        });
        saveDemoAthleteState(result.state);
        setUploadPhase({ phase: "idle" });
        router.push(`/app/processing/${result.rep.repId}` as Route);
        return;
      }

      clearInflightRep();
      await runUploadPipeline(file, opts);
    } finally {
      pipelineLockRef.current = false;
    }
  }

  function handleRetryAfterError() {
    if (busy) return;
    setUploadPhase({ phase: "idle" });
    requestAnimationFrame(() => fileInputRef.current?.click());
  }

  // ─── Render ─────────────────────────────────────────────────────────────────

  return (
    <>
      <AthleteHeader title={BRAND.nav.athlete.grade} back={{ href: "/app" as Route, label: BRAND.nav.athlete.home }} />
      <main className={athleteMainStack()}>

        {gameContext && gameChallenge && gameMode ? (
          <Card accent="blue" flush className="overflow-hidden">
            <div className="space-y-2 p-5 sm:p-6">
              <p className="label">{gameMode.name}</p>
              <h2 className="text-lg font-semibold text-fg">{gameChallenge.name}</h2>
              <p className="text-sm text-fg-subtle">{gameChallenge.summary}</p>
              {gameTargetBpm != null ? (
                <p className="font-mono text-xs uppercase tracking-[0.12em] text-fg-muted">
                  Target rhythm: {gameTargetBpm} BPM
                </p>
              ) : null}
              <p className="text-xs text-fg-subtle">
                Record or upload your clip with metronome feedback, then return to your game result
                after processing.
              </p>
            </div>
          </Card>
        ) : null}

        {/* Setup + capture pipeline */}
        <Card flush className="overflow-hidden">
          <div className="space-y-5 border-b border-edge/55 p-5 sm:p-6">
            <div>
              <p className="label mb-1">Grade</p>
              <h2 className="text-lg font-semibold text-fg">Capture your clip</h2>
              <p className="text-caption mt-2 max-w-prose">
                Choose your camera angle, then record live with BPM feedback or upload from your
                camera roll. Video is processed after capture — not scored in real time.
              </p>
              <p className="mt-2 text-xs italic text-fg-subtle">
                Beta score — useful for practice, not final measurement.
              </p>
            </div>
            <div role="group" aria-labelledby="grade-camera-label">
              <p id="grade-camera-label" className="label mb-2">
                Camera angle
              </p>
              <div className="flex flex-wrap gap-2">
                {GRADE_CAMERA_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={cameraAngle === opt.id}
                    disabled={busy}
                    onClick={() => setCameraAngle(opt.id)}
                    className={pillClasses(cameraAngle === opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-fg-subtle">
                Not sure? Use side angle for most lifts and sprints.
              </p>
            </div>
          </div>

          <div className="space-y-6 p-5 sm:p-6">
            <p className="sr-only" aria-live="polite">
              {uploadStatusAnnounced(uploadPhase)}
            </p>

            {uploadPhase.phase !== "idle" && uploadPhase.phase !== "capture_error" ? (
              <GradeUploadTimeline
                phase={timelinePhaseFromUpload(uploadPhase)}
                uploadPercent={uploadPhase.phase === "uploading" ? uploadPhase.percent : undefined}
              />
            ) : null}

            {uploadPhase.phase === "error" ? (
              <FeedbackBanner tone="error" role="alert">
                <p className="font-medium">{getUploadFailureMessage(uploadPhase.reason)}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={busy}
                    onClick={handleRetryAfterError}
                  >
                    Try again
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setUploadPhase({ phase: "idle" })}
                  >
                    Dismiss
                  </Button>
                </div>
              </FeedbackBanner>
            ) : null}

            {uploadPhase.phase === "uploading" || uploadPhase.phase === "grading" ? (
              <div
                className="rounded-sm border border-edge/60 bg-depth/40 p-4 shadow-vanta-inset"
                aria-live="polite"
                aria-busy="true"
              >
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-sm font-medium text-fg">
                    {uploadPhase.phase === "grading"
                      ? "Starting analysis on the server…"
                      : `Uploading ${uploadPhase.percent}%`}
                  </p>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-edge/80">
                  <div
                    className={cn(
                      "h-full transition-all duration-300",
                      uploadPhase.phase === "grading"
                        ? "w-full animate-pulse bg-signal-blue"
                        : "bg-signal-red"
                    )}
                    style={
                      uploadPhase.phase === "uploading"
                        ? { width: `${uploadPhase.percent}%` }
                        : undefined
                    }
                  />
                </div>
              </div>
            ) : null}

            <div>
              <p className="label mb-3">Record live video</p>
              <LiveCapturePanel
                onFile={handleFileSelected}
                busy={busy}
                targetBpm={gameTargetBpm}
                cameraAngle={cameraAngle}
                onUploadInstead={() => fileInputRef.current?.click()}
              />
            </div>

            <div className="border-t border-edge/55 pt-6">
              <p className="label mb-3">Upload from camera roll</p>
              <input
                ref={fileInputRef}
                type="file"
                aria-label="Choose a video file to upload"
                accept={VIDEO_FILE_INPUT_ACCEPT}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  void handleFileSelected(file, { source: "upload" });
                }}
              />
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                disabled={busy}
                aria-busy={busy}
                onClick={() => {
                  if (busy) return;
                  fileInputRef.current?.click();
                }}
              >
                {uploadPhase.phase === "validating"
                  ? "Checking clip…"
                  : uploadPhase.phase === "graded"
                    ? "Opening analysis…"
                    : "Upload Clip"}
              </Button>
              <p className="text-caption mt-2 text-center">
                MP4, MOV, or WebM · max {MAX_VIDEO_SIZE_LABEL}
              </p>
            </div>
          </div>
        </Card>

        <Card flush className="overflow-hidden">
          <div className="p-5 sm:p-6">
            <p className="label mb-3">What Vanta grades</p>
            <ul className="flex flex-col gap-2">
              {GRADE_METRICS.map((m) => (
                <li key={m} className="flex items-center gap-2 text-sm text-fg-muted">
                  <span className="h-1 w-1 shrink-0 rounded-full bg-signal-red" />
                  {m}
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <section>
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="label">Recent results</p>
            <Link
              href="/app/progress"
              className={cn(
                "text-xs text-fg-muted underline-offset-4 transition-colors hover:text-fg hover:underline",
                focusRingClass
              )}
            >
              See all
            </Link>
          </div>
          <RecentResults refreshKey={resultRefreshKey} />
        </section>

        {FLAGS.gameMode ? (
          <Card flush className="overflow-hidden">
            <div className="flex flex-col gap-3 p-5 sm:p-6">
              <p className="label">Next steps</p>
              {pendingGameAttemptId && !gameContext ? (
                <Link
                  href={`/app/game-modes/attempt/${pendingGameAttemptId}` as Route}
                  className={linkButtonClasses({ variant: "primary", size: "sm", className: "w-full justify-center" })}
                >
                  Continue previous game attempt
                </Link>
              ) : null}
              <Link
                href="/app/game-modes"
                className={linkButtonClasses({ variant: "secondary", size: "sm", className: "w-full justify-center" })}
              >
                Try another game mode
              </Link>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                fullWidth
                disabled={busy}
                onClick={() => {
                  if (busy) return;
                  fileInputRef.current?.click();
                }}
              >
                Submit another clip
              </Button>
            </div>
          </Card>
        ) : (
          <Card flush className="overflow-hidden">
            <div className="p-5 sm:p-6">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                fullWidth
                disabled={busy}
                onClick={() => {
                  if (busy) return;
                  fileInputRef.current?.click();
                }}
              >
                Submit another clip
              </Button>
            </div>
          </Card>
        )}

      </main>
    </>
  );
}
