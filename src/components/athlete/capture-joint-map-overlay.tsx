import { useEffect, useRef, useState } from "react";
import { registerTrackingLoop } from "@/lib/capture/movement-diagnostics";
import {
  disposeVideoPoseLandmarker,
  getPoseLandmarker,
  nextVideoTimestampMs,
} from "@/lib/capture/pose-landmarker-client";
import {
  assessJointMapPose,
  drawJointMapOnCanvas,
  mapBlazePoseLandmarks,
  type JointMapPoseSnapshot,
} from "@/lib/capture/capture-joint-map";
import { captureDebug, captureDebugError } from "@/lib/capture/capture-debug";
import { cn } from "@/lib/utils";

export type JointMapStatus = "idle" | "loading" | "active" | "unavailable" | "error";

export interface CaptureJointMapOverlayProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  enabled?: boolean;
  className?: string;
  onPoseChange?: (snapshot: JointMapPoseSnapshot) => void;
  onStatusChange?: (status: JointMapStatus, errorMessage?: string | null) => void;
}

const JOINT_MAP_UNAVAILABLE_MSG =
  "Joint map unavailable — video capture still works.";

function isMobileCaptureDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent);
}

function poseIntervalMs(): number {
  return isMobileCaptureDevice() ? 250 : 120;
}

function waitForVideoDimensions(
  video: HTMLVideoElement,
  signal: AbortSignal
): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(null);
      return;
    }

    const ready = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        cleanup();
        resolve({ width: video.videoWidth, height: video.videoHeight });
      }
    };

    const onAbort = () => {
      cleanup();
      resolve(null);
    };

    const cleanup = () => {
      video.removeEventListener("loadedmetadata", ready);
      video.removeEventListener("resize", ready);
      signal.removeEventListener("abort", onAbort);
    };

    if (video.videoWidth > 0 && video.videoHeight > 0) {
      resolve({ width: video.videoWidth, height: video.videoHeight });
      return;
    }

    video.addEventListener("loadedmetadata", ready);
    video.addEventListener("resize", ready);
    signal.addEventListener("abort", onAbort);

    if (video.readyState >= 1) {
      ready();
    }
  });
}

/**
 * Live skeleton overlay on the camera preview using MediaPipe PoseLandmarker.
 * Progressive enhancement — camera preview is independent; joint map is optional.
 */
