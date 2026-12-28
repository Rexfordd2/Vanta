"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { persistMoveOnCueAttemptAction } from "@/app/app/arena-pack-actions";
import {
  MOVE_HOLD_MS,
  MOVE_ROUND_COUNT,
  MOVE_TRIAL_RULES,
  buildMoveCueRounds,
  isNeutralMovement,
  type MoveCueMode,
} from "@/lib/arena/move-on-cue";
import type { LiveMovementSensitivity, LiveMovementStatus } from "@/lib/capture/live-movement";
import {
  createReactionSession,
  type ReactionSession,
  type ReactionSessionSnapshot,
} from "@/lib/capture/reaction-session";
import type { TrialDirection, TrialOutcome } from "@/lib/capture/reaction-trial";
import { MovementDiagnosticsPanel } from "@/components/arena/movement-diagnostics-panel";
import { useLiveMovementCamera, type LiveMovementFrame } from "@/components/arena/use-live-movement-camera";

/** intro → starting → live (the session's own phases) → saving; stopped after a save error. */
type Stage = "intro" | "starting" | "live" | "saving" | "stopped";

const CUE_LABEL: Record<TrialDirection, string> = {
  left: "← Left",
  right: "Right →",
  up: "↑ Jump",
  down: "↓ Squat",
};

const CUE_SPOKEN: Record<TrialDirection, string> = {
  left: "Step left",
  right: "Step right",
  up: "Jump",
  down: "Squat",
};

export function moveOutcomeLabel(outcome: TrialOutcome): string {
  switch (outcome.status) {
    case "valid":
      return `${outcome.responseMs} ms`;
    case "false_start":
    case "early":
      return "Too early";
    case "wrong_direction":
      return "Wrong way";
    case "missed":
      return "Missed";
    case "tracking_lost":
      return "Lost you";
    case "low_confidence":
      return "Unclear";
    case "frame_gap":
      return "Camera stalled";
    case "interrupted":
      return "Stopped";
  }
}

function moveOutcomeDetail(outcome: TrialOutcome): string {
  switch (outcome.status) {
    case "valid":
      return "Camera-estimated time from the cue to the start of your move.";
    case "false_start":
      return outcome.reason === "moving_at_cue"
        ? "You were already moving when the cue showed."
        : "You moved before the cue showed.";
    case "early":
      return "That was faster than the game counts, so it reads as a guess.";
    case "wrong_direction":
      return "That move went the other way.";
    case "missed":
      return "No move came in time.";
    case "tracking_lost":
      return "The camera lost sight of you after the cue, so this round does not count.";
    case "low_confidence":
      return "The camera could not see that move clearly, so this round does not count.";
    case "frame_gap":
      return "The phone paused the camera after the cue, so this round does not count.";
    case "interrupted":
      return "This round was stopped after its cue, so it does not count.";
  }
}

function playCueTone(context: AudioContext | null) {
  if (!context) return;
  try {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.25, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.18);
    osc.connect(gain).connect(context.destination);
    osc.start();
    osc.stop(context.currentTime + 0.2);
  } catch {
    /* sound is a help, not a requirement */
  }
}

function sameView(a: ReactionSessionSnapshot, b: ReactionSessionSnapshot) {
  return (
    a.phase === b.phase &&
    a.roundIndex === b.roundIndex &&
    a.outcomes.length === b.outcomes.length &&
    a.lastOutcome === b.lastOutcome &&
    a.pausedAfterCue === b.pausedAfterCue
  );
}

