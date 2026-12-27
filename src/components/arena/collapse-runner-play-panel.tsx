"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { persistCollapseRunnerAttemptAction } from "@/app/app/arena-pack-actions";
import {
  COLLAPSE_LIVES,
  COLLAPSE_RUN_SECONDS,
  buildCollapseCourse,
  collapseRunReport,
  createCollapseRun,
  obstacleDepth,
  stepCollapseRun,
  type CollapseLane,
  type CollapseRunState,
} from "@/lib/arena/collapse-runner";
import {
  createLiveMovementReader,
  type LiveMovementReader,
  type LiveMovementSensitivity,
  type LiveMovementState,
} from "@/lib/capture/live-movement";
import {
  disposeVideoPoseLandmarker,
  getPoseLandmarker,
} from "@/lib/capture/pose-landmarker-client";
import { selectPrimaryPose } from "@/lib/capture/movement-contract";

type Phase =
  | "intro"
  | "starting"
  | "calibrating"
  | "countdown"
  | "running"
  | "saving"
  | "stopped";

const COUNTDOWN_SECONDS = 3;
const DETECT_INTERVAL_MS = 33;

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

export function CollapseRunnerPlayPanel({
  attemptId,
  onDone,
}: {
  attemptId: string;
  onDone: () => void;
}) {
  const course = useMemo(() => buildCollapseCourse(attemptId), [attemptId]);
  const [phase, setPhase] = useState<Phase>("intro");
  const [message, setMessage] = useState<string | null>(null);
  const [sensitivity, setSensitivity] = useState<LiveMovementSensitivity>("medium");
  const [movement, setMovement] = useState<LiveMovementState | null>(null);
  const [countdown, setCountdown] = useState(COUNTDOWN_SECONDS);
  const [hud, setHud] = useState({ seconds: 0, lives: COLLAPSE_LIVES, cleared: 0 });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const readerRef = useRef<LiveMovementReader | null>(null);
  const runRef = useRef<CollapseRunState | null>(null);
  const phaseRef = useRef<Phase>("intro");
  const countdownEndsRef = useRef(0);
  const lastFrameRef = useRef(0);
  const lastDetectRef = useRef(0);
  const lastTimestampRef = useRef(0);
  const flashRef = useRef(0);
  const savingRef = useRef(false);
  const shownMovementRef = useRef("");
  const shownHudRef = useRef("");

  const setPhaseBoth = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  /** Camera off, loop off. Safe to call more than once. */
  const shutdown = useCallback(() => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    stopStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const save = useCallback(
    async (run: CollapseRunState) => {
      if (savingRef.current) return;
      savingRef.current = true;
      shutdown();
      setPhaseBoth("saving");
      const saved = await persistCollapseRunnerAttemptAction({
        attemptId,
        report: collapseRunReport(run),
      });
      savingRef.current = false;
      if (!saved.ok) {
        setMessage(saved.error);
        setPhaseBoth("stopped");
        return;
      }
      onDone();
    },
    [attemptId, onDone, setPhaseBoth, shutdown]
  );

  const stopRun = useCallback(
    (reason: string) => {
      const active = phaseRef.current;
      if (active === "intro" || active === "saving" || active === "stopped") return;
      shutdown();
      runRef.current = null;
      setMessage(reason);
      setPhaseBoth("stopped");
    },
    [setPhaseBoth, shutdown]
  );

  // The camera stops whenever this screen closes or the phone leaves the page.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") {
        stopRun("The run stopped because the screen was hidden, and the camera is off.");
      }
    };
    const onPageHide = () => stopRun("The run stopped because you left the page, and the camera is off.");
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
      shutdown();
      disposeVideoPoseLandmarker();
    };
  }, [shutdown, stopRun]);

  useEffect(() => {
    readerRef.current?.setSensitivity(sensitivity);
  }, [sensitivity]);

  const loop = useCallback(
    (landmarker: NonNullable<Awaited<ReturnType<typeof getPoseLandmarker>>>) => {
      const tick = (now: number) => {
        rafRef.current = requestAnimationFrame(tick);
        const video = videoRef.current;
        const reader = readerRef.current;
        if (!video || !reader) return;

        let state = reader.getState();
        if (
          now - lastDetectRef.current >= DETECT_INTERVAL_MS &&
          video.readyState >= 2 &&
          video.videoWidth > 0
        ) {
          lastDetectRef.current = now;
          // Timestamps must only go up, even if another screen used the landmarker.
          const ts = Math.max(lastTimestampRef.current + 1, Math.round(now));
          lastTimestampRef.current = ts;
          try {
            const result = landmarker.detectForVideo(video, ts);
            state = reader.update(selectPrimaryPose(result.landmarks));
            // Re-render only when what the overlay shows changes, not every frame.
            const shown = `${state.status}:${Math.round(state.calibrationProgress * 10)}`;
            if (shown !== shownMovementRef.current) {
              shownMovementRef.current = shown;
              setMovement(state);
            }
          } catch {
            state = reader.update(null);
          }
        }

        const dt = lastFrameRef.current ? (now - lastFrameRef.current) / 1000 : 0;
        lastFrameRef.current = now;
        const current = phaseRef.current;

        if (current === "calibrating" && state.status === "ready") {
          countdownEndsRef.current = now + COUNTDOWN_SECONDS * 1000;
          setPhaseBoth("countdown");
        } else if (current === "countdown") {
          const left = Math.max(0, Math.ceil((countdownEndsRef.current - now) / 1000));
          setCountdown((previous) => (previous === left ? previous : left));
          if (now >= countdownEndsRef.current) {
            runRef.current = createCollapseRun(course);
            setPhaseBoth("running");
          }
        } else if (current === "running" && runRef.current) {
          const run = runRef.current;
          // The run waits while the body is out of view, so nobody is hit unseen.
          if (state.status === "ready") {
            const events = stepCollapseRun(
              run,
              { lane: state.lane as CollapseLane, jump: state.jump, squat: state.squat },
              dt
            );
            for (const event of events) {
              if (event.type === "hit") flashRef.current = 0.35;
            }
            flashRef.current = Math.max(0, flashRef.current - dt);
            const nextHud = {
              seconds: Math.max(0, Math.ceil(COLLAPSE_RUN_SECONDS - run.elapsedSec)),
              lives: run.lives,
              cleared: run.outcomes.filter((o) => o === "cleared").length,
            };
            const hudKey = `${nextHud.seconds}:${nextHud.lives}:${nextHud.cleared}`;
            if (hudKey !== shownHudRef.current) {
              shownHudRef.current = hudKey;
              setHud(nextHud);
            }
            if (run.finished) {
              drawScene(canvasRef.current, run, flashRef.current, state);
              void save(run);
              return;
            }
          }
        }
        drawScene(canvasRef.current, runRef.current, flashRef.current, state);
      };
      rafRef.current = requestAnimationFrame(tick);
    },
    [course, save, setPhaseBoth]
  );

  async function startCamera() {
    setMessage(null);
    setPhaseBoth("starting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
    } catch (error) {
      const name = error instanceof Error ? (error as { name?: string }).name ?? "" : "";
      setMessage(
        name === "NotAllowedError" || name === "PermissionDeniedError"
          ? "Camera permission was not given. Allow the camera for this site and try again."
          : "The camera could not start. Close other apps using it and try again."
      );
      setPhaseBoth("intro");
      return;
    }
    // The screen may have closed while the permission prompt was open.
    if (phaseRef.current !== "starting") {
      stopStream(stream);
      return;
    }
    streamRef.current = stream;
    const video = videoRef.current;
    if (!video) {
      stopStream(stream);
      setPhaseBoth("intro");
      return;
    }
    video.srcObject = stream;
    try {
      await video.play();
    } catch {
      /* autoplay is muted and inline; a failed play still shows frames on most phones */
    }
    const landmarker = await getPoseLandmarker();
    if (phaseRef.current !== "starting") {
      stopStream(stream);
      return;
    }
    if (!landmarker) {
      shutdown();
      setMessage("The body tracker could not load on this phone. Try again on a newer browser.");
      setPhaseBoth("intro");
      return;
    }
    readerRef.current = createLiveMovementReader({ sensitivity });
    lastFrameRef.current = 0;
    lastDetectRef.current = 0;
    setPhaseBoth("calibrating");
    loop(landmarker);
  }

  const cameraOn = phase === "starting" || phase === "calibrating" || phase === "countdown" || phase === "running";

  return (
    <div className="space-y-4">
      <Card flush>
        <div className="space-y-3 p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
              Adults-only beta · live camera
            </p>
            <p
              role="status"
              className={`font-mono text-[11px] uppercase tracking-[0.16em] ${
                cameraOn ? "text-signal-red" : "text-fg-subtle"
              }`}
            >
              {cameraOn ? "● Camera on" : "Camera off"}
            </p>
          </div>
          <p className="text-sm text-fg-muted">
            Clear a space about two steps wide and two steps deep, with nothing overhead. Prop the
            phone at chest height and stand back until your shoulders and hips are in the picture.
          </p>
          <p className="text-xs text-fg-subtle">
            Nothing is recorded. The camera turns off when the run ends or you leave this screen.
          </p>
        </div>
      </Card>

      <div className="relative overflow-hidden rounded-sm border border-edge/70 bg-depth">
        <canvas
          ref={canvasRef}
          width={360}
          height={480}
          className="block h-auto w-full"
          aria-label="Collapse Runner game"
        />
        <video
          ref={videoRef}
          muted
          playsInline
          className={`absolute right-2 top-2 w-24 -scale-x-100 rounded-sm border border-edge/70 ${
            cameraOn ? "opacity-90" : "hidden"
          }`}
          aria-hidden="true"
        />
        <div className="pointer-events-none absolute inset-x-0 top-2 flex justify-between px-3 font-mono text-xs uppercase tracking-[0.14em] text-fg">
          {phase === "running" ? (
            <>
              <span>{hud.seconds}s</span>
              <span>{"♥".repeat(Math.max(0, hud.lives))}</span>
              <span className="mr-28">{hud.cleared} cleared</span>
            </>
          ) : null}
        </div>
        <Overlay phase={phase} movement={movement} countdown={countdown} message={message} />
      </div>

      {phase === "intro" || phase === "stopped" ? (
        <div className="space-y-3">
          <div className="flex gap-2" role="group" aria-label="Movement sensitivity">
            {(["low", "medium", "high"] as const).map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => setSensitivity(level)}
                className={`flex-1 rounded-sm border px-3 py-2 font-mono text-[11px] uppercase tracking-[0.14em] ${
                  sensitivity === level
                    ? "border-signal-red text-fg"
                    : "border-edge/70 text-fg-subtle"
                }`}
              >
                {level}
              </button>
            ))}
          </div>
          <p className="text-xs text-fg-subtle">
            Sensitivity: low needs bigger moves, high reacts to smaller ones.
          </p>
          <Button type="button" variant="primary" className="w-full" onClick={() => void startCamera()}>
            {phase === "stopped" ? "Turn on camera and run again" : "Turn on camera"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function Overlay({
  phase,
  movement,
  countdown,
  message,
}: {
  phase: Phase;
  movement: LiveMovementState | null;
  countdown: number;
  message: string | null;
}) {
  let title: string | null = null;
  let detail: string | null = null;
  if (phase === "intro") {
    title = "Ready";
    detail = message ?? "Turn on the camera, then hold still for a second so the game learns your stance.";
  } else if (phase === "starting") {
    title = "Starting";
    detail = "Loading the camera and body tracker.";
  } else if (phase === "calibrating") {
    if (!movement || movement.status === "no_body") {
      title = "Step into view";
      detail = "Stand back until your whole upper body and hips are in the picture.";
    } else if (movement.status === "partial_body") {
      title = "Step back";
      detail = "I can see part of you. Shoulders and hips both need to be in view.";
    } else {
      title = "Hold still";
      detail = `${Math.round((movement.calibrationProgress ?? 0) * 100)}%`;
    }
  } else if (phase === "countdown") {
    title = countdown > 0 ? String(countdown) : "Go";
    detail = "Lean to change lanes. Jump over low barriers. Squat under beams.";
  } else if (phase === "running" && movement && movement.status !== "ready") {
    title = "Paused";
    detail = "Step back into view to keep running.";
  } else if (phase === "saving") {
    title = "Checking your run";
    detail = "The camera is off.";
  } else if (phase === "stopped") {
    title = "Stopped";
    detail = message ?? "Turn the camera on to run again.";
  }
  if (!title) return null;
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-depth/60 px-6 text-center">
      <p className="font-mono text-4xl font-bold uppercase tracking-[0.12em] text-fg">{title}</p>
      {detail ? <p className="mt-3 max-w-xs text-sm text-fg-muted">{detail}</p> : null}
    </div>
  );
}

