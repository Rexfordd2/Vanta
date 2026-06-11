"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FeedbackBanner } from "@/components/ui/feedback-banner";
import { CaptureRhythmPanel } from "@/components/athlete/capture-rhythm-panel";
import {
  CaptureReadinessConfirm,
  CaptureReadinessOverlay,
} from "@/components/athlete/capture-readiness-overlay";
import type { CaptureReadinessSnapshot } from "@/lib/capture/capture-readiness";
import type { CaptureMetronomeSoundStatus } from "@/lib/capture/capture-metronome";
import { sanitizeMetronomeBpm } from "@/lib/game/metronome";
import type { AnalysisCameraAngle } from "@/types/analysis";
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

type UploadSource = "record" | "upload";

export type CaptureRhythmMeta = {
  targetBpm: number;
  metronomeStartTimestampMs: number | null;
};

export interface LiveCapturePanelProps {
  onFile: (
    file: File,
    meta: { source: UploadSource; durationMs?: number; rhythm?: CaptureRhythmMeta }
  ) => void;
  busy: boolean;
  targetBpm?: number | null;
  cameraAngle: AnalysisCameraAngle;
  cameraAngleLabel: string;
  onUploadInstead: () => void;
  onClose: () => void;
  /** Auto-request camera when panel mounts (full-screen mode). */
  autoStartCamera?: boolean;
  onSoundStatusChange?: (status: CaptureMetronomeSoundStatus) => void;
}

function formatElapsed(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, "0")}`;
}

export function LiveCapturePanel({
  onFile,
  busy,
  targetBpm,
  cameraAngle,
  cameraAngleLabel,
  onUploadInstead,
  onClose,
  autoStartCamera = true,
  onSoundStatusChange,
}: LiveCapturePanelProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const activeSessionRef = useRef<LiveCaptureSession | null>(null);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const metronomeStartWallMsRef = useRef<number | null>(null);
  const captureBpmRef = useRef<number>(sanitizeMetronomeBpm(targetBpm ?? 60));
  const autoStartRequestedRef = useRef(false);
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
  const [isPulsing, setIsPulsing] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);

  const isRecording = capture.phase === "recording";
  const previewActive = capture.phase === "ready" || capture.phase === "recording";

  useEffect(() => {
    captureBpmRef.current = sanitizeMetronomeBpm(targetBpm ?? captureBpmRef.current);
  }, [targetBpm]);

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
    return () => {
      if (countdownTimerRef.current) {
        clearInterval(countdownTimerRef.current);
      }
      if (activeSessionRef.current) {
        activeSessionRef.current.release();
      }
    };
  }, []);

  useEffect(() => {
    if (!autoStartCamera || autoStartRequestedRef.current || busy) return;
    if (capture.phase !== "idle") return;
    autoStartRequestedRef.current = true;
    void handleStart();
  }, [autoStartCamera, busy, capture.phase]);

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
    onClose();
  }

  return (
    <div className="relative min-h-0 flex-1">
      <div
        className={cn(
          "absolute inset-x-4 z-20",
          isRecording
            ? "top-[max(5.5rem,env(safe-area-inset-top))] max-w-xs"
            : "top-[max(4.5rem,env(safe-area-inset-top))] max-w-sm"
        )}
      >
        <CaptureRhythmPanel
          targetBpm={targetBpm}
          disabled={busy || capture.phase === "requesting"}
          autoStart={isRecording}
          rhythmEnabled
          variant="compact"
          onRhythmActiveChange={setRhythmActive}
          onPulsingChange={setIsPulsing}
          onSoundStatusChange={onSoundStatusChange}
          onBpmChange={(bpm) => {
            captureBpmRef.current = bpm;
          }}
          onMetronomeStartWallMs={(ms) => {
            metronomeStartWallMsRef.current = ms;
          }}
        />
      </div>

      {pendingSubmit && readinessSnapshot ? (
        <div
          className={cn(
            "absolute inset-x-4 z-30",
            "bottom-[max(1rem,env(safe-area-inset-bottom))]"
          )}
        >
          <CaptureReadinessConfirm
            snapshot={readinessSnapshot}
            onReRecord={() => {
              setPendingSubmit(null);
              dispatchCapture({ type: "reset" });
              autoStartRequestedRef.current = false;
              void handleStart();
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
              onClose();
            }}
          />
        </div>
      ) : null}

      {captureError ? (
        <div className="absolute inset-x-4 top-[calc(max(4.5rem,env(safe-area-inset-top))+3rem)] z-30">
          <FeedbackBanner tone="error" role="alert">
            <p className="font-medium">{captureError}</p>
          </FeedbackBanner>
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
          />
          <CaptureReadinessOverlay
            videoRef={videoRef}
            cameraAngle={cameraAngle}
            isRecording={isRecording}
            rhythmEnabled
            rhythmActive={rhythmActive}
            compact={isRecording}
            onSnapshotChange={setReadinessSnapshot}
            className="pt-[max(4.5rem,env(safe-area-inset-top))]"
          />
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
            "pointer-events-none absolute left-1/2 z-20 flex -translate-x-1/2 items-center gap-2",
            "top-[max(4.5rem,env(safe-area-inset-top))]"
          )}
        >
          <span
            aria-hidden
            className={cn(
              "h-3 w-3 rounded-full bg-signal-red",
              isPulsing ? "scale-125 opacity-100" : "opacity-70"
            )}
          />
          <span className="font-mono text-sm tabular-nums text-white drop-shadow">
            {formatElapsed(elapsedMs)}
          </span>
        </div>
      ) : null}

      <div
        className={cn(
          "absolute inset-x-0 bottom-0 z-20 flex flex-col gap-2 px-4",
          "pb-[max(1rem,env(safe-area-inset-bottom))] pt-4",
          "bg-gradient-to-t from-black/85 via-black/50 to-transparent"
        )}
      >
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
            <Button variant="ghost" size="lg" className="text-white" onClick={handleCancel}>
              Cancel
            </Button>
          </div>
        )}

        {capture.phase === "recording" && (
          <div className="flex gap-2">
            <Button variant="primary" size="lg" fullWidth onClick={() => void handleStop()}>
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
