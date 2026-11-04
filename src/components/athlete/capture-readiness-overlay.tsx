"use client";

import { useEffect, useRef, useState } from "react";
import type { JointMapPoseSnapshot } from "@/lib/capture/capture-joint-map";
import type { AnalysisCameraAngle } from "@/types/analysis";
import {
  assessCaptureReadiness,
  estimateMotionFromImageData,
  estimateStabilityFromMotion,
  sampleVideoFrame,
  type CaptureReadinessSnapshot,
  type ReadinessIndicator,
  type ReadinessStatus,
} from "@/lib/capture/capture-readiness";
import { captureDebugError } from "@/lib/capture/capture-debug";
import { cn } from "@/lib/utils";

export const READINESS_LIMITED_MSG =
  "Setup checklist limited — record or upload still works.";

const STATUS_STYLES: Record<ReadinessStatus, string> = {
  good: "border-signal-green/40 bg-signal-green/10 text-signal-green",
  warning: "border-signal-amber/40 bg-signal-amber/10 text-signal-amber",
  bad: "border-signal-red/40 bg-signal-red/10 text-signal-red",
  checking: "border-edge/60 bg-depth/50 text-fg-muted",
};

const STATUS_DOT: Record<ReadinessStatus, string> = {
  good: "bg-signal-green",
  warning: "bg-signal-amber",
  bad: "bg-signal-red",
  checking: "bg-fg-muted animate-pulse",
};

function IndicatorPill({ indicator, compact }: { indicator: ReadinessIndicator; compact?: boolean }) {
  return (
    <div
      className={cn(
        "flex items-center gap-1.5 rounded-full border px-2 py-1",
        STATUS_STYLES[indicator.status],
        compact ? "text-[10px]" : "text-xs"
      )}
      title={indicator.helperText}
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", STATUS_DOT[indicator.status])} />
      <span className="truncate font-medium">{indicator.label}</span>
    </div>
  );
}

export interface CaptureReadinessOverlayProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  cameraAngle: AnalysisCameraAngle;
  isRecording: boolean;
  rhythmEnabled?: boolean;
  rhythmActive?: boolean;
  rhythmSoundActive?: boolean;
  poseSnapshot?: JointMapPoseSnapshot | null;
  compact?: boolean;
  /** When false, pills are hidden — use quality checklist panel instead. */
  showPills?: boolean;
  className?: string;
  onSnapshotChange?: (snapshot: CaptureReadinessSnapshot) => void;
  onReadinessFailed?: (limited: boolean) => void;
}

/**
 * Live setup-readiness overlay for camera preview.
 * Preflight guidance only — not real-time AI grading.
 */
export function CaptureReadinessOverlay({
  videoRef,
  cameraAngle,
  isRecording,
  rhythmEnabled = false,
  rhythmActive = false,
  rhythmSoundActive = false,
  poseSnapshot = null,
  compact = false,
  showPills = true,
  className,
  onSnapshotChange,
  onReadinessFailed,
}: CaptureReadinessOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevFrameRef = useRef<ImageData | null>(null);
  const [snapshot, setSnapshot] = useState<CaptureReadinessSnapshot | null>(null);
  const [readinessLimited, setReadinessLimited] = useState(false);
  const onSnapshotChangeRef = useRef(onSnapshotChange);
  const onReadinessFailedRef = useRef(onReadinessFailed);
  const poseSnapshotRef = useRef(poseSnapshot);

  useEffect(() => {
    onSnapshotChangeRef.current = onSnapshotChange;
  }, [onSnapshotChange]);

  useEffect(() => {
    onReadinessFailedRef.current = onReadinessFailed;
  }, [onReadinessFailed]);

  useEffect(() => {
    poseSnapshotRef.current = poseSnapshot;
  }, [poseSnapshot]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!canvasRef.current) {
      canvasRef.current = document.createElement("canvas");
    }
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let rafId = 0;
    let intervalId: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    let consecutiveErrors = 0;

    const markLimited = () => {
      if (readinessLimited) return;
      setReadinessLimited(true);
      onReadinessFailedRef.current?.(true);
    };

    const tick = () => {
      if (cancelled) return;
      try {
        const canvas = canvasRef.current;
        if (!canvas) return;
        if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
          return;
        }

        const sample = sampleVideoFrame(video, canvas);
        if (!sample) return;

        let motionLevel: number | null = null;
        if (prevFrameRef.current) {
          motionLevel = estimateMotionFromImageData(prevFrameRef.current, sample.imageData);
        }
        prevFrameRef.current = sample.imageData;

        const stability =
          motionLevel != null ? estimateStabilityFromMotion(motionLevel) : null;

        const next = assessCaptureReadiness({
          cameraAngle,
          isRecording,
          brightness: sample.brightness,
          motionLevel,
          stability,
          rhythmEnabled,
          rhythmActive,
          rhythmSoundActive,
          videoReady: true,
          poseSnapshot: poseSnapshotRef.current,
        });

        consecutiveErrors = 0;
        setSnapshot(next);
        onSnapshotChangeRef.current?.(next);
      } catch (error) {
        consecutiveErrors += 1;
        captureDebugError("readiness_tick_failed", error);
        if (consecutiveErrors >= 3) {
          markLimited();
        }
      }
    };

    intervalId = setInterval(() => {
      rafId = requestAnimationFrame(tick);
    }, isRecording ? 200 : 400);

    return () => {
      cancelled = true;
      if (intervalId) clearInterval(intervalId);
      if (rafId) cancelAnimationFrame(rafId);
      prevFrameRef.current = null;
    };
  }, [
    videoRef,
    cameraAngle,
    isRecording,
    rhythmEnabled,
    rhythmActive,
    rhythmSoundActive,
    readinessLimited,
  ]);

  if (!snapshot || !showPills) {
    if (readinessLimited) {
      return (
        <p
          className="pointer-events-none absolute inset-x-4 top-[calc(max(4.5rem,env(safe-area-inset-top))+3.5rem)] z-[6] rounded-sm bg-black/70 px-3 py-2 text-center text-xs text-white/80 backdrop-blur-sm"
          data-testid="capture-readiness-limited"
          role="status"
        >
          {READINESS_LIMITED_MSG}
        </p>
      );
    }
    return null;
  }

  const visibleIndicators = compact
    ? snapshot.indicators.filter((i) => i.status !== "good")
    : snapshot.indicators;

  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col gap-2 p-2 sm:p-3",
        className
      )}
      aria-label="Setup check"
      role="status"
    >
      {!compact ? (
        <p className="w-fit rounded-sm bg-depth/80 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-muted backdrop-blur-sm">
          Setup check
        </p>
      ) : null}
      <div
        className={cn(
          "flex flex-wrap gap-1.5",
          compact ? "max-h-16 overflow-hidden" : ""
        )}
      >
        {(compact && visibleIndicators.length === 0
          ? snapshot.indicators.slice(0, 3)
          : visibleIndicators
        ).map((indicator) => (
          <IndicatorPill key={indicator.id} indicator={indicator} compact={compact} />
        ))}
      </div>
      {!compact && snapshot.overall === "warning" && snapshot.poorReasons[0] ? (
        <p className="max-w-[90%] rounded-sm bg-depth/85 px-2 py-1 text-xs text-fg-subtle backdrop-blur-sm">
          {snapshot.poorReasons[0]}
        </p>
      ) : null}
    </div>
  );
}

