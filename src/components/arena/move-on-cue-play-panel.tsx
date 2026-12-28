"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { persistMoveOnCueAttemptAction } from "@/app/app/arena-pack-actions";
import {
  MOVE_HOLD_MS,
  MOVE_RESPONSE_WINDOW_MS,
  MOVE_ROUND_COUNT,
  buildMoveCueRounds,
  isNeutralMovement,
  judgeMove,
  type MoveCue,
  type MoveRoundOutcome,
} from "@/lib/arena/move-on-cue";
import type { LiveMovementSensitivity, LiveMovementStatus } from "@/lib/capture/live-movement";
import { toContractV1Event } from "@/lib/capture/movement-engine";
import { MovementDiagnosticsPanel } from "@/components/arena/movement-diagnostics-panel";
import { useLiveMovementCamera, type LiveMovementFrame } from "@/components/arena/use-live-movement-camera";

type Phase =
  | "intro"
  | "starting"
  | "calibrating"
  | "center"
  | "wait"
  | "go"
  | "result"
  | "saving"
  | "stopped";

const CUE_LABEL: Record<MoveCue, string> = {
  left: "← Left",
  right: "Right →",
  up: "↑ Jump",
  down: "↓ Squat",
};

function outcomeLabel(outcome: MoveRoundOutcome): string {
  switch (outcome.status) {
    case "valid":
      return `${outcome.reactionMs} ms`;
    case "false_start":
      return "Too early";
    case "wrong_move":
      return "Wrong way";
    case "no_move":
      return "Missed";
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

export function MoveOnCuePlayPanel({
  attemptId,
  onDone,
}: {
  attemptId: string;
  onDone: () => void;
}) {
  const rounds = useMemo(() => buildMoveCueRounds(attemptId), [attemptId]);
  const [phase, setPhase] = useState<Phase>("intro");
  const [message, setMessage] = useState<string | null>(null);
  const [sensitivity, setSensitivity] = useState<LiveMovementSensitivity>("medium");
  const [bodyStatus, setBodyStatus] = useState<LiveMovementStatus>("no_body");
  const [roundIndex, setRoundIndex] = useState(0);
  const [lastOutcome, setLastOutcome] = useState<MoveRoundOutcome | null>(null);

  const phaseRef = useRef<Phase>("intro");
  const outcomesRef = useRef<MoveRoundOutcome[]>([]);
  const waitEndsRef = useRef(0);
  const cueAtRef = useRef<number | null>(null);
  const holdEndsRef = useRef(0);
  const audioRef = useRef<AudioContext | null>(null);
  const savingRef = useRef(false);

  const setPhaseBoth = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const recordOutcome = useCallback(
    (outcome: MoveRoundOutcome, now: number) => {
      outcomesRef.current = [...outcomesRef.current, outcome];
      setLastOutcome(outcome);
      setRoundIndex(outcomesRef.current.length);
      cueAtRef.current = null;
      holdEndsRef.current = now + MOVE_HOLD_MS;
      setPhaseBoth("result");
    },
    [setPhaseBoth]
  );

  const camera = useLiveMovementCamera({
    sensitivity,
    onInterrupted: (reason) => {
      if (savingRef.current) return;
      outcomesRef.current = [];
      setMessage(reason);
      setPhaseBoth("stopped");
    },
    onFrame: (frame: LiveMovementFrame) => handleFrame(frame),
  });

  const save = useCallback(
    async (outcomes: MoveRoundOutcome[]) => {
      if (savingRef.current) return;
      savingRef.current = true;
      camera.stop();
      setPhaseBoth("saving");
      const saved = await persistMoveOnCueAttemptAction({ attemptId, outcomes });
      savingRef.current = false;
      if (!saved.ok) {
        setMessage(saved.error);
        setPhaseBoth("stopped");
        return;
      }
      onDone();
    },
    [attemptId, camera, onDone, setPhaseBoth]
  );

  function handleFrame({ state, now, detected, event: engineEvent }: LiveMovementFrame) {
    if (detected) setBodyStatus((prev) => (prev === state.status ? prev : state.status));
    const current = phaseRef.current;
    const ready = state.status === "ready";
    // Movement engine v2: one move per change, a squat held 200 ms, timed from its start.
    // A long gap out of view starts the moves from scratch, so no move carries over it.
    const event = engineEvent ? toContractV1Event(engineEvent) : null;
    const move: MoveCue | null = event?.move ?? null;

    if (current === "calibrating") {
      if (ready) setPhaseBoth("center");
      return;
    }
    if (current === "center") {
      // Each round starts from standing still in the middle.
      if (ready && isNeutralMovement(state)) {
        const round = rounds[outcomesRef.current.length];
        if (!round) return;
        waitEndsRef.current = now + round.delayMs;
        setPhaseBoth("wait");
      }
      return;
    }
    if (current === "wait") {
      if (!ready) {
        // Out of view: start the round again once the body is back.
        setPhaseBoth("center");
        return;
      }
      if (move) {
        recordOutcome({ status: "false_start" }, now);
        return;
      }
      if (now >= waitEndsRef.current) {
        cueAtRef.current = now;
        playCueTone(audioRef.current);
        setPhaseBoth("go");
      }
      return;
    }
    if (current === "go") {
      const round = rounds[outcomesRef.current.length];
      if (!round) return;
      if (move) {
        recordOutcome(
          judgeMove({ cue: round.cue, cueAtMs: cueAtRef.current, move, moveAtMs: event?.atMs ?? now }),
          now
        );
        return;
      }
      if (cueAtRef.current != null && now - cueAtRef.current > MOVE_RESPONSE_WINDOW_MS) {
        recordOutcome({ status: "no_move" }, now);
      }
      return;
    }
    if (current === "result" && now >= holdEndsRef.current) {
      if (outcomesRef.current.length >= MOVE_ROUND_COUNT) {
        void save(outcomesRef.current);
        return;
      }
      setPhaseBoth("center");
    }
  }

  async function begin() {
    setMessage(null);
    outcomesRef.current = [];
    setRoundIndex(0);
    setLastOutcome(null);
    if (!audioRef.current && typeof window !== "undefined" && "AudioContext" in window) {
      try {
        audioRef.current = new AudioContext();
      } catch {
        audioRef.current = null;
      }
    }
    void audioRef.current?.resume().catch(() => undefined);
    setPhaseBoth("starting");
    const error = await camera.start();
    if (error) {
      if (phaseRef.current === "starting") {
        setMessage(error);
        setPhaseBoth("intro");
      }
      return;
    }
    if (phaseRef.current === "starting") setPhaseBoth("calibrating");
  }

  const cue = rounds[Math.min(roundIndex, MOVE_ROUND_COUNT - 1)]?.cue ?? "left";
  const cameraOn = camera.cameraOn;

  const big =
    phase === "go"
      ? CUE_LABEL[cue]
      : phase === "result" && lastOutcome
        ? outcomeLabel(lastOutcome)
        : phase === "wait"
          ? "Wait"
          : phase === "center"
            ? "Middle"
            : phase === "calibrating"
              ? "Hold still"
              : phase === "saving"
                ? "Saving"
                : "Ready";

  const small =
    phase === "calibrating"
      ? bodyStatus === "ready" || bodyStatus === "calibrating"
        ? "Taking a still reading."
        : "Step back until your shoulders and hips are in the picture."
      : phase === "center"
        ? "Stand still in the middle to start the round."
        : phase === "wait"
          ? "Don't move yet."
          : phase === "go"
            ? "Move now."
            : phase === "saving"
              ? "Checking and saving the rounds."
              : (message ?? "Step left or right, jump, or squat to match each cue.");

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
            Clear a space about two steps wide, with nothing overhead. Prop the phone at chest height
            and stand back until your shoulders and hips are in the picture.
          </p>
          <p className="text-xs text-fg-subtle">
            Nothing is recorded. The camera turns off when the rounds end or you leave this screen.
          </p>
        </div>
      </Card>

      <div className="relative flex min-h-[22rem] flex-col items-center justify-center overflow-hidden rounded-sm border border-edge/70 bg-depth px-6 py-16 text-center">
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
          Round {Math.min(roundIndex + 1, MOVE_ROUND_COUNT)} / {MOVE_ROUND_COUNT}
        </p>
        <p
          data-testid="move-on-cue-big"
          className={`mt-6 font-mono text-5xl font-bold uppercase tracking-[0.12em] ${
            phase === "go" ? "text-signal-red" : "text-fg"
          }`}
        >
          {big}
        </p>
        <p className="mt-4 max-w-xs text-sm text-fg-muted">{small}</p>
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
                  sensitivity === level ? "border-signal-red text-fg" : "border-edge/70 text-fg-subtle"
                }`}
              >
                {level}
              </button>
            ))}
          </div>
          <Button type="button" variant="primary" className="w-full" onClick={() => void begin()}>
            {phase === "stopped" ? "Turn on camera and start again" : "Turn on camera"}
          </Button>
        </div>
      ) : phase !== "saving" ? (
        <Button type="button" variant="secondary" className="w-full" onClick={() => camera.recalibrate()}>
          Take the still reading again
        </Button>
      ) : null}
      <MovementDiagnosticsPanel read={camera.getDiagnostics} active={camera.cameraOn} />
    </div>
  );
}
