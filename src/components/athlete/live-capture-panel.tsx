"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FeedbackBanner } from "@/components/ui/feedback-banner";
import { CaptureRhythmSheet } from "@/components/athlete/capture-rhythm-sheet";
import {
  CaptureSoundSettingsSheet,
  compactSoundStatusLabel,
} from "@/components/athlete/capture-sound-settings-sheet";
import {
  CaptureQualityChecklist,
  CaptureQualityWarningBadge,
  hasMajorQualityIssues,
} from "@/components/athlete/capture-quality-checklist";
import {
  CaptureJointMapOverlay,
  type JointMapStatus,
} from "@/components/athlete/capture-joint-map-overlay";
import {
  LiveCoachEngineOverlay,
  LiveCoachOutputControls,
  useLiveCoachEngine,
} from "@/components/athlete/live-coach-engine-overlay";
import {
  DEFAULT_LIVE_COACH_OUTPUT,
  type LiveCoachOutputSettings,
} from "@/lib/capture/live-coach-output";
import type { LiveCoachSummary } from "@/lib/capture/live-coach-summary";
import { CaptureEnhancementsBoundary } from "@/components/athlete/capture-enhancements-boundary";
import {
  LiveFormCoachOverlay,
  useLiveFormCoach,
} from "@/components/athlete/live-form-coach-overlay";
import {
  CaptureReadinessConfirm,
  CaptureReadinessOverlay,
} from "@/components/athlete/capture-readiness-overlay";
import {
  computeCaptureQualityScore,
  captureQualityBandLabel,
  shouldWarnBeforeSubmit,
} from "@/lib/capture/capture-quality-score";
import {
  createCaptureSessionManifest,
  finalizeManifestForSubmit,
  mergeCaptureManifest,
} from "@/lib/capture/capture-session-manifest";
import type { CaptureSessionManifest } from "@/types/capture-session-manifest";
import type {
  CaptureReadinessSnapshot,
} from "@/lib/capture/capture-readiness";
import type { JointMapPoseSnapshot } from "@/lib/capture/capture-joint-map";
import type { GameCaptureContext } from "@/lib/capture/capture-session-manifest";
import type { AnalysisCameraAngle } from "@/types/analysis";
import type { MovementId } from "@/types/movements";
import {
  useCaptureMetronome,
  type CaptureMetronomeSoundMode,
  type CaptureMetronomeSoundStatus,
} from "@/lib/capture/capture-metronome";
import { sanitizeMetronomeBpm } from "@/lib/game/metronome";
import { cn } from "@/lib/utils";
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
import { captureDebug, captureDebugError } from "@/lib/capture/capture-debug";
import {
  createSnapshotGate,
  jointMapSnapshotKey,
  readinessSnapshotKey,
} from "@/lib/capture/live-capture-throttle";

type UploadSource = "record" | "upload";

export type CaptureRhythmMeta = {
  targetBpm: number;
  metronomeStartTimestampMs: number | null;
};

export interface LiveCapturePanelProps {
  onFile: (
    file: File,
    meta: {
      source: UploadSource;
      durationMs?: number;
      rhythm?: CaptureRhythmMeta;
      manifest: CaptureSessionManifest;
    }
  ) => void;
  busy: boolean;
  targetBpm?: number | null;
  cameraAngle: AnalysisCameraAngle;
  cameraAngleLabel: string;
  movementId: MovementId;
  movementName?: string;
  exerciseType?: string;
  captureMovementToken?: string;
  gameContext?: GameCaptureContext | null;
  onUploadInstead: () => void;
  onClose: () => void;
  autoStartCamera?: boolean;
  onSoundStatusChange?: (status: CaptureMetronomeSoundStatus) => void;
  onSoundModeChange?: (mode: CaptureMetronomeSoundMode) => void;
  onCaptureTagChange?: (tag: string) => void;
  /**
   * Live form coach (adults-only beta). The parent decides: its switch and the
   * athlete's saved age band. Text cues only; nothing it sees is saved.
   */
  formCoachEnabled?: boolean;
  /**
   * Live coach engine (experimental). Only used when formCoachEnabled is true,
   * so it shares the adults-only gate. Replaces the v1 form coach's cues.
   */
  coachEngine?: { enabled: boolean; experimentalAllowed: boolean };
  /** Receives the live coach set summary when the athlete stops recording. */
  onCoachSummary?: (summary: LiveCoachSummary) => void;
}

