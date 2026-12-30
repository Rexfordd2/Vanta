"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { GradeUploadTimeline, type GradeUploadPhaseUi } from "@/components/athlete/rep-pipeline-timeline";
import { saveInflightRep, clearInflightRep, readInflightRep } from "@/lib/athlete/inflight-rep";
import type { Route } from "next";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { AnalysisCameraAngle } from "@/types/analysis";
import { MOVEMENT_IDS, type MovementId } from "@/types/movements";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Button, focusRingClass, linkButtonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FeedbackBanner } from "@/components/ui/feedback-banner";
import { Skeleton } from "@/components/ui/skeleton";
import { ScoreChip } from "@/components/ui/score-chip";
import { FullScreenCaptureViewer } from "@/components/athlete/full-screen-capture-viewer";
import { LiveCapturePanel } from "@/components/athlete/live-capture-panel";
import { LiveCoachSummaryCard } from "@/components/athlete/live-coach-summary-card";
import type { LiveCoachSummary } from "@/lib/capture/live-coach-summary";
import type {
  CaptureMetronomeSoundMode,
  CaptureMetronomeSoundStatus,
} from "@/lib/capture/capture-metronome";
import {
  GRADE_CAMERA_OPTIONS,
  GRADE_METRICS,
  PENDING_GAME_ATTEMPT_STORAGE_KEY,
} from "@/lib/capture/grade-clip-config";
import {
  getTrainingGameChallenge,
  getTrainingGameMode,
} from "@/lib/game/training-game-config";
import { captureMovementTokenForExerciseType } from "@/lib/game/challenge-movement-map";
import { ACTIVE_MOVEMENTS } from "@/modules/movements";
import { FLAGS } from "@/config/feature-flags";
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import { BRAND } from "@/config/brand";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import type { LiveCaptureErrorCode } from "@/lib/capture/media-recorder";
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
  createRepCaptureAction,
  getRepCaptureForAthleteAction,
  stampRepVideoUploadAction,
  startSessionAction,
  loadAthleteStateAction,
  listAthleteHistoryAction,
  triggerRepAnalysisFromCaptureAction,
  markRepCaptureExtractionFailedAction,
  type AthleteHistoryItem,
} from "@/app/app/actions";
import { attachTrainingGameAttemptToRepAction } from "@/app/app/game-mode-actions";
import { extractClientPoseFromVideoFile } from "@/lib/capture/extract-client-pose-frames";
import {
  disposePoseLandmarker,
  warmPoseLandmarkerForImage,
} from "@/lib/capture/pose-landmarker-client";
import {
  isHardPoseExtractionFailure,
  poseExtractionGuidance,
  poseExtractionSafeCategory,
} from "@/lib/capture/pose-extraction-failure";
import { createPoseStageTelemetry } from "@/lib/capture/pose-stage-telemetry";
import { preparePoseSidecarPayload } from "@/lib/capture/pose-sidecar-contract";
import {
  POSE_ANALYSIS_REQUEST_TIMEOUT_MS,
  POSE_SIDECAR_UPLOAD_TIMEOUT_MS,
  withStageTimeout,
} from "@/lib/capture/pose-stage-budgets";
import { emitAnalysisMetric } from "@/lib/analysis/analysis-metrics";
import { MIN_FRAMES_REQUIRED } from "@/modules/analysis-adapters/landmark-extractor";
import {
  deleteRepVideoFromBrowser,
  uploadRepVideoWithProgress,
  uploadRepPoseSidecarFromClient,
} from "@/lib/supabase/upload-client";
import {
  buildUploadCaptureManifest,
  finalizeManifestForSubmit,
  serializeCaptureManifest,
} from "@/lib/capture/capture-session-manifest";
import { resolveResultHrefFromCapture } from "@/lib/capture/resolve-result-destination";
import { isArenaCameraGameSlug } from "@/lib/arena/game-definition";
import {
  shouldWarnBeforeSubmit,
  computeCaptureQualityScore,
} from "@/lib/capture/capture-quality-score";
import { CaptureReadinessConfirm } from "@/components/athlete/capture-readiness-overlay";
import type { CaptureSessionManifest } from "@/types/capture-session-manifest";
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

function cameraAngleLabel(angle: AnalysisCameraAngle): string {
  return GRADE_CAMERA_OPTIONS.find((opt) => opt.id === angle)?.label ?? angle;
}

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
      // This list is explicitly "graded clips" — a rep still processing or one
      // that failed has no score to show here.
      .then((rows) => {
        if (!cancelled) setItems(rows.filter((row) => row.movementScore != null));
      })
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
            {item.movementScore != null ? (
              <ScoreChip score={item.movementScore} size="sm" />
            ) : null}
          </div>
        </Link>
      ))}
    </div>
  );
}