export function CaptureJointMapOverlay({
  videoRef,
  enabled = true,
  className,
  onPoseChange,
  onStatusChange,
}: CaptureJointMapOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [snapshot, setSnapshot] = useState<JointMapPoseSnapshot | null>(null);
  const [jointMapStatus, setJointMapStatus] = useState<JointMapStatus>("idle");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const landmarkerRef = useRef<Awaited<ReturnType<typeof getPoseLandmarker>> | null>(null);
  const onPoseChangeRef = useRef(onPoseChange);
  const onStatusChangeRef = useRef(onStatusChange);
  const poseDetectionEnabledRef = useRef(true);
  const jointMapStatusRef = useRef<JointMapStatus>("idle");

  useEffect(() => {
    onPoseChangeRef.current = onPoseChange;
  }, [onPoseChange]);

  useEffect(() => {
    onStatusChangeRef.current = onStatusChange;
  }, [onStatusChange]);

  const updateStatus = (status: JointMapStatus, errorMessage?: string | null) => {
    jointMapStatusRef.current = status;
    setJointMapStatus((prev) => (prev === status ? prev : status));
    const message =
      status === "unavailable" || status === "error"
        ? JOINT_MAP_UNAVAILABLE_MSG
        : null;
    setStatusMessage((prev) => (prev === message ? prev : message));
    onStatusChangeRef.current?.(status, errorMessage ?? message);
    captureDebug("joint_map_status", { status, errorMessage: errorMessage ?? undefined });
  };

  useEffect(() => {
    if (!enabled) {
      updateStatus("idle");
      return;
    }

    let cancelled = false;
    const abort = new AbortController();
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let rafId = 0;
    let slowFrameCount = 0;
    let poseDetectionEnabled = true;
    let releaseLoop: (() => void) | null = null;

    const publishSnapshot = (next: JointMapPoseSnapshot) => {
      if (cancelled) return;
      // The overlay itself only shows the quality, so it re-renders only when that changes.
      setSnapshot((prev) => (prev && prev.quality === next.quality ? prev : next));
      onPoseChangeRef.current?.(next);
    };

    const disablePoseDetection = (reason: string) => {
      if (!poseDetectionEnabled) return;
      poseDetectionEnabled = false;
      poseDetectionEnabledRef.current = false;
      updateStatus("unavailable", reason);
      const fallback = assessJointMapPose(null);
      publishSnapshot({
        ...fallback,
        helperText: JOINT_MAP_UNAVAILABLE_MSG,
      });
      captureDebugError("joint_map_disabled", reason);
    };

    const startLoop = () => {
      const intervalMs = poseIntervalMs();

      // One self-scheduling loop: the next read is booked only after this one
      // ends, so reads never overlap and nothing piles up while the tab is in
      // the background (the old interval queued a frame callback every tick,
      // and they all ran at once on return, which tripped the slow-frame stop).
      const schedule = () => {
        if (cancelled || !poseDetectionEnabled) return;
        timerId = setTimeout(() => {
          timerId = null;
          rafId = requestAnimationFrame(() => {
            rafId = 0;
            tick();
            schedule();
          });
        }, intervalMs);
      };

      const tick = () => {
        if (cancelled || !poseDetectionEnabled) return;
        // Hidden tab: skip the read, and don't count the gap as a slow frame.
        if (typeof document !== "undefined" && document.visibilityState === "hidden") {
          slowFrameCount = 0;
          return;
        }

        try {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          const landmarker = landmarkerRef.current;
          if (!video || !canvas) return;
          if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
            return;
          }
          if (!landmarker) return;

          const frameStart = performance.now();
          const rect = canvas.getBoundingClientRect();
          const w = Math.round(rect.width) || video.videoWidth;
          const h = Math.round(rect.height) || video.videoHeight;
          if (w <= 0 || h <= 0) return;

          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }

          // Real, strictly rising timestamps shared with every other live screen.
          const result = landmarker.detectForVideo(video, nextVideoTimestampMs(performance.now()));
          const lm0 = result.landmarks?.[0];
          const landmarks = lm0?.length ? mapBlazePoseLandmarks(lm0) : null;
          const next = assessJointMapPose(landmarks);
          publishSnapshot(next);
          if (jointMapStatusRef.current !== "active") {
            updateStatus("active");
          }

          const ctx = canvas.getContext("2d");
          if (ctx) {
            drawJointMapOnCanvas(ctx, landmarks, {
              width: w,
              height: h,
              quality: next.quality,
            });
          }

          const frameMs = performance.now() - frameStart;
          if (frameMs > intervalMs * 2.5) {
            slowFrameCount += 1;
            if (slowFrameCount >= 8) {
              disablePoseDetection("pose_detection_too_slow");
            }
          } else {
            slowFrameCount = Math.max(0, slowFrameCount - 1);
          }
        } catch (error) {
          captureDebugError("joint_map_tick_failed", error);
          disablePoseDetection("pose_detection_error");
        }
      };

      releaseLoop = registerTrackingLoop();
      schedule();
    };

    updateStatus("loading");

    void (async () => {
      try {
        const video = videoRef.current;
        if (!video) {
          disablePoseDetection("video_not_ready");
          return;
        }

        const dims = await waitForVideoDimensions(video, abort.signal);
        if (cancelled || !dims) {
          if (!cancelled) disablePoseDetection("video_dimensions_timeout");
          return;
        }
        captureDebug("video_metadata_loaded", dims);

        const lm = await getPoseLandmarker();
        if (cancelled) return;

        if (!lm) {
          disablePoseDetection("pose_landmarker_unavailable");
          return;
        }

        landmarkerRef.current = lm;
        poseDetectionEnabled = true;
        poseDetectionEnabledRef.current = true;
        captureDebug("pose_landmarker_ready");
        startLoop();
      } catch (error) {
        if (!cancelled) {
          captureDebugError("joint_map_init_failed", error);
          disablePoseDetection("pose_init_failed");
        }
      }
    })();

    return () => {
      cancelled = true;
      abort.abort();
      if (timerId) clearTimeout(timerId);
      if (rafId) cancelAnimationFrame(rafId);
      releaseLoop?.();
      landmarkerRef.current = null;
      disposeVideoPoseLandmarker();
    };
    // Stable deps — callbacks via refs to avoid restart loops on every pose frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- videoRef is stable
  }, [enabled]);

  const showBanner =
    jointMapStatus === "unavailable" || jointMapStatus === "error";

  return (
    <>
      <canvas
        ref={canvasRef}
        className={cn("pointer-events-none absolute inset-0 z-[5] h-full w-full", className)}
        aria-hidden
        data-testid="capture-joint-map-canvas"
        data-quality={snapshot?.quality ?? "checking"}
        data-joint-map-status={jointMapStatus}
        data-pose-detection-enabled={poseDetectionEnabledRef.current ? "true" : "false"}
      />
      {showBanner ? (
        <p
          className="pointer-events-none absolute inset-x-4 top-[calc(max(4.5rem,env(safe-area-inset-top))+1rem)] z-[6] rounded-sm bg-black/70 px-3 py-2 text-center text-xs text-white/90 backdrop-blur-sm"
          data-testid="capture-joint-map-unavailable"
          role="status"
        >
          {statusMessage ?? JOINT_MAP_UNAVAILABLE_MSG}
        </p>
      ) : null}
    </>
  );
}

export { JOINT_MAP_UNAVAILABLE_MSG };
