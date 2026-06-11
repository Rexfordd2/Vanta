import { useEffect, useRef, useState } from "react";
import { getPoseLandmarker } from "@/lib/capture/pose-landmarker-client";
import {
  assessJointMapPose,
  drawJointMapOnCanvas,
  mapBlazePoseLandmarks,
  type JointMapPoseSnapshot,
} from "@/lib/capture/capture-joint-map";
import { cn } from "@/lib/utils";

export interface CaptureJointMapOverlayProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  enabled?: boolean;
  className?: string;
  onPoseChange?: (snapshot: JointMapPoseSnapshot) => void;
}

/**
 * Live skeleton overlay on the camera preview using MediaPipe PoseLandmarker.
 */
export function CaptureJointMapOverlay({
  videoRef,
  enabled = true,
  className,
  onPoseChange,
}: CaptureJointMapOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timestampRef = useRef(0);
  const [snapshot, setSnapshot] = useState<JointMapPoseSnapshot | null>(null);
  const landmarkerRef = useRef<Awaited<ReturnType<typeof getPoseLandmarker>> | null>(null);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    void getPoseLandmarker().then((lm) => {
      if (cancelled) return;
      landmarkerRef.current = lm;
    });

    const tick = () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const landmarker = landmarkerRef.current;
      if (!video || !canvas || !landmarker) return;
      if (video.readyState < 2 || video.videoWidth === 0) return;

      const rect = canvas.getBoundingClientRect();
      const w = Math.round(rect.width) || video.videoWidth;
      const h = Math.round(rect.height) || video.videoHeight;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      timestampRef.current += 33;
      try {
        const result = landmarker.detectForVideo(video, timestampRef.current);
        const lm0 = result.landmarks?.[0];
        const landmarks = lm0?.length ? mapBlazePoseLandmarks(lm0) : null;
        const next = assessJointMapPose(landmarks);
        setSnapshot(next);
        onPoseChange?.(next);

        const ctx = canvas.getContext("2d");
        if (ctx) {
          drawJointMapOnCanvas(ctx, landmarks, {
            width: w,
            height: h,
            quality: next.quality,
          });
        }
      } catch {
        const next = assessJointMapPose(null);
        setSnapshot(next);
        onPoseChange?.(next);
      }
    };

    intervalId = setInterval(tick, 120);

    return () => {
      cancelled = true;
      if (intervalId) clearInterval(intervalId);
    };
  }, [enabled, videoRef, onPoseChange]);

  return (
    <canvas
      ref={canvasRef}
      className={cn("pointer-events-none absolute inset-0 z-[5] h-full w-full", className)}
      aria-hidden
      data-testid="capture-joint-map-canvas"
      data-quality={snapshot?.quality ?? "checking"}
    />
  );
}
