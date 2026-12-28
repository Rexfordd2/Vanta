"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  LiveMovementSensitivity,
  PoseLandmarkLike,
} from "@/lib/capture/live-movement";
import {
  disposeVideoPoseLandmarker,
  getPoseLandmarker,
  nextVideoTimestampMs,
} from "@/lib/capture/pose-landmarker-client";
import { selectPrimaryPose } from "@/lib/capture/movement-contract";
import {
  createMovementEngine,
  type MovementEngine,
  type MovementEngineState,
  type MovementEventV2,
} from "@/lib/capture/movement-engine";
import {
  claimCamera,
  createAdaptiveDetectInterval,
  createMovementDiagnostics,
  registerCameraTracks,
  registerTrackingLoop,
  type MovementDiagnosticsSnapshot,
} from "@/lib/capture/movement-diagnostics";

export type LiveMovementFrame = {
  /** Movement engine v2 state. Also a v1 LiveMovementState (status, lane, jump, squat). */
  state: MovementEngineState;
  landmarks: readonly PoseLandmarkLike[] | null;
  /** performance.now() of this frame. */
  now: number;
  /** True when this frame ran the tracker (about 30 times a second, fewer on a slow phone). */
  detected: boolean;
  /** A move confirmed on this frame, at most once per move. */
  event: MovementEventV2 | null;
  /**
   * The video's media time (seconds) of the newest camera frame the tracker
   * has read, or null before the first read. Reaction trials use it to tell a
   * picture delivered before a cue from one delivered after it.
   */
  mediaTimeS: number | null;
};

const IDLE_STATE: MovementEngineState = {
  status: "no_body",
  calibrationProgress: 0,
  lane: 0,
  jump: false,
  squat: false,
  trackingQuality: "lost",
  confidence: 0,
  calibration: "uncalibrated",
  calibrationStuck: false,
};

export const LIVE_CAMERA_MESSAGES = {
  hidden: "The game stopped because the screen was hidden, and the camera is off.",
  pageLeft: "The game stopped because you left the page, and the camera is off.",
  ended: "The camera stopped. Another app or a permission change may have turned it off. Turn it on again to keep playing.",
  takenOver: "Another camera screen opened, so this one turned off.",
  denied: "Camera permission was not given. Allow the camera for this site and try again.",
  busy: "The camera could not start. Close other apps using it and try again.",
  unsupported: "This browser can't use the camera here. Try Safari or Chrome.",
  noVideo: "The camera could not start. Try again.",
  trackerFailed: "The body tracker could not load. Check your connection and try again.",
  off: "The camera is off.",
} as const;

let ownerCounter = 0;

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

/**
 * Front camera plus movement engine v2, for live Arena games. This hook is the
 * only place the live games open the camera.
 *
 * - One owner: opening the camera here tells any other camera screen to stop.
 * - One loop: a session number guards every await, so a stop (or a stop then a
 *   quick start) can never leave an older start running a second loop or
 *   holding a second stream.
 * - Nothing is recorded: each frame is read for body points and dropped.
 * - The camera stops when the game calls stop(), when the screen is hidden,
 *   when the page is left, when the camera track ends from outside, and on unmount.
 */