function formatElapsed(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, "0")}`;
}

function CompactToolbarButton({
  label,
  onClick,
  active,
  warning,
  testId,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  warning?: boolean;
  testId?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      className={cn(
        "rounded-full border px-3 py-1.5 text-xs font-medium backdrop-blur-sm",
        warning
          ? "border-signal-amber/50 bg-signal-amber/10 text-signal-amber"
          : active
            ? "border-signal-red/50 bg-signal-red/10 text-white"
            : "border-white/20 bg-black/50 text-white/90"
      )}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

export function LiveCapturePanel({
  onFile,
  busy,
  targetBpm,
  cameraAngle,
  cameraAngleLabel,
  movementId,
  movementName,
  exerciseType,
  captureMovementToken,
  gameContext,
  onUploadInstead,
  onClose,
  autoStartCamera = true,
  onSoundStatusChange,
  onSoundModeChange,
  onCaptureTagChange,
  formCoachEnabled = false,
  coachEngine,
  onCoachSummary,
}: LiveCapturePanelProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const activeSessionRef = useRef<LiveCaptureSession | null>(null);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const metronomeStartWallMsRef = useRef<number | null>(null);
  const captureBpmRef = useRef<number>(sanitizeMetronomeBpm(targetBpm ?? 60));
  const autoStartRequestedRef = useRef(false);
  const poseSnapshotRef = useRef<JointMapPoseSnapshot | null>(null);
  const mountedRef = useRef(true);
  /** Increments per camera request so a late or superseded stream is released. */
  const startRequestIdRef = useRef(0);
  const startInFlightRef = useRef(false);
  /** Latest handler for an outside camera stop; reassigned each render. */
  const trackEndedRef = useRef<() => void>(() => {});
  const poseGateRef = useRef(createSnapshotGate(jointMapSnapshotKey, 1000));
  const readinessGateRef = useRef(
    createSnapshotGate<CaptureReadinessSnapshot>(readinessSnapshotKey, 2000)
  );
  const manifestRef = useRef<CaptureSessionManifest>(
    createCaptureSessionManifest({
      source: "record",
      movementId,
      movementName,
      exerciseType,
      captureMovementToken,
      cameraAngle,
      gameContext,
      targetBpm: targetBpm ?? undefined,
      rhythmEnabled: targetBpm != null,
      soundMode: "light",
      metronomeEnabled: targetBpm != null,
    })
  );
  const beatMarkersRef = useRef<number[]>([]);
  const [capture, dispatchCapture] = useReducer(
    reduceCaptureSessionState,
    initialCaptureSessionState
  );
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [readinessSnapshot, setReadinessSnapshot] = useState<CaptureReadinessSnapshot | null>(
    null
  );
  const [poseSnapshot, setPoseSnapshot] = useState<JointMapPoseSnapshot | null>(null);
  const [pendingSubmit, setPendingSubmit] = useState<{
    file: File;
    durationMs: number;
  } | null>(null);
  const [rhythmActive, setRhythmActive] = useState(false);
  const [isPulsing, setIsPulsing] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [soundSettingsOpen, setSoundSettingsOpen] = useState(false);
  const [rhythmSheetOpen, setRhythmSheetOpen] = useState(false);
  const [qualityChecklistOpen, setQualityChecklistOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const [jointMapStatus, setJointMapStatus] = useState<JointMapStatus>("idle");
  const [jointMapErrorMessage, setJointMapErrorMessage] = useState<string | null>(null);
  const [poseDetectionEnabled, setPoseDetectionEnabled] = useState(true);
  const [readinessLimited, setReadinessLimited] = useState(false);
  const [enhancementsFailed, setEnhancementsFailed] = useState(false);

  const rhythm = useCaptureMetronome(sanitizeMetronomeBpm(targetBpm ?? 60), "light");
  const setRhythmBpm = rhythm.setBpm;
  const rhythmSoundActive =
    rhythm.soundMode === "light" || rhythm.soundStatus === "on";

  useEffect(() => {
    onCaptureTagChange?.(manifestRef.current.captureTag);
  }, [onCaptureTagChange]);

  useEffect(() => {
    manifestRef.current = mergeCaptureManifest(manifestRef.current, {
      cameraAngle,
      targetBpm: captureBpmRef.current,
      soundMode: rhythm.soundMode,
      metronomeEnabled: rhythmActive,
      rhythmEnabled: targetBpm != null || captureBpmRef.current > 0,
    });
    onCaptureTagChange?.(manifestRef.current.captureTag);
  }, [cameraAngle, rhythm.soundMode, rhythmActive, targetBpm, onCaptureTagChange]);

  const isRecording = capture.phase === "recording";
  const previewActive = capture.phase === "ready" || capture.phase === "recording";
  const coachEngineOn = formCoachEnabled && coachEngine?.enabled === true;
  const formCoach = useLiveFormCoach({
    enabled:
      formCoachEnabled &&
      !coachEngineOn &&
      previewActive &&
      poseDetectionEnabled &&
      !enhancementsFailed,
    movementId,
    cameraAngle,
  });
  const [coachOutput, setCoachOutput] = useState<LiveCoachOutputSettings>(DEFAULT_LIVE_COACH_OUTPUT);
  const liveCoach = useLiveCoachEngine({
    enabled: coachEngineOn,
    cameraLive: previewActive && poseDetectionEnabled && !enhancementsFailed,
    movementId,
    cameraAngle,
    experimentalAllowed: coachEngine?.experimentalAllowed === true,
    output: coachOutput,
  });
  const pushFormCoachPose = coachEngineOn ? liveCoach.push : formCoach.push;
  const finishLiveCoach = liveCoach.finish;

  const qualityResult = computeCaptureQualityScore({
    readinessSnapshot,
    jointMapSnapshot: poseSnapshot,
    cameraAngle,
    durationMs: isRecording ? elapsedMs : undefined,
    isRecording,
  });

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    captureBpmRef.current = sanitizeMetronomeBpm(targetBpm ?? captureBpmRef.current);
    if (targetBpm != null) {
      setRhythmBpm(sanitizeMetronomeBpm(targetBpm));
    }
    // Depend on the stable setter, not the hook result object (a new object
    // every render), so the metronome is not rebuilt on every render.
  }, [targetBpm, setRhythmBpm]);

  useEffect(() => {
    onSoundStatusChange?.(rhythm.soundStatus);
  }, [rhythm.soundStatus, onSoundStatusChange]);

  useEffect(() => {
    onSoundModeChange?.(rhythm.soundMode);
  }, [rhythm.soundMode, onSoundModeChange]);

  useEffect(() => {
    if (
      (capture.phase === "ready" || capture.phase === "recording") &&
      videoRef.current
    ) {
      const video = videoRef.current;
      if (video.srcObject !== capture.session.stream) {
        video.srcObject = capture.session.stream;
        void video.play().catch((error) => {
          captureDebugError("video_play_failed", error);
        });
        captureDebug("stream_started");
      }
      activeSessionRef.current = capture.session;
      // The OS can end the camera track (another app takes it, the tab is
      // backgrounded on iOS, a USB camera is unplugged). Our own release()
      // does not fire "ended", so this only catches outside stops.
      const tracks = capture.session.stream.getVideoTracks();
      const onEnded = () => trackEndedRef.current();
      tracks.forEach((t) => t.addEventListener("ended", onEnded));
      return () => {
        tracks.forEach((t) => t.removeEventListener("ended", onEnded));
      };
    }
    activeSessionRef.current = null;
    if (videoRef.current && capture.phase === "idle") {
      videoRef.current.srcObject = null;
    }
  }, [capture]);

  useEffect(() => {
    if (!isRecording || capture.phase !== "recording") {
      setElapsedMs(0);
      return;
    }
    const startedAt = capture.startedAtMs;
    const tick = () => setElapsedMs(Math.max(Date.now() - startedAt, 0));
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [isRecording, capture]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Invalidate any camera request still waiting on permission.
      startRequestIdRef.current += 1;
      if (countdownTimerRef.current) {
        clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      if (activeSessionRef.current) {
        activeSessionRef.current.release();
        activeSessionRef.current = null;
      }
      rhythm.reset();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cleanup on unmount only
  }, []);

  useEffect(() => {
    setRhythmActive(isRecording && rhythm.status === "running");
  }, [isRecording, rhythm.status]);

  useEffect(() => {
    setIsPulsing(rhythm.isPulsing);
  }, [rhythm.isPulsing]);

  useEffect(() => {
    metronomeStartWallMsRef.current = rhythm.metronomeStartWallMs;
  }, [rhythm.metronomeStartWallMs]);

  useEffect(() => {
    if (!isRecording) {
      try {
        rhythm.stop();
      } catch (error) {
        captureDebugError("metronome_stop_failed", error);
      }
      return;
    }
    try {
      rhythm.start();
    } catch (error) {
      captureDebugError("metronome_start_failed", error);
    }
    return () => {
      try {
        rhythm.stop();
      } catch (error) {
        captureDebugError("metronome_stop_failed", error);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- start/stop tied to recording phase
  }, [isRecording]);

  useEffect(() => {
    if (!autoStartCamera || autoStartRequestedRef.current || busy) return;
    if (capture.phase !== "idle") return;
    autoStartRequestedRef.current = true;
    void handleStart();
  }, [autoStartCamera, busy, capture.phase]);

  async function handleStart() {
    if (startInFlightRef.current) return;
    if (capture.phase === "ready" || capture.phase === "recording") return;
    startInFlightRef.current = true;
    const requestId = ++startRequestIdRef.current;
    poseGateRef.current.reset();
    readinessGateRef.current.reset();
    setCaptureError(null);
    setEnhancementsFailed(false);
    setJointMapStatus("idle");
    setJointMapErrorMessage(null);
    setPoseDetectionEnabled(true);
    setReadinessLimited(false);
    dispatchCapture({ type: "request" });
    try {
      const session = await requestLiveCaptureSession();
      if (!mountedRef.current || requestId !== startRequestIdRef.current) {
        // Panel closed (or a newer request started) while the permission
        // prompt was open: turn the camera straight back off.
        session.release();
        captureDebug("camera_stream_released_stale");
        return;
      }
      captureDebug("camera_permission_granted");
      // Track immediately so unmount before the next effect still releases it.
      activeSessionRef.current = session;
      dispatchCapture({ type: "ready", session });
    } catch (err) {
      if (!mountedRef.current || requestId !== startRequestIdRef.current) return;
      const code = (err as { code?: LiveCaptureErrorCode }).code ?? "camera_unavailable";
      captureDebugError("camera_start_failed", err, { code });
      setCaptureError(getLiveCaptureErrorMessage(code as LiveCaptureErrorCode));
      dispatchCapture({ type: "reset" });
    } finally {
      if (requestId === startRequestIdRef.current) {
        startInFlightRef.current = false;
      }
    }
  }

  function handleRecord() {
    if (capture.phase !== "ready") return;
    setRhythmSheetOpen(false);
    setSoundSettingsOpen(false);
    setQualityChecklistOpen(false);
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
    }

    const session = capture.session;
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
        if (!mountedRef.current || activeSessionRef.current !== session) return;
        try {
          session.start();
        } catch (err) {
          const code = (err as { code?: LiveCaptureErrorCode }).code ?? "record_failed";
          captureDebugError("recorder_start_failed", err, { code });
          session.release();
          activeSessionRef.current = null;
          setCaptureError(getLiveCaptureErrorMessage(code as LiveCaptureErrorCode));
          dispatchCapture({ type: "reset" });
          return;
        }
        captureDebug("recorder_started");
        dispatchCapture({ type: "start_recording", atMs: Date.now() });
        return;
      }
      setCountdown(remaining);
    }, 750);
  }

  function submitRecordedFile(
    file: File,
    durationMs: number,
    submittedAnyway = false
  ) {
    const manifest = finalizeManifestForSubmit(manifestRef.current, {
      durationMs,
      beatMarkers: beatMarkersRef.current,
      metronomeStartTimestampMs: metronomeStartWallMsRef.current,
      readinessSnapshot,
      jointMapSnapshot: poseSnapshotRef.current,
      submittedAnyway,
      mimeType: file.type || undefined,
      fileExtension: file.name.includes(".")
        ? file.name.split(".").pop()?.toLowerCase()
        : undefined,
      jointMapAvailable:
        poseDetectionEnabled &&
        jointMapStatus === "active" &&
        !enhancementsFailed,
      readinessLimited: readinessLimited || enhancementsFailed,
    });
    captureDebug("manifest_created", {
      captureTag: manifest.captureTag,
      jointMapAvailable: poseDetectionEnabled && jointMapStatus === "active",
      readinessLimited,
    });
    onFile(file, {
      source: "record",
      durationMs,
      rhythm: {
        targetBpm: captureBpmRef.current,
        metronomeStartTimestampMs: metronomeStartWallMsRef.current,
      },
      manifest,
    });
  }

  async function handleStop() {
    if (capture.phase !== "recording") return;
    const session = capture.session;
    const startedAtMs = capture.startedAtMs;
    if (coachEngineOn) {
      const summary = finishLiveCoach();
      if (summary) onCoachSummary?.(summary);
    }
    dispatchCapture({ type: "stop" });
    try {
      const file = await session.stop();
      const durationMs = Math.max(Date.now() - startedAtMs, 0);
      const pose = poseSnapshotRef.current;
      const poorPose =
        pose != null &&
        pose.landmarks != null &&
        !pose.fullBodyVisible &&
        pose.visibleJointCount < 6;
      const shouldConfirm =
        poorPose ||
        hasMajorQualityIssues(readinessSnapshot) ||
        shouldWarnBeforeSubmit(qualityResult.score) ||
        (readinessSnapshot != null &&
          (readinessSnapshot.overall === "bad" ||
            (readinessSnapshot.overall === "warning" &&
              readinessSnapshot.poorReasons.length >= 2)));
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

  trackEndedRef.current = () => {
    captureDebug("camera_track_ended", { phase: capture.phase });
    if (capture.phase === "recording") {
      // Keep whatever was recorded; stop() copes with an already-stopped recorder.
      void handleStop();
      return;
    }
    if (capture.phase === "ready") {
      if (countdownTimerRef.current) {
        clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      setCountdown(null);
      capture.session.release();
      activeSessionRef.current = null;
      setCaptureError("The camera turned off. Retry the camera or upload a video file.");
      dispatchCapture({ type: "reset" });
    }
  };

  function handleCancel() {
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdown(null);
    setPendingSubmit(null);
    setReadinessSnapshot(null);
    setSoundSettingsOpen(false);
    setRhythmSheetOpen(false);
    setQualityChecklistOpen(false);
    metronomeStartWallMsRef.current = null;
    rhythm.stop();
    // Drop any camera request still waiting on permission.
    startRequestIdRef.current += 1;
    startInFlightRef.current = false;
    if (capture.phase === "ready" || capture.phase === "recording") {
      capture.session.release();
    }
    activeSessionRef.current?.release();
    activeSessionRef.current = null;
    dispatchCapture({ type: "reset" });
    setCaptureError(null);
    onClose();
  }

  const handlePoseChange = useCallback((snapshot: JointMapPoseSnapshot) => {
    poseSnapshotRef.current = snapshot;
    pushFormCoachPose(snapshot.landmarks);
    // The ref always holds the latest frame; React state only when the
    // visible summary changes (or once a second), not on every tick.
    if (poseGateRef.current.shouldPublish(snapshot, Date.now())) {
      setPoseSnapshot(snapshot);
    }
  }, [pushFormCoachPose]);

  const handleReadinessSnapshotChange = useCallback(
    (snapshot: CaptureReadinessSnapshot) => {
      if (readinessGateRef.current.shouldPublish(snapshot, Date.now())) {
        setReadinessSnapshot(snapshot);
      }
    },
    []
  );

  const handleJointMapStatusChange = useCallback(
    (status: JointMapStatus, errorMessage?: string | null) => {
      setJointMapStatus(status);
      setJointMapErrorMessage(errorMessage ?? null);
      setPoseDetectionEnabled(status === "active" || status === "loading");
      captureDebug("joint_map_status", { status });
    },
    []
  );

  const handleReadinessFailed = useCallback((limited: boolean) => {
    setReadinessLimited(limited);
  }, []);

  const handleEnhancementFailed = useCallback((error: Error) => {
    captureDebugError("enhancement_render_failed", error);
    setEnhancementsFailed(true);
    setPoseDetectionEnabled(false);
    setReadinessLimited(true);
  }, []);

  const soundLabel = compactSoundStatusLabel(rhythm.soundMode, rhythm.soundStatus);
  const qualityWarning =
    readinessSnapshot != null &&
    readinessSnapshot.indicators.some((i) => i.status === "bad" || i.status === "warning");
  const cameraFailed = captureError != null && capture.phase === "idle";
  const jointMapUnavailable =
    jointMapStatus === "unavailable" ||
    jointMapStatus === "error" ||
    enhancementsFailed;

  return (
    <div className="relative min-h-0 flex-1">
      <CaptureRhythmSheet
        open={rhythmSheetOpen && !isRecording}
        onClose={() => setRhythmSheetOpen(false)}
        rhythm={rhythm}
        targetBpm={targetBpm}
        disabled={busy || isRecording}
        onBpmChange={(bpm) => {
          captureBpmRef.current = bpm;
        }}
        onMetronomeStartWallMs={(ms) => {
          metronomeStartWallMsRef.current = ms;
        }}
      />

      <CaptureSoundSettingsSheet
        open={soundSettingsOpen && !isRecording}
        onClose={() => setSoundSettingsOpen(false)}
        rhythm={rhythm}
        disabled={busy || isRecording}
      />

      <CaptureQualityChecklist
        open={qualityChecklistOpen}
        onClose={() => setQualityChecklistOpen(false)}
        snapshot={readinessSnapshot}
        captureQualityScore={qualityResult.score}
        qualityBandLabel={captureQualityBandLabel(qualityResult.band)}
        warnings={qualityResult.warnings}
        variant={isDesktop ? "drawer" : "sheet"}
      />

      {pendingSubmit ? (
        <div
          className={cn(
            "absolute inset-x-4 z-30",
            "bottom-[max(1rem,env(safe-area-inset-bottom))]"
          )}
        >
          <CaptureReadinessConfirm
            snapshot={readinessSnapshot}
            poseSnapshot={poseSnapshot}
            qualityWarnings={qualityResult.warnings}
            captureQualityScore={qualityResult.score}
            onReRecord={() => {
              setPendingSubmit(null);
              dispatchCapture({ type: "reset" });
              autoStartRequestedRef.current = false;
              void handleStart();
            }}
            onSubmitAnyway={() => {
              const pending = pendingSubmit;
              setPendingSubmit(null);
              if (pending) submitRecordedFile(pending.file, pending.durationMs, true);
            }}
            onUploadInstead={() => {
              setPendingSubmit(null);
              dispatchCapture({ type: "reset" });
              onUploadInstead();
              onClose();
            }}
          />
        </div>
      ) : null}

      {captureError && !cameraFailed ? (
        <div className="absolute inset-x-4 top-[calc(max(4.5rem,env(safe-area-inset-top))+3rem)] z-30">
          <FeedbackBanner tone="error" role="alert">
            <p className="font-medium">{captureError}</p>
          </FeedbackBanner>
        </div>
      ) : null}

      {cameraFailed ? (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-black/90 px-6 text-center">
          <p className="text-sm font-medium text-white" data-testid="capture-camera-unavailable">
            Camera unavailable. Upload a video instead.
          </p>
          {captureError ? (
            <p className="text-xs text-white/70">{captureError}</p>
          ) : null}
          <div className="flex w-full max-w-sm flex-col gap-2">
            <Button
              variant="primary"
              size="lg"
              fullWidth
              disabled={busy}
              data-testid="capture-retry-camera"
              onClick={() => void handleStart()}
            >
              Retry camera
            </Button>
            <Button
              variant="secondary"
              size="lg"
              fullWidth
              disabled={busy}
              data-testid="capture-upload-fallback"
              onClick={() => {
                handleCancel();
                onUploadInstead();
              }}
            >
              Upload video
            </Button>
            <Button variant="ghost" size="lg" className="text-white" onClick={handleCancel}>
              Close
            </Button>
          </div>
        </div>
      ) : null}

      {previewActive ? (
        <div className="absolute inset-0">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="h-full w-full object-cover"
            onLoadedMetadata={() => {
              captureDebug("video_metadata_loaded", {
                width: videoRef.current?.videoWidth,
                height: videoRef.current?.videoHeight,
              });
            }}
          />
          <CaptureEnhancementsBoundary
            onEnhancementFailed={handleEnhancementFailed}
            fallback={null}
          >
            {!enhancementsFailed ? (
              <>
                <CaptureJointMapOverlay
                  videoRef={videoRef}
                  enabled={previewActive && poseDetectionEnabled}
                  onPoseChange={handlePoseChange}
                  onStatusChange={handleJointMapStatusChange}
                />
                <CaptureReadinessOverlay
                  videoRef={videoRef}
                  cameraAngle={cameraAngle}
                  isRecording={isRecording}
                  rhythmEnabled
                  rhythmActive={rhythmActive}
                  rhythmSoundActive={rhythmSoundActive}
                  poseSnapshot={poseSnapshot}
                  showPills={false}
                  onSnapshotChange={handleReadinessSnapshotChange}
                  onReadinessFailed={handleReadinessFailed}
                />
                {formCoachEnabled && !coachEngineOn ? <LiveFormCoachOverlay state={formCoach.state} /> : null}
                {coachEngineOn ? (
                  <LiveCoachEngineOverlay state={liveCoach.state} silent={coachOutput.silent} />
                ) : null}
              </>
            ) : null}
          </CaptureEnhancementsBoundary>
          {jointMapUnavailable && jointMapErrorMessage ? (
            <p
              className="pointer-events-none absolute inset-x-4 top-[calc(max(4.5rem,env(safe-area-inset-top))+1rem)] z-[6] rounded-sm bg-black/70 px-3 py-2 text-center text-xs text-white/90 backdrop-blur-sm"
              data-testid="capture-joint-map-unavailable-panel"
              role="status"
            >
              {jointMapErrorMessage}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="absolute inset-0 flex items-center justify-center bg-black">
          {capture.phase === "requesting" ? (
            <p className="text-sm text-white/80">Requesting camera…</p>
          ) : capture.phase === "idle" ? (
            <Button variant="primary" size="lg" disabled={busy} onClick={() => void handleStart()}>
              Open Camera
            </Button>
          ) : null}
        </div>
      )}

      {countdown != null ? (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <p className="font-mono text-6xl font-bold text-white drop-shadow-lg">{countdown}</p>
        </div>
      ) : null}

      {isRecording ? (
        <div
          className={cn(
            "pointer-events-none absolute left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1",
            "top-[max(4.5rem,env(safe-area-inset-top))]"
          )}
        >
          <div className="flex items-center gap-2">
            <span
              aria-hidden
              className={cn(
                "h-3 w-3 rounded-full bg-signal-red transition-all duration-75",
                isPulsing ? "scale-125 opacity-100" : "opacity-70"
              )}
            />
            <span className="font-mono text-sm tabular-nums text-white drop-shadow">
              {formatElapsed(elapsedMs)} · {captureBpmRef.current} BPM
            </span>
            <span className="text-[10px] text-white/70">{soundLabel}</span>
          </div>
          <CaptureQualityWarningBadge snapshot={readinessSnapshot} />
        </div>
      ) : null}

      <div
        className={cn(
          "absolute inset-x-0 bottom-0 z-20 flex flex-col gap-2 px-4",
          "pb-[max(1rem,env(safe-area-inset-bottom))] pt-4",
          "bg-gradient-to-t from-black/85 via-black/50 to-transparent"
        )}
      >
        {previewActive && !isRecording ? (
          <div className="flex flex-wrap items-center gap-2">
            <CompactToolbarButton
              label="Rhythm"
              testId="capture-rhythm-button"
              onClick={() => {
                setSoundSettingsOpen(false);
                setQualityChecklistOpen(false);
                setRhythmSheetOpen(true);
              }}
            />
            <CompactToolbarButton
              label="Sound"
              testId="capture-sound-button"
              warning={rhythm.soundStatus === "blocked"}
              onClick={() => {
                setRhythmSheetOpen(false);
                setQualityChecklistOpen(false);
                setSoundSettingsOpen(true);
              }}
            />
            <CompactToolbarButton
              label="Quality"
              testId="capture-quality-button"
              warning={qualityWarning}
              active={qualityChecklistOpen}
              onClick={() => {
                setRhythmSheetOpen(false);
                setSoundSettingsOpen(false);
                setQualityChecklistOpen((open) => !open);
              }}
            />
            <span className="text-[10px] text-white/60">{soundLabel}</span>
          </div>
        ) : null}

        {coachEngineOn &&
        liveCoach.state?.availability.available &&
        (capture.phase === "ready" || capture.phase === "recording") ? (
          <LiveCoachOutputControls
            value={coachOutput}
            onChange={setCoachOutput}
            supports={liveCoach.supports}
          />
        ) : null}

        {capture.phase === "ready" && (
          <div className="flex gap-2">
            <Button
              variant="primary"
              size="lg"
              fullWidth
              disabled={countdown != null}
              onClick={handleRecord}
              data-testid="capture-record-button"
            >
              {countdown != null ? `Starting in ${countdown}…` : "Start Recording"}
            </Button>
            <Button variant="ghost" size="lg" className="text-white" onClick={handleCancel}>
              Cancel
            </Button>
          </div>
        )}

        {capture.phase === "recording" && (
          <div className="flex gap-2">
            <Button
              variant="primary"
              size="lg"
              fullWidth
              onClick={() => void handleStop()}
              data-testid="capture-stop-button"
            >
              <span className="mr-2 inline-block h-2 w-2 animate-pulse rounded-full bg-signal-red" />
              Stop &amp; Grade
            </Button>
            <Button variant="ghost" size="lg" className="text-white" onClick={handleCancel}>
              Cancel
            </Button>
          </div>
        )}

        {(capture.phase === "ready" || capture.phase === "recording" || capture.phase === "idle") ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            fullWidth
            disabled={busy}
            data-testid="capture-upload-instead"
            onClick={() => {
              handleCancel();
              onUploadInstead();
            }}
          >
            Upload instead
          </Button>
        ) : null}

        {capture.phase === "stopped" ? (
          <Button variant="secondary" size="lg" fullWidth disabled>
            Submitting…
          </Button>
        ) : null}

        <p className="text-center text-[10px] text-white/50">
          {cameraAngleLabel} · Post-record grading · not real-time AI scoring
        </p>
      </div>
    </div>
  );
}
