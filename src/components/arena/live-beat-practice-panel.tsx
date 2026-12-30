"use client";

import { useCallback, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  LIVE_BEAT_BPMS,
  LIVE_BEAT_COUNT_IN_BEATS,
  LIVE_BEAT_SET_SECONDS,
  createLiveRepCounter,
  liveBeatConfig,
  summarizeLiveBeat,
  type LiveBeatBpm,
  type LiveBeatSummary,
} from "@/lib/game/live-beat";
import { effectiveBeatIntervalMs } from "@/lib/game/beat-sync";
import type { LiveMovementSensitivity } from "@/lib/capture/live-movement";
import { MovementDiagnosticsPanel } from "@/components/arena/movement-diagnostics-panel";
import { useLiveMovementCamera, type LiveMovementFrame } from "@/components/arena/use-live-movement-camera";

type Phase = "intro" | "starting" | "calibrating" | "set" | "done" | "stopped";

/** Schedules a click track. Returns the performance.now() time of beat 0 and a stop function. */
function startClickTrack(context: AudioContext, bpm: number, beats: number): { originMs: number; stop: () => void } {
  const interval = effectiveBeatIntervalMs(bpm) / 1000;
  const lead = 0.5;
  const startAt = context.currentTime + lead;
  const latency = (context.outputLatency || 0) + (context.baseLatency || 0);
  const originMs = performance.now() + (lead + latency) * 1000;
  const nodes: OscillatorNode[] = [];
  for (let i = 0; i < beats; i += 1) {
    const osc = context.createOscillator();
    const gain = context.createGain();
    const at = startAt + i * interval;
    osc.frequency.value = i < LIVE_BEAT_COUNT_IN_BEATS ? 660 : i % 4 === 0 ? 1_000 : 800;
    gain.gain.setValueAtTime(0.3, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.08);
    osc.connect(gain).connect(context.destination);
    osc.start(at);
    osc.stop(at + 0.1);
    nodes.push(osc);
  }
  return {
    originMs,
    stop: () => {
      for (const node of nodes) {
        try {
          node.stop();
        } catch {
          /* already stopped */
        }
      }
    },
  };
}

