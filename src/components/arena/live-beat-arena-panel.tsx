"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { normalizeTrustedAutomaticBpm } from "@/lib/music/bpm-training";
import { createLiveBeatTimeline, type LiveBeatTick, type LiveBeatTimeline } from "@/lib/game/live-beat-clock";
import {
  createLiveBeatJudge,
  type LiveBeatJudge,
  type LiveBeatJudgement,
  type LiveBeatResults,
} from "@/lib/game/live-beat-judge";
import {
  LIVE_BEAT_MOVEMENTS,
  LIVE_BEAT_UNSUPPORTED_MOVEMENTS,
  createLiveBeatMovementMachine,
  type LiveBeatMovementId,
  type LiveBeatMovementMachine,
} from "@/lib/game/live-beat-movements";
import { LIVE_BEAT_BPMS, LIVE_BEAT_COUNT_IN_BEATS, LIVE_BEAT_SET_SECONDS } from "@/lib/game/live-beat";
import { effectiveBeatIntervalMs } from "@/lib/game/beat-sync";
import type { LiveMovementSensitivity } from "@/lib/capture/live-movement";
import type { TrackingQuality } from "@/lib/capture/movement-engine";
import { MovementDiagnosticsPanel } from "@/components/arena/movement-diagnostics-panel";
import { useLiveMovementCamera, type LiveMovementFrame } from "@/components/arena/use-live-movement-camera";
import { createLiveBeatClickTrack, type LiveBeatClickTrack } from "@/components/arena/live-beat-click-track";

/**
 * Live Beat v2: move to the click with the live camera and see each rep's
 * timing at once. Practice only: nothing is recorded or saved, and an
 * uploaded clip stays the official grade.
 */

export type LiveBeatGame = "beat-drop" | "just-lift";

type Phase = "setup" | "starting" | "calibrating" | "set" | "paused" | "done";

type LiveView = {
  reps: number;
  streak: number;
  call: LiveBeatJudgement | null;
  callId: number;
  countIn: number | null;
  beatsLeft: number;
  tracking: TrackingQuality | "off";
  inView: boolean;
  upcoming: { id: number; target: boolean }[];
};

const EMPTY_VIEW: LiveView = {
  reps: 0,
  streak: 0,
  call: null,
  callId: 0,
  countIn: null,
  beatsLeft: 0,
  tracking: "off",
  inView: true,
  upcoming: [],
};

export const LIVE_BEAT_COPY = {
  estimate: "Live estimate from the camera. Your uploaded clip is still the official grade.",
  noSave: "Nothing is recorded or saved.",
  timing: "Timing only. It says when each rep landed, not how well it was done.",
  audioStopped: "The sound stopped, maybe a call or another app. Tap Resume for a new count-in.",
} as const;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function callLabel(judgement: LiveBeatJudgement | null): { text: string; detail: string; tone: string } | null {
  if (!judgement) return null;
  if (judgement.kind === "unscored") {
    const detail =
      judgement.reason === "low_tracking"
        ? "Tracking was weak, so this rep isn't timed"
        : judgement.reason === "duplicate"
          ? "That beat already has a rep"
          : "Not near a beat";
    return { text: "Not timed", detail, tone: "text-vanta-ash" };
  }
  const ms = Math.round(Math.abs(judgement.deviationMs));
  if (judgement.call === "on_time") return { text: "On time", detail: `${ms} ms`, tone: "text-vanta-cyan" };
  if (judgement.call === "early") return { text: "Early", detail: `${ms} ms early`, tone: "text-signal-red" };
  return { text: "Late", detail: `${ms} ms late`, tone: "text-signal-red" };
}

const TRACKING_COPY: Record<LiveView["tracking"], { label: string; tone: string }> = {
  good: { label: "Tracking good", tone: "text-vanta-cyan" },
  low: { label: "Tracking weak", tone: "text-vanta-ash" },
  lost: { label: "Tracking lost", tone: "text-signal-red" },
  off: { label: "Tracking off", tone: "text-fg-subtle" },
};

