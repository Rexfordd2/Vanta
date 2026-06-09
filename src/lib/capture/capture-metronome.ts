import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildBeatGrid,
  sanitizeMetronomeBpm,
  type BeatGrid,
} from "@/lib/game/metronome";

const AUDIO_CLICK_DURATION_S = 0.04;

export type CaptureMetronomeStatus = "idle" | "running";

function createAudioContext(): AudioContext | null {
  if (typeof globalThis === "undefined") return null;
  const scope = globalThis as typeof globalThis & {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function scheduleClick(ctx: AudioContext, timeS: number, isAccent: boolean) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.frequency.value = isAccent ? 880 : 440;
  gain.gain.setValueAtTime(0.5, timeS);
  gain.gain.exponentialRampToValueAtTime(0.001, timeS + AUDIO_CLICK_DURATION_S);

  osc.start(timeS);
  osc.stop(timeS + AUDIO_CLICK_DURATION_S);
}

export interface CaptureMetronomeController {
  start(): void;
  stop(): void;
  dispose(): void;
  readonly isRunning: boolean;
  readonly beatCount: number;
  readonly metronomeStartWallMs: number | null;
}

/**
 * Imperative metronome for live capture. Audio plays to the athlete only;
 * protected external music is not mixed into the recorded video file.
 */
export class CaptureMetronome implements CaptureMetronomeController {
  private audioCtx: AudioContext | null = null;
  private schedulerTimer: ReturnType<typeof setTimeout> | null = null;
  private nextBeatTime = 0;
  private beatCountValue = 0;
  private status: CaptureMetronomeStatus = "idle";
  private grid: BeatGrid | null = null;
  private metronomeStartWallMsValue: number | null = null;
  private onBeatTick: (() => void) | null = null;

  constructor(
    private readonly bpm: number,
    onBeatTick?: () => void
  ) {
    this.onBeatTick = onBeatTick ?? null;
  }

  get isRunning(): boolean {
    return this.status === "running";
  }

  get beatCount(): number {
    return this.beatCountValue;
  }

  get metronomeStartWallMs(): number | null {
    return this.metronomeStartWallMsValue;
  }

  private schedule = () => {
    const ctx = this.audioCtx;
    if (!ctx || !this.grid || this.status !== "running") return;

    const scheduleAheadS = 0.1;
    const currentTime = ctx.currentTime;

    while (this.nextBeatTime < currentTime + scheduleAheadS) {
      const localBeatCount = this.beatCountValue;
      const isAccent = localBeatCount % this.grid.beatsPerRep === 0;
      scheduleClick(ctx, this.nextBeatTime, isAccent);

      const beatTime = this.nextBeatTime;
      const delayMs = (beatTime - ctx.currentTime) * 1000;
      const clampedDelay = Math.max(0, delayMs);
      setTimeout(() => {
        if (this.status === "running") {
          this.onBeatTick?.();
        }
      }, clampedDelay);

      this.beatCountValue += 1;
      this.nextBeatTime += this.grid.subdivisionIntervalMs / 1000;
    }

    this.schedulerTimer = setTimeout(this.schedule, 25);
  };

  private stopScheduler() {
    if (this.schedulerTimer !== null) {
      clearTimeout(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  start() {
    if (this.status === "running") return;

    let ctx = this.audioCtx;
    if (!ctx) {
      ctx = createAudioContext();
      this.audioCtx = ctx;
    }
    if (!ctx) return;

    if (ctx.state === "suspended") {
      void ctx.resume();
    }

    this.grid = buildBeatGrid({
      bpm: sanitizeMetronomeBpm(this.bpm),
      subdivision: "1/1",
      beatsPerRep: 1,
      movementPhase: "full_rep",
    });
    this.beatCountValue = 0;
    this.nextBeatTime = ctx.currentTime + 0.05;
    this.metronomeStartWallMsValue = Date.now();
    this.status = "running";
    this.schedule();
  }

  stop() {
    this.status = "idle";
    this.stopScheduler();
  }

  dispose() {
    this.stop();
    void this.audioCtx?.close().catch(() => undefined);
    this.audioCtx = null;
    this.metronomeStartWallMsValue = null;
    this.beatCountValue = 0;
  }
}

export interface UseCaptureMetronomeResult {
  bpm: number;
  setBpm: (next: number) => void;
  status: CaptureMetronomeStatus;
  beatCount: number;
  isPulsing: boolean;
  metronomeStartWallMs: number | null;
  start: () => void;
  stop: () => void;
  reset: () => void;
}

/** React hook wrapping CaptureMetronome with cleanup on unmount. */
export function useCaptureMetronome(initialBpm = 60): UseCaptureMetronomeResult {
  const [bpm, setBpmState] = useState(() => sanitizeMetronomeBpm(initialBpm));
  const [status, setStatus] = useState<CaptureMetronomeStatus>("idle");
  const [beatCount, setBeatCount] = useState(0);
  const [isPulsing, setIsPulsing] = useState(false);
  const [metronomeStartWallMs, setMetronomeStartWallMs] = useState<number | null>(null);
  const controllerRef = useRef<CaptureMetronome | null>(null);
  const bpmRef = useRef(bpm);

  useEffect(() => {
    bpmRef.current = bpm;
  }, [bpm]);

  const syncFromController = useCallback((controller: CaptureMetronome) => {
    setStatus(controller.isRunning ? "running" : "idle");
    setBeatCount(controller.beatCount);
    setMetronomeStartWallMs(controller.metronomeStartWallMs);
  }, []);

  const ensureController = useCallback(() => {
    if (!controllerRef.current) {
      controllerRef.current = new CaptureMetronome(bpmRef.current, () => {
        setBeatCount(controllerRef.current?.beatCount ?? 0);
        setIsPulsing(true);
        setTimeout(() => setIsPulsing(false), 80);
      });
    }
    return controllerRef.current;
  }, []);

  const start = useCallback(() => {
    const controller = ensureController();
    controller.start();
    syncFromController(controller);
  }, [ensureController, syncFromController]);

  const stop = useCallback(() => {
    controllerRef.current?.stop();
    if (controllerRef.current) {
      syncFromController(controllerRef.current);
    } else {
      setStatus("idle");
    }
  }, [syncFromController]);

  const reset = useCallback(() => {
    controllerRef.current?.dispose();
    controllerRef.current = null;
    setStatus("idle");
    setBeatCount(0);
    setIsPulsing(false);
    setMetronomeStartWallMs(null);
  }, []);

  const setBpm = useCallback((next: number) => {
    const safe = sanitizeMetronomeBpm(next);
    setBpmState(safe);
    if (controllerRef.current) {
      controllerRef.current.dispose();
      controllerRef.current = null;
      setStatus("idle");
      setBeatCount(0);
      setMetronomeStartWallMs(null);
    }
  }, []);

  useEffect(() => {
    return () => {
      controllerRef.current?.dispose();
      controllerRef.current = null;
    };
  }, []);

  return {
    bpm,
    setBpm,
    status,
    beatCount,
    isPulsing,
    metronomeStartWallMs,
    start,
    stop,
    reset,
  };
}