export function MoveOnCuePlayPanel({
  attemptId,
  onDone,
  onExit,
}: {
  attemptId: string;
  onDone: () => void;
  /** Leave the game. The camera is off before this is called. */
  onExit?: () => void;
}) {
  const rounds = useMemo(() => buildMoveCueRounds(attemptId), [attemptId]);
  const sessionRef = useRef<ReactionSession | null>(null);
  if (!sessionRef.current) {
    sessionRef.current = createReactionSession({
      kind: "choice",
      rounds,
      rules: MOVE_TRIAL_RULES,
      holdMs: MOVE_HOLD_MS,
    });
  }
  const [stage, setStage] = useState<Stage>("intro");
  const [snap, setSnap] = useState<ReactionSessionSnapshot>(() => sessionRef.current!.snapshot());
  const [message, setMessage] = useState<string | null>(null);
  const [sensitivity, setSensitivity] = useState<LiveMovementSensitivity>("medium");
  const [cueMode, setCueMode] = useState<MoveCueMode>("visual");
  const [bodyStatus, setBodyStatus] = useState<LiveMovementStatus>("no_body");

  const stageRef = useRef<Stage>("intro");
  const snapRef = useRef(snap);
  const cueModeRef = useRef<MoveCueMode>("visual");
  const audioRef = useRef<AudioContext | null>(null);
  const savingRef = useRef(false);

  const setStageBoth = useCallback((next: Stage) => {
    stageRef.current = next;
    setStage(next);
  }, []);

  const camera = useLiveMovementCamera({
    sensitivity,
    onInterrupted: (reason) => {
      // Screen hidden, page left or camera taken: keep the rounds so far.
      if (stageRef.current !== "live") return;
      setMessage(reason);
      publish(sessionRef.current!.pause());
    },
    onFrame: (frame: LiveMovementFrame) => handleFrame(frame),
  });

  const save = useCallback(
    async (outcomes: readonly TrialOutcome[]) => {
      if (savingRef.current) return;
      savingRef.current = true;
      camera.stop();
      setStageBoth("saving");
      const saved = await persistMoveOnCueAttemptAction({
        attemptId,
        outcomes: [...outcomes],
        cueMode: cueModeRef.current,
      });
      savingRef.current = false;
      if (!saved.ok) {
        setMessage(saved.error);
        setStageBoth("stopped");
        return;
      }
      onDone();
    },
    [attemptId, camera, onDone, setStageBoth]
  );

  function publish(next: ReactionSessionSnapshot) {
    if (!sameView(snapRef.current, next)) {
      snapRef.current = next;
      setSnap(next);
    }
    if (next.phase === "done" && stageRef.current === "live") void save(next.outcomes);
  }

  function handleFrame(frame: LiveMovementFrame) {
    if (stageRef.current !== "live") return;
    const { state } = frame;
    if (frame.detected) setBodyStatus((prev) => (prev === state.status ? prev : state.status));
    publish(
      sessionRef.current!.frame({
        nowMs: frame.now,
        mediaTimeS: frame.mediaTimeS,
        detected: frame.detected,
        ready: state.status === "ready",
        neutral: isNeutralMovement(state),
        trackingQuality: state.trackingQuality,
        event: frame.event
          ? {
              direction: frame.event.direction,
              startedAtMs: frame.event.startedAtMs,
              confidence: frame.event.confidence,
            }
          : null,
      })
    );
  }

  // The cue time is the first animation frame that draws the cue: this effect
  // runs once the cue is in the page, and the frame callback's timestamp is
  // that frame's start on the same clock as the tracker reads.
  useLayoutEffect(() => {
    if (snap.phase !== "cue") return;
    const id = requestAnimationFrame((ts) => {
      if (cueModeRef.current === "visual_sound") playCueTone(audioRef.current);
      publish(sessionRef.current!.present({ atMs: ts, mediaTimeS: camera.getVideoMediaTimeS() }));
    });
    return () => cancelAnimationFrame(id);
    // publish and camera are stable for this purpose; the effect is keyed to each cue.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.phase, snap.roundIndex]);

  function prepareAudio() {
    if (cueModeRef.current !== "visual_sound") return;
    if (!audioRef.current && typeof window !== "undefined" && "AudioContext" in window) {
      try {
        audioRef.current = new AudioContext();
      } catch {
        audioRef.current = null;
      }
    }
    void audioRef.current?.resume().catch(() => undefined);
  }

  async function turnOnCamera(): Promise<boolean> {
    setMessage(null);
    prepareAudio();
    const error = await camera.start();
    if (error) {
      setMessage(error);
      return false;
    }
    return true;
  }

  async function begin() {
    cueModeRef.current = cueMode;
    setStageBoth("starting");
    const ok = await turnOnCamera();
    if (stageRef.current !== "starting") return;
    if (!ok) {
      setStageBoth("intro");
      return;
    }
    setStageBoth("live");
    publish(sessionRef.current!.start());
  }

  function pause() {
    camera.stop();
    setMessage(null);
    publish(sessionRef.current!.pause());
  }

  async function resume() {
    const ok = await turnOnCamera();
    if (!ok) return;
    publish(sessionRef.current!.resume());
  }

  function retakeStillReading() {
    camera.recalibrate();
    publish(sessionRef.current!.recalibrate());
  }

  function exit() {
    camera.stop();
    setStageBoth("intro");
    onExit?.();
  }

  const live = stage === "live";
  const phase = snap.phase;
  const cue = snap.cue ?? "left";
  const cueUp = live && (phase === "cue" || phase === "go");
  const cameraOn = camera.cameraOn;
  const roundShown = Math.min(snap.roundIndex + 1, MOVE_ROUND_COUNT);

  const big = !live
    ? stage === "saving"
      ? "Saving"
      : "Ready"
    : cueUp
      ? CUE_LABEL[cue]
      : phase === "result" && snap.lastOutcome
        ? moveOutcomeLabel(snap.lastOutcome)
        : phase === "wait"
          ? "Wait"
          : phase === "center"
            ? "Middle"
            : phase === "calibrating"
              ? "Hold still"
              : phase === "paused"
                ? "Paused"
                : "Saving";

  const small = !live
    ? stage === "saving"
      ? "Checking and saving the rounds."
      : (message ?? "Step left, step right or jump to match each cue.")
    : phase === "calibrating"
      ? bodyStatus === "ready" || bodyStatus === "calibrating"
        ? "Taking a still reading. Stand still."
        : "Step back until your shoulders and hips are in the picture."
      : phase === "center"
        ? "Stand still in the middle to start the round."
        : phase === "wait"
          ? "Don't move yet."
          : cueUp
            ? "Move now."
            : phase === "result" && snap.lastOutcome
              ? moveOutcomeDetail(snap.lastOutcome)
              : phase === "paused"
                ? [
                    message,
                    snap.pausedAfterCue
                      ? "That round was stopped after its cue, so it counts as stopped."
                      : null,
                    "Resume when you're ready. You'll take a new still reading first.",
                  ]
                    .filter(Boolean)
                    .join(" ")
                : "Checking and saving the rounds.";

  return (
    <div className="space-y-4">
      <Card flush>
        <div className="space-y-3 p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
              Adults-only beta · live camera · practice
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
            Clear a space about two steps wide, with nothing overhead and nothing to trip on. Prop the
            phone at chest height and stand back until your shoulders and hips are in the picture.
          </p>
          <p className="text-xs text-fg-subtle">
            Small, quick steps are enough. Land softly and stop if anything hurts. Nothing is recorded:
            the camera turns off when the rounds end, when you pause, or when you leave this screen.
          </p>
          <p className="text-xs text-fg-subtle">
            Times are camera-estimated response times. They include the phone&apos;s own camera delay and
            are not laboratory reaction times.
          </p>
        </div>
      </Card>

      <div
        className={`relative flex min-h-[22rem] flex-col items-center justify-center overflow-hidden rounded-sm border px-6 py-16 text-center ${
          cueUp ? "border-signal-red bg-signal-red/10" : "border-edge/70 bg-depth"
        }`}
      >
        <video
          ref={camera.videoRef}
          muted
          playsInline
          className={`absolute right-2 top-2 w-24 -scale-x-100 rounded-sm border border-edge/70 ${
            cameraOn ? "opacity-90" : "hidden"
          }`}
          aria-hidden="true"
        />
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
          Round {roundShown} / {MOVE_ROUND_COUNT}
        </p>
        <p
          data-testid="move-on-cue-big"
          aria-label={cueUp ? CUE_SPOKEN[cue] : undefined}
          className={`mt-6 font-mono text-5xl font-bold uppercase tracking-[0.12em] sm:text-7xl ${
            cueUp ? "text-signal-red" : "text-fg"
          }`}
        >
          {big}
        </p>
        <p data-testid="move-on-cue-small" aria-live="polite" className="mt-4 max-w-xs text-sm text-fg-muted">
          {small}
        </p>
        {snap.outcomes.length > 0 ? (
          <ol className="mt-6 flex flex-wrap justify-center gap-1.5" aria-label="Rounds so far">
            {snap.outcomes.map((outcome, index) => (
              <li
                key={index}
                className={`rounded-sm border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.12em] ${
                  outcome.status === "valid" ? "border-edge-strong text-fg" : "border-edge/70 text-fg-subtle"
                }`}
              >
                {moveOutcomeLabel(outcome)}
              </li>
            ))}
          </ol>
        ) : null}
      </div>

      {stage === "intro" || stage === "starting" ? (
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">Cue</p>
            <div className="flex gap-2" role="radiogroup" aria-label="Cue">
              {(
                [
                  ["visual", "Visual"],
                  ["visual_sound", "Visual + tone"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={cueMode === mode}
                  onClick={() => setCueMode(mode)}
                  className={`flex-1 rounded-sm border px-3 py-2 font-mono text-[11px] uppercase tracking-[0.14em] ${
                    cueMode === mode ? "border-signal-red text-fg" : "border-edge/70 text-fg-subtle"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="text-xs text-fg-subtle">Visual and Visual + tone results are kept on separate boards.</p>
          </div>
          <div className="space-y-1">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">Sensitivity</p>
            <div className="flex gap-2" role="radiogroup" aria-label="Movement sensitivity">
              {(["low", "medium", "high"] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  role="radio"
                  aria-checked={sensitivity === level}
                  onClick={() => setSensitivity(level)}
                  className={`flex-1 rounded-sm border px-3 py-2 font-mono text-[11px] uppercase tracking-[0.14em] ${
                    sensitivity === level ? "border-signal-red text-fg" : "border-edge/70 text-fg-subtle"
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>
          <Button
            type="button"
            variant="primary"
            className="w-full"
            disabled={stage === "starting"}
            onClick={() => void begin()}
          >
            {stage === "starting" ? "Starting camera…" : "Turn on camera"}
          </Button>
          {onExit ? (
            <Button type="button" variant="ghost" className="w-full" onClick={exit}>
              Exit
            </Button>
          ) : null}
        </div>
      ) : null}

      {live && phase === "paused" ? (
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="primary" onClick={() => void resume()}>
            Resume
          </Button>
          <Button type="button" variant="secondary" onClick={exit}>
            Exit
          </Button>
        </div>
      ) : null}

      {live && phase !== "paused" && phase !== "done" ? (
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="secondary" onClick={pause}>
            Pause
          </Button>
          <Button type="button" variant="secondary" onClick={exit}>
            Exit
          </Button>
          {phase === "center" || phase === "wait" || phase === "calibrating" ? (
            <Button type="button" variant="ghost" className="col-span-2" onClick={retakeStillReading}>
              Take the still reading again
            </Button>
          ) : null}
        </div>
      ) : null}

      {stage === "stopped" ? (
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="primary" onClick={() => void save(snap.outcomes)}>
            Try saving again
          </Button>
          <Button type="button" variant="secondary" onClick={exit}>
            Exit
          </Button>
        </div>
      ) : null}
      <MovementDiagnosticsPanel read={camera.getDiagnostics} active={camera.cameraOn} feature="Move on Cue" />
    </div>
  );
}
