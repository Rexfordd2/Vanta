import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildBeatGrid,
  sanitizeMetronomeBpm,
  type BeatGrid,
} from "@/lib/game/metronome";

const AUDIO_CLICK_DURATION_S = 0.06;
const BEEP_FREQUENCY = 880;
const BEEP_ACCENT_FREQUENCY = 1100;
const TONE_FREQUENCY = 520;
const TONE_ACCENT_FREQUENCY = 660;

export type CaptureMetronomeStatus = "idle" | "running";
export type CaptureMetronomeSoundMode = "light" | "beep" | "tone";

export type CaptureMetronomeSoundStatus =
  | "off"
  | "on"
  | "tap_to_enable";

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

function scheduleTone(
  ctx: AudioContext,
  timeS: number,
  isAccent: boolean,
  mode: CaptureMetronomeSoundMode
) {
  if (mode === "light") return;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);
  gain.connect(ctx.destination);

  if (mode === "tone") {
    osc.type = "sine";
    osc.frequency.value = isAccent ? TONE_ACCENT_FREQUENCY : TONE_FREQUENCY;
    gain.gain.setValueAtTime(0.35, timeS);
  } else {
    osc.type = "square";
    osc.frequency.value = isAccent ? BEEP_ACCENT_FREQUENCY : BEEP_FREQUENCY;
    gain.gain.setValueAtTime(0.55, timeS);
  }

  gain.gain.exponentialRampToValueAtTime(0.001, timeS + AUDIO_CLICK_DURATION_S);
  osc.start(timeS);
  osc.stop(timeS + AUDIO_CLICK_DURATION_S);
}

export interface CaptureMetronomeController {
  setSoundMode(mode: CaptureMetronomeSoundMode): void;
  getSoundMode(): CaptureMetronomeSoundMode;
  unlockAudio(): Promise<boolean>;
  playTestBeep(): Promise<boolean>;
  getSoundStatus(): CaptureMetronomeSoundStatus;
  start(): void;
  stop(): void;
  dispose(): void;
  readonly isRunning: boolean;
  readonly beatCount: number;
  readonly metronomeStartWallMs: number | null;
  readonly audioUnlocked: boolean;
}

/**
 * Imperative metronome for live capture. Audio plays to the athlete only;
 * protected external music is not mixed into the recorded video file.
 */
export class CaptureMetronome implements CaptureMetronomeController {
  private audioCtx: AudioContext | null = null;
  private schedulerTimer: ReturnType<typeof setTimeout> | null = null;
  private beatTimeouts: ReturnType<typeof setTimeout>[] = [];
  private nextBeatTime = 0;
  private beatCountValue = 0;
  private status: CaptureMetronomeStatus = "idle";
  private grid: BeatGrid | null = null;
  private metronomeStartWallMsValue: number | null = null;
  private onBeatTick: (() => void) | null = null;
  private soundModeValue: CaptureMetronomeSoundMode = "beep";
  private audioUnlockedValue = false;

  constructor(
    private readonly bpm: number,
    onBeatTick?: () => void,
    soundMode: CaptureMetronomeSoundMode = "beep"
  ) {
    this.onBeatTick = onBeatTick ?? null;
    this.soundModeValue = soundMode;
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

  get audioUnlocked(): boolean {
    return this.audioUnlockedValue;
  }

  setSoundMode(mode: CaptureMetronomeSoundMode) {
    this.soundModeValue = mode;
  }

  getSoundMode(): CaptureMetronomeSoundMode {
    return this.soundModeValue;
  }

  getSoundStatus(): CaptureMetronomeSoundStatus {
    if (this.soundModeValue === "light") return "off";
    if (this.audioUnlockedValue && this.audioCtx?.state === "running") return "on";
    return "tap_to_enable";
  }

  private ensureContext(): AudioContext | null {
    if (!this.audioCtx) {
      this.audioCtx = createAudioContext();
    }
    return this.audioCtx;
  }

  async unlockAudio(): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    try {
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
      this.audioUnlockedValue = ctx.state === "running";
      return this.audioUnlockedValue;
    } catch {
      this.audioUnlockedValue = false;
      return false;
    }
  }

  async playTestBeep(): Promise<boolean> {
    const unlocked = await this.unlockAudio();
    if (!unlocked || this.soundModeValue === "light") return unlocked;

    const ctx = this.audioCtx;
    if (!ctx) return false;

    const now = ctx.currentTime + 0.02;
    scheduleTone(ctx, now, true, this.soundModeValue);
    return true;
  }

  private clearBeatTimeouts() {
    for (const t of this.beatTimeouts) {
      clearTimeout(t);
    }
    this.beatTimeouts = [];
  }