/* ---------- drawing ---------- */

function laneScreenX(lane: number, depth: number, width: number): number {
  // Lanes meet near the horizon and spread out toward the runner.
  const spread = width * (0.14 + (1 - depth) * 0.2);
  return width / 2 + lane * spread;
}

function depthY(depth: number, height: number): number {
  const horizon = height * 0.36;
  const ground = height * 0.86;
  return horizon + (ground - horizon) * (1 - depth);
}

function drawScene(
  canvas: HTMLCanvasElement | null,
  run: CollapseRunState | null,
  flash: number,
  movement: LiveMovementState
) {
  const ctx = canvas?.getContext("2d");
  if (!canvas || !ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const t = run?.elapsedSec ?? 0;

  // Sky and skyline.
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.4);
  sky.addColorStop(0, "#1a0f10");
  sky.addColorStop(1, "#3a1d16");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#120b0b";
  for (let i = 0; i < 9; i += 1) {
    const bw = w / 9;
    const bh = h * (0.12 + ((i * 37) % 11) / 60);
    const lean = Math.sin(t * 0.4 + i) * 2;
    ctx.fillRect(i * bw + lean, h * 0.36 - bh, bw - 4, bh);
  }

  // Road and lanes.
  ctx.fillStyle = "#201515";
  ctx.beginPath();
  ctx.moveTo(laneScreenX(-1.5, 1, w), depthY(1, h));
  ctx.lineTo(laneScreenX(1.5, 1, w), depthY(1, h));
  ctx.lineTo(laneScreenX(1.5, 0, w), h);
  ctx.lineTo(laneScreenX(-1.5, 0, w), h);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 2;
  for (const edge of [-0.5, 0.5]) {
    ctx.beginPath();
    ctx.moveTo(laneScreenX(edge, 1, w), depthY(1, h));
    ctx.lineTo(laneScreenX(edge, 0, w), h);
    ctx.stroke();
  }

  // Obstacles, far ones first.
  if (run) {
    const visible = run.course
      .slice(run.nextObstacle, run.nextObstacle + 6)
      .map((obstacle) => ({ obstacle, depth: obstacleDepth(obstacle, t) }))
      .filter((row) => row.depth <= 1 && row.depth >= -0.05)
      .sort((a, b) => b.depth - a.depth);
    for (const { obstacle, depth } of visible) {
      const y = depthY(depth, h);
      const scale = 0.35 + (1 - depth) * 0.65;
      const laneWidth = w * (0.14 + (1 - depth) * 0.2);
      if (obstacle.kind === "block") {
        ctx.fillStyle = "#8a3b2a";
        for (const lane of obstacle.lanes) {
          const x = laneScreenX(lane, depth, w);
          ctx.fillRect(x - laneWidth * 0.42, y - 70 * scale, laneWidth * 0.84, 70 * scale);
        }
      } else if (obstacle.kind === "low") {
        ctx.fillStyle = "#c9a227";
        ctx.fillRect(laneScreenX(-1.5, depth, w), y - 18 * scale, laneWidth * 3, 18 * scale);
      } else {
        ctx.fillStyle = "#6f6f78";
        ctx.fillRect(
          laneScreenX(-1.5, depth, w),
          y - 120 * scale,
          laneWidth * 3,
          22 * scale
        );
      }
    }
  }

  // Runner.
  const position = run?.position ?? (movement.status === "ready" ? movement.lane : 0);
  const x = laneScreenX(position, 0.04, w);
  const lift = run && run.airSec > 0 ? Math.sin((run.airSec / 0.7) * Math.PI) * 50 : 0;
  const crouch = run && run.squatSec > 0 ? 28 : 0;
  const base = h * 0.95 - lift;
  ctx.strokeStyle = flash > 0 ? "#ff5a4f" : "#f4efe9";
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(x, base - 92 + crouch, 11, 0, Math.PI * 2);
  ctx.moveTo(x, base - 80 + crouch);
  ctx.lineTo(x, base - 40 + crouch * 0.5);
  ctx.moveTo(x, base - 40 + crouch * 0.5);
  ctx.lineTo(x - 14, base);
  ctx.moveTo(x, base - 40 + crouch * 0.5);
  ctx.lineTo(x + 14, base);
  ctx.moveTo(x - 18, base - 66 + crouch);
  ctx.lineTo(x + 18, base - 66 + crouch);
  ctx.stroke();

  if (flash > 0) {
    ctx.fillStyle = `rgba(255,60,50,${Math.min(0.35, flash)})`;
    ctx.fillRect(0, 0, w, h);
  }
}