// ─── Main GradeClipScreen ─────────────────────────────────────────────────────

export function GradeClipScreen({
  liveFormCoach = false,
  liveCoach,
  repAnalysis = false,
  movementLab = false,
}: {
  /** Adults-only live form coach; decided on the server from its switch and the age band. */
  liveFormCoach?: boolean;
  /** Experimental live coach engine; only used when liveFormCoach is on. */
  liveCoach?: { enabled: boolean; experimentalAllowed: boolean };
  /** Adults-only Rep Analysis link; decided on the server from its switch and the age band. */
  repAnalysis?: boolean;
  /** Adults-only Movement Lab link; decided on the server from its switch and the age band. */
  movementLab?: boolean;
} = {}) {
  const [coachSummary, setCoachSummary] = useState<LiveCoachSummary | null>(null);
  const router = useRouter();
  const searchParams = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pipelineLockRef = useRef(false);
  const resumeCheckedRef = useRef(false);
  const poseAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      poseAbortRef.current?.abort();
      poseAbortRef.current = null;
      disposePoseLandmarker();
    };
  }, []);

  // Warm MediaPipe on Grade surface so cold init is outside the extraction-loop budget.
  useEffect(() => {
    if (!FLAGS.clientPoseExtraction || FLAGS.demoMode) return;
    let cancelled = false;
    void (async () => {
      try {
        await warmPoseLandmarkerForImage();
      } catch {
        /* warm-up is best-effort; extraction will surface hard failures */
      }
      if (cancelled) return;
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const movementParam = searchParams.get("movement");
  const gameModeIdParam = searchParams.get("gameModeId");
  const challengeIdParam = searchParams.get("challengeId");
  const attemptIdParam = searchParams.get("attemptId");
  const arenaGameParam = searchParams.get("arenaGame");
  const gameContext = useMemo(
    () =>
      gameModeIdParam && challengeIdParam && attemptIdParam
        ? {
            gameModeId: gameModeIdParam,
            challengeId: challengeIdParam,
            attemptId: attemptIdParam,
            ...(arenaGameParam && isArenaCameraGameSlug(arenaGameParam)
              ? { arenaGame: arenaGameParam }
              : {}),
          }
        : null,
    [gameModeIdParam, challengeIdParam, attemptIdParam, arenaGameParam]
  );
  const gameChallenge =
    gameContext != null
      ? getTrainingGameChallenge(gameContext.gameModeId, gameContext.challengeId)
      : null;
  const gameMode =
    gameContext != null ? getTrainingGameMode(gameContext.gameModeId) : null;
  const movementId = useMemo<MovementId>(() => {
    const fromChallenge = gameChallenge?.movementId;
    if (fromChallenge && MOVEMENT_IDS.includes(fromChallenge as MovementId)) {
      return fromChallenge as MovementId;
    }
    return resolveMovement(movementParam).id as MovementId;
  }, [gameChallenge, movementParam]);
  const [pendingGameAttemptId, setPendingGameAttemptId] = useState<string | null>(null);
  const gameTargetBpm = gameChallenge?.targetBpm ?? null;
  const gameCaptureMetadata = useMemo(
    () =>
      gameChallenge
        ? {
            exerciseType: gameChallenge.exerciseType,
            captureMovementToken: captureMovementTokenForExerciseType(
              gameChallenge.exerciseType
            ),
          }
        : null,
    [gameChallenge]
  );
  const [cameraAngle, setCameraAngle] = useState<AnalysisCameraAngle>("side");
  const [uploadPhase, setUploadPhase] = useState<UploadPhase>({ phase: "idle" });
  const [resultRefreshKey, setResultRefreshKey] = useState(0);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureTag, setCaptureTag] = useState<string | null>(null);
  const [pendingUpload, setPendingUpload] = useState<{
    file: File;
    opts: {
      source: UploadSource;
      durationMs?: number;
      rhythm?: CaptureRhythmMeta;
      manifest: CaptureSessionManifest;
    };
  } | null>(null);
  const [captureSoundStatus, setCaptureSoundStatus] =
    useState<CaptureMetronomeSoundStatus>("tap_to_enable");
  const [captureSoundMode, setCaptureSoundMode] =
    useState<CaptureMetronomeSoundMode>("beep");
  const captureAutoOpenedRef = useRef(false);

  const busy =
    uploadPhase.phase !== "idle" &&
    uploadPhase.phase !== "error" &&
    uploadPhase.phase !== "capture_error";

  useEffect(() => {
    if (!FLAGS.liveCamera) return;
    const shouldAutoOpen =
      searchParams.get("capture") === "open" ||
      (gameContext != null && !captureAutoOpenedRef.current);
    if (shouldAutoOpen && !busy) {
      captureAutoOpenedRef.current = true;
      setCaptureOpen(true);
    }
  }, [gameContext, searchParams, busy]);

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
        router.replace(
          resolveResultHrefFromCapture({
            repId: snap.id,
            uploadMetadata: snap.uploadMetadata,
            captureManifest: snap.captureManifest,
          }) as Route
        );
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
    const sessionId = await startSessionAction(mId);
    track("session_started", { movementId: mId });
    return sessionId;
  }

  async function runUploadPipeline(
    file: File,
    opts: {
      source: UploadSource;
      durationMs?: number | null;
      rhythm?: CaptureRhythmMeta;
      manifest: CaptureSessionManifest;
    }
  ) {
    setUploadPhase({ phase: "uploading", percent: 0 });

    const resolved = resolveVideoMimeType(file) ?? (file.type || "video/mp4");

    try {
      const sessionId = await ensureSession(movementId);
      track("rep_upload_started", {
        movementId,
        sessionId,
        source: opts.source,
      });
      const exerciseType: ExerciseTypeId = gameChallenge?.exerciseType
        ? (gameChallenge.exerciseType as ExerciseTypeId)
        : normalizeExerciseType(undefined, movementId);

      console.info("[GradeClipScreen] phase 1 create rep capture", { movementId, sessionId });
      const finalizedManifest = finalizeManifestForSubmit(opts.manifest, {
        durationMs: opts.durationMs ?? null,
        metronomeStartTimestampMs: opts.rhythm?.metronomeStartTimestampMs ?? null,
        mimeType: resolved,
        fileExtension: file.name.includes(".")
          ? file.name.split(".").pop()?.toLowerCase()
          : undefined,
      });
      const captureManifestJson = JSON.stringify(serializeCaptureManifest(finalizedManifest));
      const clientActionKey =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID().replace(/-/g, "")
          : `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      const created = await createRepCaptureAction({
        sessionId,
        movementId,
        source: opts.source,
        cameraAngle,
        durationMs: opts.durationMs ?? null,
        exerciseType,
        gameContext,
        captureManifestJson,
        clientActionKey,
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
          captureManifestJson,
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
      // Persist immediately so refresh/retry resumes this capture instead of creating another.
      saveInflightRep(repCaptureId);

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
        captureManifestJson,
        file: {
          originalFilename: file.name,
          fileSizeBytes: file.size,
          mimeType: resolved,
          captureManifestJson,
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

      emitAnalysisMetric({
        name: "analysis_started",
        props: {
          movementId,
          source: opts.source === "record" ? "record" : "upload",
          hasPoseFrames: false,
        },
      });
      track("analysis_started", {
        movementId,
        source: opts.source === "record" ? "record" : "upload",
        hasPoseFrames: false,
      });

      let poseFrameCount = 0;
      let hardExtractionFailure = false;
      let serverAckPoseFrames: number | null = null;
      if (FLAGS.clientPoseExtraction && !FLAGS.demoMode) {
        const telemetry = createPoseStageTelemetry();
        try {
          poseAbortRef.current?.abort();
          const abort = new AbortController();
          poseAbortRef.current = abort;
          // Direct return-value handoff — never read pose frames from React state.
          const pose = await extractClientPoseFromVideoFile(file, {
            cameraAngle,
            movementId,
            signal: abort.signal,
            telemetry,
          });
          poseFrameCount = pose.usableFrameCount || pose.frameCount;
          if (pose.ok && pose.frames.length >= MIN_FRAMES_REQUIRED) {
            telemetry.mark("sidecar_serialize_started", {
              ok: true,
              count: pose.frames.length,
            });
            const prepared = preparePoseSidecarPayload(pose.frames);
            if (!prepared.ok || !prepared.frames) {
              hardExtractionFailure = true;
              await markRepCaptureExtractionFailedAction({
                repCaptureId,
                category: "pose_handoff_failed",
                guidance: poseExtractionGuidance("handoff_failed"),
              });
              clearInflightRep();
              setUploadPhase({ phase: "error", reason: "pose_decode_failed" });
              return;
            }
            telemetry.mark("sidecar_serialized", {
              ok: true,
              count: prepared.serializedFrameCount,
              bytes: prepared.byteSize,
            });
            const uploaded = await withStageTimeout(
              uploadRepPoseSidecarFromClient({
                bucket,
                videoStoragePath: path,
                poseFrames: prepared.frames,
              }),
              POSE_SIDECAR_UPLOAD_TIMEOUT_MS,
              "Pose sidecar upload timed out.",
              abort.signal
            );
            if (uploaded.uploadedFrameCount !== prepared.serializedFrameCount) {
              hardExtractionFailure = true;
              await markRepCaptureExtractionFailedAction({
                repCaptureId,
                category: "pose_handoff_failed",
                guidance: poseExtractionGuidance("handoff_failed"),
              });
              clearInflightRep();
              setUploadPhase({ phase: "error", reason: "pose_decode_failed" });
              return;
            }
            serverAckPoseFrames = uploaded.uploadedFrameCount;
            telemetry.mark("server_pose_ack", {
              ok: true,
              count: serverAckPoseFrames,
            });
            track("pose_extraction_completed", {
              frameCount: pose.frameCount,
              durationMs: pose.durationMs,
            });
          } else if (isHardPoseExtractionFailure(pose.reason)) {
            hardExtractionFailure = true;
            const guidance = poseExtractionGuidance(pose.reason);
            track("pose_extraction_failed", {
              reason: pose.reason ?? "decode_failed",
              frameCount: pose.frameCount,
            });
            await markRepCaptureExtractionFailedAction({
              repCaptureId,
              category: poseExtractionSafeCategory(pose.reason),
              guidance,
            });
            clearInflightRep();
            setUploadPhase({ phase: "error", reason: "pose_decode_failed" });
            return;
          } else {
            track("pose_extraction_failed", {
              reason: pose.reason ?? "insufficient_frames",
              frameCount: pose.frameCount,
            });
            track("routed_to_manual_review", {
              movementId,
              reason: pose.reason ?? "insufficient_frames",
            });
            track("manual_review_required", {
              movementId,
              reason: pose.reason ?? "insufficient_frames",
            });
          }
        } catch (poseErr) {
          console.warn("[GradeClipScreen] pose sidecar skipped", { repCaptureId, error: poseErr });
          const msg = poseErr instanceof Error ? poseErr.message : "";
          const isHandoff = /handoff|mismatch|sidecar/i.test(msg);
          hardExtractionFailure = true;
          await markRepCaptureExtractionFailedAction({
            repCaptureId,
            category: isHandoff
              ? "pose_handoff_failed"
              : poseExtractionSafeCategory("decode_failed"),
            guidance: poseExtractionGuidance(
              isHandoff ? "handoff_failed" : "decode_failed"
            ),
          });
          clearInflightRep();
          setUploadPhase({ phase: "error", reason: "pose_decode_failed" });
          return;
        } finally {
          // Keep warm landmarker for the Grade session; dispose on unmount only.
          poseAbortRef.current = null;
        }
      }

      if (hardExtractionFailure) return;

      setUploadPhase({ phase: "grading" });

      const analysisAbort = new AbortController();
      poseAbortRef.current = analysisAbort;
      let handoff: Awaited<ReturnType<typeof triggerRepAnalysisFromCaptureAction>>;
      try {
        handoff = await withStageTimeout(
          triggerRepAnalysisFromCaptureAction(repCaptureId, {
            expectedPoseFrameCount:
              serverAckPoseFrames != null && serverAckPoseFrames > 0
                ? serverAckPoseFrames
                : undefined,
          }),
          POSE_ANALYSIS_REQUEST_TIMEOUT_MS,
          "Analysis request timed out.",
          analysisAbort.signal
        );
      } catch (analysisErr) {
        const msg = analysisErr instanceof Error ? analysisErr.message : "";
        const isTimeout = /timed out/i.test(msg);
        await markRepCaptureExtractionFailedAction({
          repCaptureId,
          category: isTimeout
            ? "pose_analysis_request_timeout"
            : "pose_handoff_failed",
          guidance: poseExtractionGuidance(
            isTimeout ? "analysis_request_timeout" : "handoff_failed"
          ),
        });
        clearInflightRep();
        setUploadPhase({ phase: "error", reason: "pose_decode_failed" });
        return;
      } finally {
        poseAbortRef.current = null;
      }
      if (!handoff.success) {
        setUploadPhase({
          phase: "error",
          reason: uploadFailureReasonFromApiCode(handoff.error.code),
        });
        return;
      }
      if (
        serverAckPoseFrames != null &&
        serverAckPoseFrames > 0 &&
        handoff.data.outcome === "triggered" &&
        typeof handoff.data.poseFrameCount === "number" &&
        handoff.data.poseFrameCount !== serverAckPoseFrames
      ) {
        await markRepCaptureExtractionFailedAction({
          repCaptureId,
          category: "pose_handoff_failed",
          guidance: poseExtractionGuidance("handoff_failed"),
        });
        clearInflightRep();
        setUploadPhase({ phase: "error", reason: "pose_decode_failed" });
        return;
      }

      track("clip_upload", { movementId, source: opts.source, cameraAngle, sessionId });
      track("rep_uploaded", {
        movementId,
        sessionId,
        source: opts.source,
        cameraAngle,
      });
      const requiresReview = poseFrameCount < MIN_FRAMES_REQUIRED;
      track("analysis_completed", {
        repId: repCaptureId,
        movementId,
        score:
          handoff.data.outcome === "triggered"
            ? handoff.data.totalScore ?? 0
            : 0,
        confidenceLevel: requiresReview ? "low" : "medium",
        requiresReview,
        provider: "production",
        frameCount: poseFrameCount,
      });
      if (requiresReview) {
        emitAnalysisMetric({
          name: "routed_to_manual_review",
          props: {
            movementId,
            reason: "insufficient_pose_frames",
            confidenceBand: "low",
            frameCount: poseFrameCount,
          },
        });
        track("manual_review_required", {
          movementId,
          reason: "insufficient_pose_frames",
        });
        track("routed_to_manual_review", {
          movementId,
          reason: "insufficient_pose_frames",
        });
      }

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
      manifest?: CaptureSessionManifest;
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

      const manifest =
        opts.manifest ??
        buildUploadCaptureManifest({
          source: opts.source,
          movementId,
          movementName: ACTIVE_MOVEMENTS.find((m) => m.id === movementId)?.name,
          exerciseType: gameCaptureMetadata?.exerciseType,
          captureMovementToken: gameCaptureMetadata?.captureMovementToken,
          cameraAngle,
          gameContext: gameContext ?? undefined,
          file,
          targetBpm: opts.rhythm?.targetBpm ?? gameTargetBpm ?? undefined,
          rhythmEnabled: (opts.rhythm?.targetBpm ?? gameTargetBpm) != null,
        });

      if (
        opts.source === "upload" &&
        shouldWarnBeforeSubmit(
          computeCaptureQualityScore({
            cameraAngle,
            durationMs: opts.durationMs ?? null,
          }).score
        )
      ) {
        const uploadQuality = computeCaptureQualityScore({
          cameraAngle,
          durationMs: opts.durationMs ?? null,
        });
        const uploadManifest = finalizeManifestForSubmit(manifest, {
          durationMs: opts.durationMs ?? null,
          submittedAnyway: false,
        });
        setPendingUpload({
          file,
          opts: {
            ...opts,
            manifest: {
              ...uploadManifest,
              captureQualityScore: uploadQuality.score,
              warnings: uploadQuality.warnings,
            },
          },
        });
        return;
      }

      await runUploadPipeline(file, { ...opts, manifest });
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
        {repAnalysis && !gameContext ? (
          <Link
            href="/app/grade/rep-analysis"
            data-testid="rep-analysis-link"
            className="group flex items-center justify-between gap-3 rounded-sm border border-vanta-lime/40 bg-vanta-lime/[0.06] px-4 py-3 transition-colors active:bg-vanta-lime/[0.12] [@media(hover:hover)]:hover:border-vanta-lime/70"
          >
            <span className="min-w-0">
              <span className="block font-mono text-[10px] uppercase tracking-[0.16em] text-vanta-lime">
                Rep analysis · beta
              </span>
              <span className="mt-0.5 block text-sm text-fg">
                Lines on your video, a grade per rep and one fix
              </span>
              <span className="block text-xs text-fg-subtle">Runs on this device. Nothing is uploaded.</span>
            </span>
            <span aria-hidden className="shrink-0 font-mono text-lg text-vanta-lime">→</span>
          </Link>
        ) : null}

        {movementLab && !gameContext ? (
          <Link
            href="/app/grade/movement-lab"
            data-testid="movement-lab-link"
            className="group flex items-center justify-between gap-3 rounded-sm border border-vanta-cyan/40 bg-vanta-cyan/[0.06] px-4 py-3 transition-colors active:bg-vanta-cyan/[0.12] [@media(hover:hover)]:hover:border-vanta-cyan/70"
          >
            <span className="min-w-0">
              <span className="block font-mono text-[10px] uppercase tracking-[0.16em] text-vanta-cyan">
                Movement lab · beta
              </span>
              <span className="mt-0.5 block text-sm text-fg">
                Film any movement and get a grade, a tier and a personal best
              </span>
              <span className="block text-xs text-fg-subtle">Ideas for every sport. Runs on this device.</span>
            </span>
            <span aria-hidden className="shrink-0 font-mono text-lg text-vanta-cyan">→</span>
          </Link>
        ) : null}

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

            {FLAGS.liveCamera ? (
              <div>
                <p className="label mb-3">Record live video</p>
                <Button
                  variant="primary"
                  size="lg"
                  fullWidth
                  disabled={busy}
                  onClick={() => setCaptureOpen(true)}
                >
                  Record live video
                </Button>
                <p className="text-caption mt-2 text-center">
                  Opens full-screen capture with BPM cues and setup guide.
                </p>
              </div>
            ) : null}

            <div className={FLAGS.liveCamera ? "border-t border-edge/55 pt-6" : undefined}>
              <p className="label mb-3">
                {FLAGS.liveCamera ? "Upload from camera roll" : "Upload a clip"}
              </p>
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

        {coachSummary ? (
          <div className="mt-4">
            <LiveCoachSummaryCard summary={coachSummary} onDismiss={() => setCoachSummary(null)} />
          </div>
        ) : null}
      </main>

      {FLAGS.liveCamera ? (
        <FullScreenCaptureViewer
          open={captureOpen}
          onClose={() => setCaptureOpen(false)}
          title={gameChallenge?.name ?? "Grade Clip"}
          subtitle={
            gameMode && gameChallenge
              ? `${gameMode.name} · ${gameTargetBpm != null ? `${gameTargetBpm} BPM` : "No target BPM"}`
              : undefined
          }
          cameraAngleLabel={cameraAngleLabel(cameraAngle)}
          captureTag={captureTag}
          soundStatus={captureSoundStatus}
          soundMode={captureSoundMode}
        >
          <LiveCapturePanel
            movementId={movementId}
            movementName={ACTIVE_MOVEMENTS.find((m) => m.id === movementId)?.name}
            exerciseType={gameCaptureMetadata?.exerciseType}
            captureMovementToken={gameCaptureMetadata?.captureMovementToken}
            gameContext={gameContext ?? undefined}
            onCaptureTagChange={setCaptureTag}
            onFile={(file, meta) => {
              setCaptureOpen(false);
              void handleFileSelected(file, meta);
            }}
            busy={busy}
            targetBpm={gameTargetBpm}
            cameraAngle={cameraAngle}
            cameraAngleLabel={cameraAngleLabel(cameraAngle)}
            onUploadInstead={() => fileInputRef.current?.click()}
            onClose={() => setCaptureOpen(false)}
            onSoundStatusChange={setCaptureSoundStatus}
            onSoundModeChange={setCaptureSoundMode}
            formCoachEnabled={liveFormCoach}
            coachEngine={liveFormCoach ? liveCoach : undefined}
            onCoachSummary={setCoachSummary}
          />
        </FullScreenCaptureViewer>
      ) : null}

      {pendingUpload ? (
        <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/50 p-4 sm:items-center">
          <div className="w-full max-w-md rounded-sm border border-edge bg-depth p-4 shadow-vanta">
            <CaptureReadinessConfirm
              snapshot={null}
              qualityWarnings={pendingUpload.opts.manifest.warnings}
              captureQualityScore={pendingUpload.opts.manifest.captureQualityScore}
              onReRecord={() => {
                setPendingUpload(null);
                if (FLAGS.liveCamera) {
                  setCaptureOpen(true);
                } else {
                  fileInputRef.current?.click();
                }
              }}
              onSubmitAnyway={() => {
                const pending = pendingUpload;
                setPendingUpload(null);
                void runUploadPipeline(pending.file, {
                  ...pending.opts,
                  manifest: finalizeManifestForSubmit(pending.opts.manifest, {
                    submittedAnyway: true,
                  }),
                });
              }}
              onUploadInstead={() => {
                setPendingUpload(null);
                fileInputRef.current?.click();
              }}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