  private schedule = () => {
    const ctx = this.audioCtx;
    if (!ctx || !this.grid || this.status !== "running") return;

    const scheduleAheadS = 0.12;
    const currentTime = ctx.currentTime;
    const mode = this.soundModeValue;

    while (this.nextBeatTime < currentTime + scheduleAheadS) {
      const localBeatCount = this.beatCountValue;
      const isAccent = localBeatCount % this.grid.beatsPerRep === 0;

      if (mode !== "light" && this.audioUnlockedValue) {
        scheduleTone(ctx, this.nextBeatTime, isAccent, mode);
      }

      const beatTime = this.nextBeatTime;
      const delayMs = (beatTime - ctx.currentTime) * 1000;
      const clampedDelay = Math.max(0, delayMs);
      const timeoutId = setTimeout(() => {
        if (this.status === "running") {
          this.onBeatTick?.();
        }
      }, clampedDelay);
      this.beatTimeouts.push(timeoutId);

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
    this.clearBeatTimeouts();
  }

  start() {
    if (this.status === "running") return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (this.soundModeValue !== "light" && ctx.state === "suspended") {
      void ctx.resume().then(() => {
        this.audioUnlockedValue = ctx.state === "running";
      });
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
    this.audioUnlockedValue = false;
    this.metronomeStartWallMsValue = null;
    this.beatCountValue = 0;
  }
}

export interface UseCaptureMetronomeResult {
  bpm: number;
  setBpm: (next: number) => void;
  soundMode: CaptureMetronomeSoundMode;
  setSoundMode: (mode: CaptureMetronomeSoundMode) => void;
  soundStatus: CaptureMetronomeSoundStatus;
  audioUnlocked: boolean;
  status: CaptureMetronomeStatus;
  beatCount: number;
  isPulsing: boolean;
  metronomeStartWallMs: number | null;
  unlockAudio: () => Promise<boolean>;
  playTestBeep: () => Promise<boolean>;
  start: () => void;
  stop: () => void;
  reset: () => void;
}

/** React hook wrapping CaptureMetronome with cleanup on unmount. */
export function useCaptureMetronome(
  initialBpm = 60,
  initialSoundMode: CaptureMetronomeSoundMode = "beep"
): UseCaptureMetronomeResult {
  const [bpm, setBpmState] = useState(() => sanitizeMetronomeBpm(initialBpm));
  const [soundMode, setSoundModeState] = useState<CaptureMetronomeSoundMode>(initialSoundMode);
  const [status, setStatus] = useState<CaptureMetronomeStatus>("idle");
  const [beatCount, setBeatCount] = useState(0);
  const [isPulsing, setIsPulsing] = useState(false);
  const [metronomeStartWallMs, setMetronomeStartWallMs] = useState<number | null>(null);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [soundStatus, setSoundStatus] = useState<CaptureMetronomeSoundStatus>("tap_to_enable");
  const controllerRef = useRef<CaptureMetronome | null>(null);
  const bpmRef = useRef(bpm);
  const soundModeRef = useRef(soundMode);

  useEffect(() => {
    bpmRef.current = bpm;
  }, [bpm]);

  useEffect(() => {
    soundModeRef.current = soundMode;
    controllerRef.current?.setSoundMode(soundMode);
    setSoundStatus(controllerRef.current?.getSoundStatus() ?? (soundMode === "light" ? "off" : "tap_to_enable"));
  }, [soundMode]);

  const syncFromController = useCallback((controller: CaptureMetronome) => {
    setStatus(controller.isRunning ? "running" : "idle");
    setBeatCount(controller.beatCount);
    setMetronomeStartWallMs(controller.metronomeStartWallMs);
    setAudioUnlocked(controller.audioUnlocked);
    setSoundStatus(controller.getSoundStatus());
  }, []);

  const ensureController = useCallback(() => {
    if (!controllerRef.current) {
      controllerRef.current = new CaptureMetronome(
        bpmRef.current,
        () => {
          setBeatCount(controllerRef.current?.beatCount ?? 0);
          setIsPulsing(true);
          setTimeout(() => setIsPulsing(false), 80);
        },
        soundModeRef.current
      );
    }
    return controllerRef.current;
  }, []);

  const unlockAudio = useCallback(async () => {
    const controller = ensureController();
    const ok = await controller.unlockAudio();
    syncFromController(controller);
    if (ok && soundModeRef.current !== "light") {
      await controller.playTestBeep();
      syncFromController(controller);
    }
    return ok;
  }, [ensureController, syncFromController]);

  const playTestBeep = useCallback(async () => {
    const controller = ensureController();
    const ok = await controller.playTestBeep();
    syncFromController(controller);
    return ok;
  }, [ensureController, syncFromController]);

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
    setAudioUnlocked(false);
    setSoundStatus(soundModeRef.current === "light" ? "off" : "tap_to_enable");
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
      setAudioUnlocked(false);
      setSoundStatus(soundModeRef.current === "light" ? "off" : "tap_to_enable");
    }
  }, []);

  const setSoundMode = useCallback((mode: CaptureMetronomeSoundMode) => {
    setSoundModeState(mode);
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
    soundMode,
    setSoundMode,
    soundStatus,
    audioUnlocked,
    status,
    beatCount,
    isPulsing,
    metronomeStartWallMs,
    unlockAudio,
    playTestBeep,
    start,
    stop,
    reset,
  };
}