export function LiveBeatArenaPanel({
  game,
  defaultMovement = "squat",
  defaultBpm = 72,
  allowedMovements,
}: {
  game: LiveBeatGame;
  defaultMovement?: LiveBeatMovementId;
  defaultBpm?: number;
  /** Limit the choice, for example to the Just Lift exercise picked. All three when left out. */
  allowedMovements?: readonly LiveBeatMovementId[];
}) {
  const movementChoices = allowedMovements?.length
    ? allowedMovements
    : (Object.keys(LIVE_BEAT_MOVEMENTS) as LiveBeatMovementId[]);
  const [phase, setPhase] = useState<Phase>("setup");
  const [movement, setMovement] = useState<LiveBeatMovementId>(
    movementChoices.includes(defaultMovement) ? defaultMovement : movementChoices[0]!
  );
  const [bpm, setBpm] = useState<number>(normalizeTrustedAutomaticBpm(defaultBpm) ?? 72);
  const [songBpm, setSongBpm] = useState("");
  const [everyOther, setEveryOther] = useState(false);
  const [halfClicks, setHalfClicks] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [sensitivity, setSensitivity] = useState<LiveMovementSensitivity>("medium");
  const [message, setMessage] = useState<string | null>(null);
  const [view, setView] = useState<LiveView>(EMPTY_VIEW);
  const [results, setResults] = useState<LiveBeatResults | null>(null);

  useEffect(() => setReducedMotion(prefersReducedMotion()), []);

  const phaseRef = useRef<Phase>("setup");
  const audioRef = useRef<AudioContext | null>(null);
  const timelineRef = useRef<LiveBeatTimeline | null>(null);
  const trackRef = useRef<LiveBeatClickTrack | null>(null);
  const machineRef = useRef<LiveBeatMovementMachine | null>(null);
  const judgeRef = useRef<LiveBeatJudge | null>(null);
  const pausesRef = useRef(0);
  const callIdRef = useRef(0);
  const previewRef = useRef<LiveBeatJudgement | null>(null);
  const trackingOkRef = useRef(true);
  const shownRef = useRef("");
  const ringRef = useRef<HTMLDivElement | null>(null);
  const flashRef = useRef<HTMLDivElement | null>(null);
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;

  const setPhaseBoth = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const finish = useCallback(
    (endedEarly: boolean, note: string | null) => {
      trackRef.current?.stop();
      trackRef.current = null;
      const judge = judgeRef.current;
      const timeline = timelineRef.current;
      if (judge && timeline) {
        judge.closeUpTo(performance.now());
        setResults(
          judge.results({ clockDriftMs: timeline.maxDriftMs(), pauses: pausesRef.current, endedEarly })
        );
      }
      setMessage(note);
      setPhaseBoth("done");
    },
    [setPhaseBoth]
  );

  const pause = useCallback(
    (note: string | null) => {
      if (phaseRef.current !== "set") return;
      trackRef.current?.pause();
      machineRef.current?.reset();
      pausesRef.current += 1;
      setMessage(note);
      setPhaseBoth("paused");
    },
    [setPhaseBoth]
  );

  const camera = useLiveMovementCamera({
    sensitivity,
    onInterrupted: (reason) => {
      if (phaseRef.current === "set" || phaseRef.current === "paused") finish(true, reason);
      else {
        trackRef.current?.stop();
        setMessage(reason);
        setPhaseBoth("setup");
      }
    },
    onFrame: (frame) => handleFrame(frame),
  });

  function beginSet() {
    const beatMs = effectiveBeatIntervalMs(bpm);
    const scoredBeats = Math.max(4, Math.ceil((LIVE_BEAT_SET_SECONDS * 1000) / beatMs));
    const timeline = createLiveBeatTimeline({
      bpm,
      countInBeats: LIVE_BEAT_COUNT_IN_BEATS,
      scoredBeats,
      targetEveryBeats: everyOther ? 2 : 1,
      subdivision: halfClicks ? 2 : 1,
    });
    timelineRef.current = timeline;
    machineRef.current = createLiveBeatMovementMachine(movement);
    judgeRef.current = createLiveBeatJudge({
      movement,
      bpm,
      beatIntervalMs: timeline.beatIntervalMs,
      targetIntervalMs: timeline.targetIntervalMs,
      targets: () => timeline.targets(),
    });
    pausesRef.current = 0;
    trackingOkRef.current = true;
    const context = audioRef.current;
    if (!context) {
      finish(true, "Sound isn't available in this browser, so Live Beat can't play the click.");
      return;
    }
    const track = createLiveBeatClickTrack(context, timeline, {
      onInterrupted: () => pause(LIVE_BEAT_COPY.audioStopped),
    });
    trackRef.current = track;
    track.start();
    setPhaseBoth("set");
  }

  function paintBeat(now: number, ticks: readonly LiveBeatTick[], timeline: LiveBeatTimeline) {
    const ring = ringRef.current;
    const flash = flashRef.current;
    if (!ring || !flash) return;
    const next = ticks.find((tick) => tick.performanceMs >= now - 60 && tick.kind !== "sub");
    const previous = [...ticks].reverse().find((tick) => tick.performanceMs <= now && tick.kind !== "sub");
    const sinceBeat = previous ? now - previous.performanceMs : Infinity;
    flash.style.opacity = sinceBeat < 140 ? "1" : "0";
    if (reducedRef.current || !next) {
      ring.style.transform = "scale(1)";
      return;
    }
    const until = Math.max(0, next.performanceMs - now);
    const progress = Math.min(1, until / timeline.beatIntervalMs);
    ring.style.transform = `scale(${1 + progress * 0.9})`;
    ring.style.opacity = next.target || next.kind === "count_in" ? "1" : "0.35";
  }

  function handleFrame({ state, event, now, detected }: LiveMovementFrame) {
    const current = phaseRef.current;
    if (current === "calibrating") {
      if (state.status === "ready") beginSet();
      return;
    }
    if (current !== "set" && current !== "paused") return;
    const timeline = timelineRef.current;
    const machine = machineRef.current;
    const judge = judgeRef.current;
    const track = trackRef.current;
    if (!timeline || !machine || !judge || !track) return;
    const ticks = track.ticks();
    if (current === "set") paintBeat(now, ticks, timeline);

    const inScoring = timeline.scoringRanges().some((r) => now >= r.fromMs && now <= r.toMs);
    if (current === "set" && detected) {
      const ok = state.status === "ready" && state.trackingQuality !== "lost";
      if (!ok && trackingOkRef.current && inScoring) judge.addTrackingInterruption();
      trackingOkRef.current = ok;
      const hadPending = machine.pendingRep() != null;
      const out = machine.update({ state, event, now });
      if (out.rejection) judge.addRejection(out.rejection);
      if (out.rep) judge.addRep(out.rep);
      const pendingRep = machine.pendingRep();
      // Show the call the moment the required phase is reached, on the beat;
      // the rep counts once it's finished.
      if (pendingRep && !hadPending) {
        previewRef.current = judge.preview(pendingRep);
        callIdRef.current += 1;
      } else if (out.rep || (out.rejection && previewRef.current)) {
        // The rep finished (its call stays), or it was dropped after its early call.
        previewRef.current = null;
        callIdRef.current += 1;
      }
    }
    if (current === "set") {
      // A beat stays open while a rep that could land on it is still in progress.
      const pendingAnchor = machine.pendingAnchorMs();
      judge.closeUpTo(pendingAnchor != null ? Math.min(now, pendingAnchor) : now);
    }

    const upcoming = ticks
      .filter((tick) => tick.kind === "beat" && tick.performanceMs > now)
      .slice(0, 4)
      .map((tick) => ({ id: tick.id, target: tick.target }));
    const countInTicks = ticks.filter((tick) => tick.kind === "count_in" && tick.segment === timeline.segments() - 1);
    const firstScored = ticks.find((tick) => tick.kind === "beat" && tick.segment === timeline.segments() - 1);
    let countIn: number | null = null;
    if (current === "set" && countInTicks.length > 0 && (!firstScored || now < firstScored.performanceMs - 60)) {
      const heard = countInTicks.filter((tick) => tick.performanceMs <= now).length;
      countIn = heard === 0 ? null : LIVE_BEAT_COUNT_IN_BEATS - heard + 1;
    }
    const scoredTotal = Math.max(4, Math.ceil((LIVE_BEAT_SET_SECONDS * 1000) / timeline.beatIntervalMs));
    const heardScored = ticks.filter((tick) => tick.kind === "beat" && tick.performanceMs <= now).length;
    const records = judge.records().filter((r) => !(r.judgement.kind === "unscored" && r.judgement.reason === "off_grid"));
    const next: LiveView = {
      reps: records.length,
      streak: judge.streak,
      call: previewRef.current ?? judge.lastJudgement,
      callId: callIdRef.current,
      countIn,
      beatsLeft: Math.max(0, scoredTotal - heardScored),
      tracking: state.trackingQuality,
      inView: state.status === "ready",
      upcoming,
    };
    const key = `${next.reps}:${next.streak}:${next.callId}:${next.countIn}:${next.beatsLeft}:${next.tracking}:${next.inView}:${upcoming.map((u) => u.id).join(",")}`;
    if (key !== shownRef.current) {
      shownRef.current = key;
      setView(next);
    }

    const endsAt = timeline.endsAtMs();
    if (current === "set" && endsAt != null && now >= endsAt) {
      camera.stop();
      finish(false, null);
    }
  }

  async function begin() {
    setMessage(null);
    setResults(null);
    setView(EMPTY_VIEW);
    shownRef.current = "";
    callIdRef.current = 0;
    previewRef.current = null;
    if (!audioRef.current && typeof window !== "undefined" && "AudioContext" in window) {
      try {
        audioRef.current = new AudioContext();
      } catch {
        audioRef.current = null;
      }
    }
    // Unlocks sound on phones: this runs inside the tap.
    void audioRef.current?.resume().catch(() => undefined);
    setPhaseBoth("starting");
    const error = await camera.start();
    if (error) {
      if (phaseRef.current === "starting") {
        setMessage(error);
        setPhaseBoth("setup");
      }
      return;
    }
    if (phaseRef.current === "starting") setPhaseBoth("calibrating");
  }

  function resume() {
    if (phaseRef.current !== "paused") return;
    void audioRef.current?.resume().catch(() => undefined);
    trackRef.current?.resume();
    setMessage(null);
    setPhaseBoth("set");
  }

  function stopSet() {
    camera.stop();
    if (phaseRef.current === "set" || phaseRef.current === "paused") finish(true, "Set stopped. The camera is off.");
    else {
      trackRef.current?.stop();
      setMessage("The camera is off.");
      setPhaseBoth("setup");
    }
  }

  function applySongBpm(raw: string) {
    setSongBpm(raw);
    const value = normalizeTrustedAutomaticBpm(Number(raw));
    if (value != null) setBpm(value);
  }

  const cameraOn = camera.cameraOn;
  const definition = LIVE_BEAT_MOVEMENTS[movement];
  const shownCall = callLabel(view.call);
  const tracking = TRACKING_COPY[cameraOn ? view.tracking : "off"];
  const live = phase === "set" || phase === "paused";

  return (
    <div className="space-y-4" data-testid="live-beat-arena" data-game={game}>
      <div className="flex items-center justify-between gap-3">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
          Live Beat · {game === "just-lift" ? "Just Lift" : "Beat Drop"} · practice · adults beta
        </p>
        <p
          role="status"
          data-testid="live-beat-camera"
          className={`font-mono text-[11px] uppercase tracking-[0.16em] ${cameraOn ? "text-signal-red" : "text-fg-subtle"}`}
        >
          {cameraOn ? "● Camera on" : "Camera off"}
        </p>
      </div>

      {phase === "setup" ? (
        <Card flush>
          <div className="space-y-4 p-5">
            <div className="space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">Movement</p>
              <div className="grid grid-cols-1 gap-2" role="group" aria-label="Movement">
                {movementChoices.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setMovement(id)}
                    aria-pressed={movement === id}
                    className={`rounded-sm border px-3 py-3 text-left ${
                      movement === id ? "border-signal-red text-fg" : "border-edge/70 text-fg-muted"
                    }`}
                  >
                    <span className="block font-mono text-sm uppercase tracking-[0.12em]">{LIVE_BEAT_MOVEMENTS[id].label}</span>
                    <span className="mt-1 block text-xs text-fg-subtle">{LIVE_BEAT_MOVEMENTS[id].instruction}</span>
                  </button>
                ))}
              </div>
              <p className="text-xs text-fg-subtle">
                Timed at: {definition.anchor} {definition.limits}
              </p>
              <details className="text-xs text-fg-subtle">
                <summary className="cursor-pointer">Not available live yet</summary>
                <ul className="mt-2 space-y-1" data-testid="live-beat-unsupported">
                  {LIVE_BEAT_UNSUPPORTED_MOVEMENTS.map((m) => (
                    <li key={m.id}>
                      {m.label}: {m.reason}
                    </li>
                  ))}
                </ul>
              </details>
            </div>

            <div className="space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">Tempo · {bpm} BPM</p>
              <div className="flex gap-2" role="group" aria-label="Tempo">
                {LIVE_BEAT_BPMS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      setBpm(value);
                      setSongBpm("");
                    }}
                    className={`flex-1 rounded-sm border px-2 py-2 font-mono text-[11px] tabular-nums ${
                      bpm === value ? "border-signal-red text-fg" : "border-edge/70 text-fg-subtle"
                    }`}
                  >
                    {value}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-xs text-fg-subtle">
                A song&apos;s BPM
                <input
                  inputMode="decimal"
                  value={songBpm}
                  onChange={(e) => applySongBpm(e.target.value)}
                  placeholder="e.g. 128"
                  className="w-20 rounded-sm border border-edge/70 bg-transparent px-2 py-1 font-mono text-fg"
                />
              </label>
              <p className="text-xs text-fg-subtle">
                A song&apos;s BPM sets the tempo only. The beat you move to is Vanta&apos;s click, because a BPM alone
                doesn&apos;t say where a song&apos;s beats fall.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={everyOther}
                onClick={() => setEveryOther((v) => !v)}
                className={`rounded-sm border px-2 py-2 font-mono text-[11px] uppercase tracking-[0.12em] ${
                  everyOther ? "border-signal-red text-fg" : "border-edge/70 text-fg-subtle"
                }`}
              >
                {everyOther ? "Rep every other beat" : "Rep every beat"}
              </button>
              <button
                type="button"
                aria-pressed={halfClicks}
                onClick={() => setHalfClicks((v) => !v)}
                className={`rounded-sm border px-2 py-2 font-mono text-[11px] uppercase tracking-[0.12em] ${
                  halfClicks ? "border-signal-red text-fg" : "border-edge/70 text-fg-subtle"
                }`}
              >
                {halfClicks ? "Half-beat clicks on" : "Half-beat clicks off"}
              </button>
              <button
                type="button"
                aria-pressed={reducedMotion}
                onClick={() => setReducedMotion((v) => !v)}
                className={`rounded-sm border px-2 py-2 font-mono text-[11px] uppercase tracking-[0.12em] ${
                  reducedMotion ? "border-signal-red text-fg" : "border-edge/70 text-fg-subtle"
                }`}
              >
                {reducedMotion ? "Reduced motion on" : "Reduced motion off"}
              </button>
              <div className="flex gap-1" role="group" aria-label="Movement sensitivity">
                {(["low", "medium", "high"] as const).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setSensitivity(level)}
                    className={`flex-1 rounded-sm border px-1 py-2 font-mono text-[10px] uppercase ${
                      sensitivity === level ? "border-signal-red text-fg" : "border-edge/70 text-fg-subtle"
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>

            <p className="text-xs text-fg-subtle">
              Prop the phone at chest height, 2 to 3 metres away, and stand back until your shoulders and hips are in
              the picture. {LIVE_BEAT_COPY.noSave}
            </p>
            {message ? <p className="text-sm text-signal-red">{message}</p> : null}
            <Button type="button" variant="primary" className="w-full" onClick={() => void begin()}>
              Turn on camera
            </Button>
          </div>
        </Card>
      ) : null}

      <div
        className={`relative overflow-hidden rounded-sm border border-edge/70 bg-vanta-black ${phase === "setup" ? "hidden" : ""}`}
        style={{ minHeight: "28rem" }}
      >
        <video
          ref={camera.videoRef}
          muted
          playsInline
          className={`absolute right-2 top-2 w-20 -scale-x-100 rounded-sm border border-edge/70 ${cameraOn ? "opacity-80" : "hidden"}`}
          aria-hidden="true"
        />
        {live ? (
          <div className="flex min-h-[28rem] flex-col items-center justify-between px-4 py-5 text-center">
            <div className="flex w-full items-center justify-between font-mono text-[11px] uppercase tracking-[0.16em]">
              <span data-testid="live-beat-tracking" className={tracking.tone}>
                {tracking.label}
              </span>
              <span className="text-vanta-ash">
                {view.beatsLeft} beats · {bpm} BPM
              </span>
            </div>

            <div className="relative flex h-56 w-56 items-center justify-center" aria-hidden="true">
              <div className="absolute inset-0 rounded-full border-4 border-vanta-ash/80" />
              <div
                ref={ringRef}
                className="absolute inset-0 rounded-full border-2 border-signal-red will-change-transform"
                style={{ transform: "scale(1)" }}
              />
              <div
                ref={flashRef}
                className="absolute inset-3 rounded-full bg-signal-red/25 transition-opacity duration-100"
                style={{ opacity: 0 }}
              />
              <p data-testid="live-beat-reps" className="relative font-mono text-8xl font-bold tabular-nums text-vanta-white">
                {view.countIn ?? view.reps}
              </p>
            </div>

            <div className="flex gap-3" aria-label="Next beats">
              {view.upcoming.map((beat) => (
                <span
                  key={beat.id}
                  className={`h-3 w-3 rounded-full ${beat.target ? "bg-vanta-ghost" : "border border-vanta-ash"}`}
                />
              ))}
            </div>

            <div className="min-h-[5.5rem]" aria-live="polite" data-testid="live-beat-call">
              {view.countIn != null ? (
                <p className="font-mono text-xl uppercase tracking-[0.16em] text-vanta-ash">Count-in</p>
              ) : shownCall ? (
                <>
                  <p className={`font-mono text-4xl font-bold uppercase tracking-[0.12em] ${shownCall.tone}`}>{shownCall.text}</p>
                  <p className="mt-1 font-mono text-sm text-vanta-ash">{shownCall.detail}</p>
                </>
              ) : (
                <p className="font-mono text-xl uppercase tracking-[0.16em] text-vanta-ash">{definition.label}</p>
              )}
              <p className="mt-2 font-mono text-lg text-vanta-gold" data-testid="live-beat-streak">
                Streak {view.streak}
              </p>
            </div>

            {phase === "paused" ? (
              <p className="text-sm text-vanta-ghost">{message ?? "Paused. Resume starts a new count-in."}</p>
            ) : !view.inView ? (
              <p className="text-sm text-signal-red">Step back into the picture.</p>
            ) : (
              <p className="text-xs text-vanta-ash">{LIVE_BEAT_COPY.estimate}</p>
            )}
          </div>
        ) : phase === "done" && results ? (
          <LiveBeatResultsView results={results} message={message} />
        ) : phase !== "setup" ? (
          <div className="flex min-h-[28rem] flex-col items-center justify-center px-6 text-center">
            <p className="font-mono text-5xl font-bold uppercase tracking-[0.12em] text-vanta-white">
              {phase === "calibrating" ? "Hold still" : "Camera"}
            </p>
            <p className="mt-4 max-w-xs text-sm text-vanta-ash">
              {phase === "calibrating"
                ? `Taking a still reading. The click starts with a ${LIVE_BEAT_COUNT_IN_BEATS}-beat count-in.`
                : "Starting the camera."}
            </p>
          </div>
        ) : null}
      </div>

      {live ? (
        <div className="grid grid-cols-2 gap-2">
          {phase === "set" ? (
            <Button type="button" variant="secondary" className="w-full" onClick={() => pause(null)}>
              Pause
            </Button>
          ) : (
            <Button type="button" variant="primary" className="w-full" onClick={resume}>
              Resume
            </Button>
          )}
          <Button type="button" variant="secondary" className="w-full" onClick={stopSet}>
            Stop
          </Button>
        </div>
      ) : phase === "starting" || phase === "calibrating" ? (
        <Button type="button" variant="secondary" className="w-full" onClick={stopSet}>
          Stop and turn off camera
        </Button>
      ) : phase === "done" ? (
        <Button type="button" variant="primary" className="w-full" onClick={() => setPhaseBoth("setup")}>
          Set up another
        </Button>
      ) : null}
      <MovementDiagnosticsPanel read={camera.getDiagnostics} active={camera.cameraOn} feature="Live Beat" />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-sm border border-edge/60 px-3 py-2 text-left">
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-vanta-ash">{label}</p>
      <p className="mt-1 font-mono text-lg tabular-nums text-vanta-white">{value}</p>
    </div>
  );
}

const ms = (value: number | null) => (value == null ? "–" : `${Math.round(value)} ms`);

export function LiveBeatResultsView({ results, message }: { results: LiveBeatResults; message?: string | null }) {
  const lean =
    results.meanSignedDeviationMs == null
      ? "No timed reps"
      : Math.abs(results.meanSignedDeviationMs) < 10
        ? "Even"
        : results.meanSignedDeviationMs < 0
          ? `Early by ${Math.round(-results.meanSignedDeviationMs)} ms`
          : `Late by ${Math.round(results.meanSignedDeviationMs)} ms`;
  return (
    <div className="space-y-4 px-4 py-5" data-testid="live-beat-results">
      <div className="text-center">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-vanta-ash">
          {results.endedEarly ? "Set ended early" : "Set done"} · estimate
        </p>
        <p className="mt-3 font-mono text-7xl font-bold tabular-nums text-vanta-white" data-testid="live-beat-accuracy">
          {results.timingAccuracy == null ? "–" : Math.round(results.timingAccuracy)}
        </p>
        <p className="text-sm text-vanta-ash">timing accuracy (estimate)</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Completed reps" value={String(results.completedReps)} />
        <Stat label="Timed reps" value={String(results.scoredReps)} />
        <Stat label="Average miss" value={ms(results.meanAbsDeviationMs)} />
        <Stat label="Best streak" value={String(results.bestStreak)} />
        <Stat label="Missed beats" value={`${results.missedBeats} of ${results.targetBeats}`} />
        <Stat label="Early · on time · late" value={`${results.early} · ${results.onTime} · ${results.late}`} />
        <Stat label="Leaning" value={lean} />
        <Stat label="Rep pace spread" value={ms(results.repPaceSpreadMs)} />
        <Stat label="Tracking drops" value={String(results.trackingInterruptions)} />
        <Stat label="Not counted" value={String(results.rejected.partial + results.rejected.duplicate + results.rejected.sameSide + results.rejected.trackingLost)} />
      </div>
      <p className="text-xs text-vanta-ash">
        {LIVE_BEAT_COPY.estimate} {LIVE_BEAT_COPY.timing} The camera sees each rep a little after it happens, so reps can
        read slightly late. {LIVE_BEAT_COPY.noSave}
      </p>
      {message ? <p className="text-sm text-vanta-ghost">{message}</p> : null}
    </div>
  );
}