export function useLiveMovementCamera(options: {
  sensitivity: LiveMovementSensitivity;
  onFrame: (frame: LiveMovementFrame) => void;
  /** Called once when the camera stops on its own (screen hidden, page left, camera taken). */
  onInterrupted: (reason: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const engineRef = useRef<MovementEngine | null>(null);
  const sessionRef = useRef(0);
  const startingRef = useRef(false);
  const releasesRef = useRef<Array<() => void>>([]);
  const lastDetectRef = useRef(0);
  const lastMediaTimeRef = useRef(-1);
  const landmarksRef = useRef<readonly PoseLandmarkLike[] | null>(null);
  const sensitivityRef = useRef(options.sensitivity);
  const onFrameRef = useRef(options.onFrame);
  const onInterruptedRef = useRef(options.onInterrupted);
  const diagnosticsRef = useRef(createMovementDiagnostics());
  const paceRef = useRef(createAdaptiveDetectInterval());
  const interruptRef = useRef<(reason: string) => void>(() => {});
  const [cameraOn, setCameraOn] = useState(false);

  useEffect(() => {
    onFrameRef.current = options.onFrame;
    onInterruptedRef.current = options.onInterrupted;
  });

  useEffect(() => {
    sensitivityRef.current = options.sensitivity;
    engineRef.current?.setSensitivity(options.sensitivity);
  }, [options.sensitivity]);

  /** Camera off, loop off, any pending start cancelled. Safe to call more than once. */
  const stop = useCallback(() => {
    sessionRef.current += 1;
    startingRef.current = false;
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    const releases = releasesRef.current;
    releasesRef.current = [];
    releases.forEach((release) => release());
    stopStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  }, []);

  useEffect(() => {
    interruptRef.current = (reason: string) => {
      if (!streamRef.current && !startingRef.current) return;
      stop();
      onInterruptedRef.current(reason);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") interruptRef.current(LIVE_CAMERA_MESSAGES.hidden);
    };
    const onPageHide = () => interruptRef.current(LIVE_CAMERA_MESSAGES.pageLeft);
    // Turning the phone changes what "left" and "up" look like to the camera.
    const onOrientation = () => engineRef.current?.recalibrate("orientation");
    const orientation = typeof screen !== "undefined" ? screen.orientation : undefined;
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("orientationchange", onOrientation);
    orientation?.addEventListener?.("change", onOrientation);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("orientationchange", onOrientation);
      orientation?.removeEventListener?.("change", onOrientation);
      stop();
      disposeVideoPoseLandmarker();
    };
  }, [stop]);

  /** Starts the camera and tracker. Resolves to an error message, or null when running. */
  const start = useCallback(async (): Promise<string | null> => {
    if (startingRef.current || streamRef.current) return null;
    sessionRef.current += 1;
    const session = sessionRef.current;
    const current = () => session === sessionRef.current;
    startingRef.current = true;
    setCameraOn(true);

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      startingRef.current = false;
      setCameraOn(false);
      return LIVE_CAMERA_MESSAGES.unsupported;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
    } catch (error) {
      if (!current()) return LIVE_CAMERA_MESSAGES.off;
      startingRef.current = false;
      setCameraOn(false);
      const name = error instanceof Error ? (error as { name?: string }).name ?? "" : "";
      return name === "NotAllowedError" || name === "PermissionDeniedError"
        ? LIVE_CAMERA_MESSAGES.denied
        : LIVE_CAMERA_MESSAGES.busy;
    }
    // Stopped, closed or restarted while the permission prompt was open.
    if (!current()) {
      stopStream(stream);
      return LIVE_CAMERA_MESSAGES.off;
    }
    streamRef.current = stream;
    ownerCounter += 1;
    releasesRef.current.push(
      claimCamera(`live-movement-${ownerCounter}`, () => interruptRef.current(LIVE_CAMERA_MESSAGES.takenOver)),
      registerCameraTracks(stream)
    );
    const onEnded = () => interruptRef.current(LIVE_CAMERA_MESSAGES.ended);
    for (const track of stream.getTracks()) {
      track.addEventListener?.("ended", onEnded);
      releasesRef.current.push(() => track.removeEventListener?.("ended", onEnded));
    }
    const video = videoRef.current;
    if (!video) {
      stop();
      return LIVE_CAMERA_MESSAGES.noVideo;
    }
    video.srcObject = stream;
    try {
      await video.play();
    } catch {
      /* muted inline video still shows frames on most phones */
    }
    if (!current()) return LIVE_CAMERA_MESSAGES.off;
    const landmarker = await getPoseLandmarker();
    if (!current()) return LIVE_CAMERA_MESSAGES.off;
    if (!landmarker) {
      stop();
      return LIVE_CAMERA_MESSAGES.trackerFailed;
    }
    startingRef.current = false;
    const engine = createMovementEngine({ sensitivity: sensitivityRef.current });
    engineRef.current = engine;
    const diagnostics = diagnosticsRef.current;
    const pace = paceRef.current;
    diagnostics.reset();
    pace.reset();
    lastDetectRef.current = 0;
    lastMediaTimeRef.current = -1;
    landmarksRef.current = null;
    releasesRef.current.push(registerTrackingLoop());

    const tick = (now: number) => {
      if (!current()) return;
      rafRef.current = requestAnimationFrame(tick);
      const v = videoRef.current;
      if (!v) return;
      let state = engine.getState();
      let detected = false;
      let event: MovementEventV2 | null = null;
      if (now - lastDetectRef.current >= pace.intervalMs) {
        lastDetectRef.current = now;
        if (document.visibilityState === "hidden") {
          diagnostics.recordSkip("hidden");
        } else if (v.readyState < 2 || v.videoWidth === 0) {
          diagnostics.recordSkip("notReady");
        } else if (v.currentTime > 0 && v.currentTime === lastMediaTimeRef.current) {
          // The camera has not delivered a new frame; reading it again adds nothing.
          diagnostics.recordSkip("stale");
        } else {
          lastMediaTimeRef.current = v.currentTime;
          diagnostics.recordCameraFrame(now);
          const startedAt = performance.now();
          let poses: readonly (readonly PoseLandmarkLike[])[] | null = null;
          try {
            poses = landmarker.detectForVideo(v, nextVideoTimestampMs(now)).landmarks;
          } catch {
            diagnostics.recordSkip("error");
          }
          const duration = performance.now() - startedAt;
          diagnostics.recordInference(now, duration);
          diagnostics.setDetectInterval(pace.record(duration));
          landmarksRef.current = selectPrimaryPose(poses);
          const result = engine.update(landmarksRef.current, now);
          state = result.state;
          event = result.event;
          detected = true;
          if (event) diagnostics.recordProcessingLatency(performance.now() - now);
          diagnostics.setEngineStats(engine.getStats());
        }
      }
      const mediaTimeS = lastMediaTimeRef.current >= 0 ? lastMediaTimeRef.current : null;
      onFrameRef.current({ state, landmarks: landmarksRef.current, now, detected, event, mediaTimeS });
    };
    rafRef.current = requestAnimationFrame(tick);
    return null;
  }, [stop]);

  const recalibrate = useCallback(() => engineRef.current?.recalibrate("manual"), []);

  const getDiagnostics = useCallback(
    (): MovementDiagnosticsSnapshot => diagnosticsRef.current.snapshot(performance.now()),
    []
  );

  const getState = useCallback(() => engineRef.current?.getState() ?? IDLE_STATE, []);

  /** Media time (seconds) of the newest frame the camera has delivered, or null. */
  const getVideoMediaTimeS = useCallback((): number | null => {
    const v = videoRef.current;
    if (!v || v.readyState < 2) return null;
    return Number.isFinite(v.currentTime) ? v.currentTime : null;
  }, []);

  return { videoRef, cameraOn, start, stop, recalibrate, getDiagnostics, getState, getVideoMediaTimeS };
}