export interface CaptureReadinessConfirmProps {
  snapshot: CaptureReadinessSnapshot | null;
  poseSnapshot?: JointMapPoseSnapshot | null;
  qualityWarnings?: string[];
  captureQualityScore?: number | null;
  onReRecord: () => void;
  onSubmitAnyway: () => void;
  onUploadInstead: () => void;
  /** Dismiss without starting another capture. Defaults to re-record. */
  onDismiss?: () => void;
  reRecordLabel?: string;
  showUploadInstead?: boolean;
  submitDisabled?: boolean;
}

/** Shown after stop when setup quality was poor. */
export function CaptureReadinessConfirm({
  snapshot,
  poseSnapshot,
  qualityWarnings = [],
  captureQualityScore,
  onReRecord,
  onSubmitAnyway,
  onUploadInstead,
  onDismiss,
  reRecordLabel = "Re-record",
  showUploadInstead = true,
  submitDisabled = false,
}: CaptureReadinessConfirmProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const poorPose =
    poseSnapshot != null &&
    poseSnapshot.landmarks != null &&
    !poseSnapshot.fullBodyVisible;
  const reasons =
    qualityWarnings.length > 0
      ? qualityWarnings
      : snapshot?.poorReasons?.slice(0, 3) ?? [];
  const reason = poorPose
    ? "Vanta may not grade this well because your body was only partially detected."
    : reasons.join(" ") ||
      "setup quality looked weak for reliable grading";

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="rounded-sm border border-signal-amber/30 bg-signal-amber/5 p-4 outline-none"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="readiness-confirm-title"
      aria-describedby="readiness-confirm-detail"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || submitDisabled) return;
        event.preventDefault();
        (onDismiss ?? onReRecord)();
      }}
    >
      <p id="readiness-confirm-title" className="text-sm font-medium text-fg">
        This clip may not grade accurately because {reason}
      </p>
      <p id="readiness-confirm-detail" className="mt-1 text-xs text-fg-subtle">
        {captureQualityScore != null
          ? `Capture quality score: ${captureQualityScore}/100 (not your movement grade). `
          : ""}
        {reRecordLabel === "Re-record"
          ? "Submit anyway or re-record?"
          : "Submit anyway or choose another clip."}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-sm border border-edge bg-depth px-3 py-2 text-xs font-medium text-fg hover:border-edge-strong"
          onClick={onReRecord}
          disabled={submitDisabled}
        >
          {reRecordLabel}
        </button>
        <button
          type="button"
          className="rounded-sm border border-signal-red/40 bg-signal-red/10 px-3 py-2 text-xs font-medium text-fg hover:bg-signal-red/20"
          onClick={onSubmitAnyway}
          disabled={submitDisabled}
        >
          Submit anyway
        </button>
        {showUploadInstead ? (
          <button
            type="button"
            className="rounded-sm border border-edge px-3 py-2 text-xs font-medium text-fg-muted hover:text-fg"
            onClick={onUploadInstead}
            disabled={submitDisabled}
          >
            Upload instead
          </button>
        ) : null}
      </div>
    </div>
  );
}
