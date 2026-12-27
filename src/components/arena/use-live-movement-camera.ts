"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  createLiveMovementReader,
  type LiveMovementReader,
  type LiveMovementSensitivity,
  type LiveMovementState,
  type PoseLandmarkLike,
} from "@/lib/capture/live-movement";
import {
  disposeVideoPoseLandmarker,
  getPoseLandmarker,
} from "@/lib/capture/pose-landmarker-client";
import { selectPrimaryPose } from "@/lib/capture/movement-contract";

const DETECT_INTERVAL_MS = 33;

export type LiveMovementFrame = {
  state: LiveMovementState;
  landmarks: readonly PoseLandmarkLike[] | null;
  /** performance.now() of this frame. */
  now: number;
  /** True when this frame ran the tracker (about 30 times a second). */
  detected: boolean;
};

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

/**
 * Front camera plus the live movement reader, for live Arena games.
 * Nothing is recorded: each frame is read for body points and dropped.
 * The camera stops when the game calls stop(), when the screen is hidden,
 * when the page is left, and when the component unmounts.
 */
export function useLiveMovementCamera(options: {
  sensitivity: LiveMovementSensitivity;
  onFrame: (frame: LiveMovementFrame) => void;
  /** Called once when the camera stops on its own (screen hidden, page left). */
  onInterrupted: (reason: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const readerRef = useRef<LiveMovementReader | null>(null);
  const lastDetectRef = useRef(0);
  const lastTimestampRef = useRef(0);
  const landmarksRef = useRef<readonly PoseLandmarkLike[] | null>(null);
  const startingRef = useRef(false);
  const onFrameRef = useRef(options.onFrame);
  const onInterruptedRef = useRef(options.onInterrupted);
  const [cameraOn, setCameraOn] = useState(false);

  useEffect(() => {
    onFrameRef.current = options.onFrame;
    onInterruptedRef.current = options.onInterrupted;
  });

  useEffect(() => {
    readerRef.current?.setSensitivity(options.sensitivity);
  }, [options.sensitivity]);

  /** Camera off, loop off. Safe to call more than once. */
  const stop = useCallback(() => {
    startingRef.current = false;
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    stopStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  }, []);

  useEffect(() => {
    const interrupt = (reason: string) => {
      if (!streamRef.current && !startingRef.current) return;
      stop();
      onInterruptedRef.current(reason);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") {
        interrupt("The game stopped because the screen was hidden, and the camera is off.");
      }
    };
    const onPageHide = () => interrupt("The game stopped because you left the page, and the camera is off.");
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
      stop();
      disposeVideoPoseLandmarker();
    };
  }, [stop]);

  /** Starts the camera and tracker. Resolves to an error message, or null when running. */
  const start = useCallback(async (): Promise<string | null> => {
    if (startingRef.current || streamRef.current) return null;
    startingRef.current = true;
    setCameraOn(true);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
    } catch (error) {
      startingRef.current = false;
      setCameraOn(false);
      const name = error instanceof Error ? (error as { name?: string }).name ?? "" : "";
      return name === "NotAllowedError" || name === "PermissionDeniedError"
        ? "Camera permission was not given. Allow the camera for this site and try again."
        : "The camera could not start. Close other apps using it and try again.";
    }
    // The screen may have closed or stopped while the permission prompt was open.
    if (!startingRef.current) {
      stopStream(stream);
      return "The camera is off.";
    }
    streamRef.current = stream;
    const video = videoRef.current;
    if (!video) {
      stop();
      return "The camera could not start. Try again.";
    }
    video.srcObject = stream;
    try {
      await video.play();
    } catch {
      /* muted inline video still shows frames on most phones */
    }
    const landmarker = await getPoseLandmarker();
    if (!streamRef.current) return "The camera is off.";
    if (!landmarker) {
      stop();
      return "The body tracker could not load on this phone. Try again on a newer browser.";
    }
    startingRef.current = false;
    readerRef.current = createLiveMovementReader({ sensitivity: options.sensitivity });
    lastDetectRef.current = 0;
    const tick = (now: number) => {
      rafRef.current = requestAnimationFrame(tick);
      const reader = readerRef.current;
      const v = videoRef.current;
      if (!reader || !v) return;
      let state = reader.getState();
      let detected = false;
      if (now - lastDetectRef.current >= DETECT_INTERVAL_MS && v.readyState >= 2 && v.videoWidth > 0) {
        lastDetectRef.current = now;
        // Timestamps must only go up, even if another screen used the landmarker.
        const ts = Math.max(lastTimestampRef.current + 1, Math.round(now));
        lastTimestampRef.current = ts;
        try {
          const result = landmarker.detectForVideo(v, ts);
          landmarksRef.current = selectPrimaryPose(result.landmarks);
        } catch {
          landmarksRef.current = null;
        }
        state = reader.update(landmarksRef.current);
        detected = true;
      }
      onFrameRef.current({ state, landmarks: landmarksRef.current, now, detected });
    };
    rafRef.current = requestAnimationFrame(tick);
    return null;
  }, [options.sensitivity, stop]);

  const recalibrate = useCallback(() => readerRef.current?.recalibrate(), []);

  return { videoRef, cameraOn, start, stop, recalibrate };
}