export function LiveBeatPracticePanel() {
  const [phase, setPhase] = useState<Phase>("intro");
  const [bpm, setBpm] = useState<LiveBeatBpm>(72);
  const [sensitivity, setSensitivity] = useState<LiveMovementSensitivity>("medium");
  const [message, setMessage] = useState<string | null>(null);
  const [live, setLive] = useState<{ seconds: number; reps: number; onBeat: number }>({
    seconds: LIVE_BEAT_SET_SECONDS,
    reps: 0,
    onBeat: 0,
  });
  const [summary, setSummary] = useState<LiveBeatSummary | null>(null);
  const [inView, setInView] = useState(true);

  const phaseRef = useRef<Phase>("intro");
  const audioRef = useRef<AudioContext | null>(null);
  const clickRef = useRef<{ originMs: number; stop: () => void } | null>(null);
  const counterRef = useRef<ReturnType<typeof createLiveRepCounter> | null>(null);
  const repsRef = useRef<number[]>([]);
  const setEndsRef = useRef(0);
  const shownRef = useRef("");

  const setPhaseBoth = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const stopClicks = useCallback(() => {
    clickRef.current?.stop();
    clickRef.current = null;
  }, []);

  const camera = useLiveMovementCamera({
    sensitivity,
    onInterrupted: (reason) => {
      stopClicks();
      setMessage(reason);
      setPhaseBoth("stopped");
    },
    onFrame: (frame) => handleFrame(frame),
  });

  function beginSet(now: number) {
    const context = audioRef.current;
    const beatMs = effectiveBeatIntervalMs(bpm);
    const totalBeats = LIVE_BEAT_COUNT_IN_BEATS + Math.ceil((LIVE_BEAT_SET_SECONDS * 1000) / beatMs);
    const track = context
      ? startClickTrack(context, bpm, totalBeats)
      : { originMs: now + 500, stop: () => undefined };
    clickRef.current = track;
    counterRef.current = createLiveRepCounter(bpm);
    repsRef.current = [];
    const scoredFrom = track.originMs + LIVE_BEAT_COUNT_IN_BEATS * beatMs;
    setEndsRef.current = scoredFrom + LIVE_BEAT_SET_SECONDS * 1000;
    setPhaseBoth("set");
  }

  function handleFrame({ state, now, detected }: LiveMovementFrame) {
    const current = phaseRef.current;
    if (current === "calibrating") {
      if (state.status === "ready") beginSet(now);
      return;
    }
    if (current !== "set" || !clickRef.current) return;
    const beatMs = effectiveBeatIntervalMs(bpm);
    const scoredFrom = clickRef.current.originMs + LIVE_BEAT_COUNT_IN_BEATS * beatMs;
    if (detected) {
      setInView((prev) => (prev === (state.status === "ready") ? prev : state.status === "ready"));
      if (state.status === "ready") {
        const rep = counterRef.current?.update(state.squat, now) ?? null;
        if (rep != null && rep >= scoredFrom - beatMs / 2) repsRef.current.push(rep);
      }
    }
    const cfg = liveBeatConfig(bpm, clickRef.current.originMs);
    const seconds = Math.max(0, Math.ceil((setEndsRef.current - now) / 1000));
    const reps = repsRef.current.length;
    const key = `${seconds}:${reps}`;
    if (key !== shownRef.current) {
      shownRef.current = key;
      setLive({ seconds: Math.min(LIVE_BEAT_SET_SECONDS, seconds), reps, onBeat: summarizeLiveBeat(repsRef.current, cfg).onBeatScore });
    }
    if (now >= setEndsRef.current) {
      camera.stop();
      stopClicks();
      setSummary(summarizeLiveBeat(repsRef.current, cfg));
      setPhaseBoth("done");
    }
  }

  async function begin() {
    setMessage(null);
    setSummary(null);
    shownRef.current = "";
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

  function end() {
    camera.stop();
    stopClicks();
    setMessage("Set stopped. The camera is off.");
    setPhaseBoth("stopped");
  }

  const cameraOn = camera.cameraOn;

  return (
    <div className="space-y-4">
      <Card flush>
        <div className="space-y-3 p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
              Live Beat · practice · adults-only beta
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
            Squat to the click for {LIVE_BEAT_SET_SECONDS} seconds and see how close each rep lands to the
            beat. Clear a space around you, prop the phone at chest height and stand back until your
            shoulders and hips are in the picture.
          </p>
          <p className="text-xs text-fg-subtle">
            Nothing is recorded or saved. This is a live estimate for practice; an uploaded clip is still
            the Beat Drop grade.
          </p>
        </div>
      </Card>

      <div className="relative flex min-h-[18rem] flex-col items-center justify-center overflow-hidden rounded-sm border border-edge/70 bg-depth px-6 py-12 text-center">
        <video
          ref={camera.videoRef}
          muted
          playsInline
          className={`absolute right-2 top-2 w-24 -scale-x-100 rounded-sm border border-edge/70 ${
            cameraOn ? "opacity-90" : "hidden"
          }`}
          aria-hidden="true"
        />
        {phase === "set" ? (
          <>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
              {live.seconds}s · {bpm} BPM
            </p>
            <p data-testid="live-beat-reps" className="mt-4 font-mono text-6xl font-bold tabular-nums text-fg">
              {live.reps}
            </p>
            <p className="mt-2 text-sm text-fg-muted">reps · on beat {live.onBeat}</p>
            {!inView ? <p className="mt-3 text-sm text-signal-red">Step back into the picture.</p> : null}
          </>
        ) : phase === "done" && summary ? (
          <>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">Set done</p>
            <p className="mt-4 font-mono text-6xl font-bold tabular-nums text-fg">{summary.onBeatScore}</p>
            <p className="mt-2 text-sm text-fg-muted">
              on beat · {summary.reps} reps
              {summary.averageMissMs != null ? ` · ${Math.round(summary.averageMissMs)} ms off the beat on average` : ""}
            </p>
          </>
        ) : (
          <>
            <p className="font-mono text-5xl font-bold uppercase tracking-[0.12em] text-fg">
              {phase === "calibrating" ? "Hold still" : phase === "starting" ? "Camera" : "Ready"}
            </p>
            <p className="mt-4 max-w-xs text-sm text-fg-muted">
              {phase === "calibrating"
                ? "Taking a still reading. The click starts with a four-beat count-in."
                : (message ?? "Pick a tempo, then turn on the camera.")}
            </p>
          </>
        )}
      </div>

      {phase === "intro" || phase === "stopped" || phase === "done" ? (
        <div className="space-y-3">
          <div className="flex gap-2" role="group" aria-label="Tempo">
            {LIVE_BEAT_BPMS.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setBpm(value)}
                className={`flex-1 rounded-sm border px-2 py-2 font-mono text-[11px] tabular-nums ${
                  bpm === value ? "border-signal-red text-fg" : "border-edge/70 text-fg-subtle"
                }`}
              >
                {value}
              </button>
            ))}
          </div>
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
            {phase === "intro" ? "Turn on camera" : "Turn on camera and go again"}
          </Button>
        </div>
      ) : (
        <Button type="button" variant="secondary" className="w-full" onClick={end}>
          Stop and turn off camera
        </Button>
      )}
      <MovementDiagnosticsPanel read={camera.getDiagnostics} active={camera.cameraOn} feature="Live Beat practice" />
    </div>
  );
}
