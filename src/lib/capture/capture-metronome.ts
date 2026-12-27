import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildBeatGrid,
  sanitizeMetronomeBpm,
  type BeatGrid,
} from "@/lib/game/metronome";
import {
  CaptureAudioEngine,
  type CaptureAudioSoundMode,
} from "@/lib/capture/capture-audio-engine";

export type CaptureMetronomeStatus = "idle" | "running";
export type CaptureMetronomeSoundMode = CaptureAudioSoundMode;

export type CaptureMetronomeSoundStatus =
  | "off"
  | "on"
  | "tap_to_enable"
  | "blocked";

export interface CaptureMetronomeDiagnostics {
  audioContextState: AudioContextState | "none";
  fallbackActive: boolean;
  lastBeepAttemptMs: number | null;
}

export interface CaptureMetronomeController {
  setSoundMode(mode: CaptureMetronomeSoundMode): void;
  getSoundMode(): CaptureMetronomeSoundMode;
  setVolume(volume: number): void;
  getVolume(): number;
  unlockAudio(): Promise<boolean>;
  playTestBeep(): Promise<boolean>;
  getSoundStatus(): CaptureMetronomeSoundStatus;
  getDiagnostics(): CaptureMetronomeDiagnostics;
  getAudioEngine(): CaptureAudioEngine;
  start(): void;
  stop(): void;
  dispose(): void;
  readonly isRunning: boolean;
  readonly beatCount: number;
  readonly metronomeStartWallMs: number | null;
  readonly audioUnlocked: boolean;
}

function mapEngineStatus(
  engine: CaptureAudioEngine,
  mode: CaptureMetronomeSoundMode
): CaptureMetronomeSoundStatus {
  const status = engine.getStatus(mode);
  if (status === "ready") return "on";
  if (status === "off") return "off";
  if (status === "blocked") return "blocked";
  return "tap_to_enable";
}

/**
 * Imperative metronome for live capture. Audio plays to the athlete only;
 * protected external music is not mixed into the recorded video file.
 */
export class CaptureMetronome implements CaptureMetronomeController {
  private schedulerTimer: ReturnType<typeof setTimeout> | null = null;
  private beatTimeouts: ReturnType<typeof setTimeout>[] = [];
  private nextBeatTime = 0;
  private wallNextBeatMs = 0;
  private beatCountValue = 0;
  private status: CaptureMetronomeStatus = "idle";
  private grid: BeatGrid | null = null;
  private metronomeStartWallMsValue: number | null = null;
  private soundModeValue: CaptureMetronomeSoundMode = "light";
  private useWallClock = false;
  private readonly audioEngine: CaptureAudioEngine;
  private readonly onBeatTick: (() => void) | null;

  constructor(
    private readonly bpm: number,
    onBeatTick?: () => void,
    soundMode: CaptureMetronomeSoundMode = "light"
  ) {
    this.onBeatTick = onBeatTick ?? null;
    this.audioEngine = new CaptureAudioEngine();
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
    return this.audioEngine.isUnlocked();
  }

  getAudioEngine(): CaptureAudioEngine {
    return this.audioEngine;
  }

  setSoundMode(mode: CaptureMetronomeSoundMode) {
    this.soundModeValue = mode;
  }

  getSoundMode(): CaptureMetronomeSoundMode {
    return this.soundModeValue;
  }

  setVolume(volume: number) {
    this.audioEngine.setVolume(volume);
  }

  getVolume(): number {
    return this.audioEngine.getVolume();
  }

  getSoundStatus(): CaptureMetronomeSoundStatus {
    return mapEngineStatus(this.audioEngine, this.soundModeValue);
  }

  getDiagnostics(): CaptureMetronomeDiagnostics {
    const d = this.audioEngine.getDiagnostics();
    return {
      audioContextState: d.currentContextState,
      fallbackActive: d.fallbackActive,
      lastBeepAttemptMs: d.lastBeepAttemptMs,
    };
  }

  async unlockAudio(): Promise<boolean> {
    const result = await this.audioEngine.unlockAudio();
    return result.success;
  }

  async playTestBeep(): Promise<boolean> {
    const result = await this.audioEngine.playTestSound(this.soundModeValue);
    return result.success;
  }

  private fireBeat(isAccent: boolean) {
    const ctx = this.audioEngine.getContext();
    this.audioEngine.playBeatAtAudioTime(
      ctx?.state === "running" ? ctx.currentTime + 0.005 : 0,
      this.soundModeValue
    );
    void isAccent;
    this.onBeatTick?.();
  }

  private clearBeatTimeouts() {
    for (const t of this.beatTimeouts) {
      clearTimeout(t);
    }
    this.beatTimeouts = [];
  }

  private scheduleAudioTimeline = () => {
    const ctx = this.audioEngine.getContext();
    if (!ctx || !this.grid || this.status !== "running") return;

    const scheduleAheadS = 0.15;
    const currentTime = ctx.currentTime;

    while (this.nextBeatTime < currentTime + scheduleAheadS) {
      const beatTime = this.nextBeatTime;

      if (this.soundModeValue !== "light" && this.audioEngine.isUnlocked()) {
        this.audioEngine.playBeatAtAudioTime(beatTime, this.soundModeValue);
      }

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

    this.schedulerTimer = setTimeout(this.scheduleAudioTimeline, 25);
  };

  private scheduleWallClock = () => {
    if (!this.grid || this.status !== "running") return;

    const now = Date.now();
    while (this.wallNextBeatMs <= now + 150) {
      const localBeatCount = this.beatCountValue;
      const isAccent = localBeatCount % this.grid.beatsPerRep === 0;

      const delayMs = Math.max(0, this.wallNextBeatMs - now);
      const timeoutId = setTimeout(() => {
        if (this.status === "running") {
          this.fireBeat(isAccent);
        }
      }, delayMs);
      this.beatTimeouts.push(timeoutId);

      this.beatCountValue += 1;
      this.wallNextBeatMs += this.grid.subdivisionIntervalMs;
    }

    this.schedulerTimer = setTimeout(this.scheduleWallClock, 25);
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

    this.grid = buildBeatGrid({
      bpm: sanitizeMetronomeBpm(this.bpm),
      subdivision: "1/1",
      beatsPerRep: 1,
      movementPhase: "full_rep",
    });
    this.beatCountValue = 0;
    this.metronomeStartWallMsValue = Date.now();

    const ctx = this.audioEngine.getContext();
    if (ctx) {
      this.useWallClock = false;
      this.nextBeatTime = ctx.currentTime + 0.05;
      this.status = "running";
      this.scheduleAudioTimeline();
      return;
    }

    this.useWallClock = true;
    this.wallNextBeatMs = Date.now() + 50;
    this.status = "running";
    this.scheduleWallClock();
  }

  stop() {
    this.status = "idle";
    this.stopScheduler();
    this.audioEngine.stopMetronomeTest();
  }

  dispose() {
    this.stop();
    this.audioEngine.dispose();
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
  volume: number;
  setVolume: (volume: number) => void;
  diagnostics: CaptureMetronomeDiagnostics;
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
  audioEngine: CaptureAudioEngine | null;
}

/** React hook wrapping CaptureMetronome with cleanup on unmount. */
export function useCaptureMetronome(
  initialBpm = 60,
  initialSoundMode: CaptureMetronomeSoundMode = "light"
): UseCaptureMetronomeResult {
  const [bpm, setBpmState] = useState(() => sanitizeMetronomeBpm(initialBpm));
  const [soundMode, setSoundModeState] = useState<CaptureMetronomeSoundMode>(initialSoundMode);
  const [volume, setVolumeState] = useState(1);
  const [status, setStatus] = useState<CaptureMetronomeStatus>("idle");
  const [beatCount, setBeatCount] = useState(0);
  const [isPulsing, setIsPulsing] = useState(false);
  const [metronomeStartWallMs, setMetronomeStartWallMs] = useState<number | null>(null);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [soundStatus, setSoundStatus] = useState<CaptureMetronomeSoundStatus>("off");
  const [diagnostics, setDiagnostics] = useState<CaptureMetronomeDiagnostics>({
    audioContextState: "none",
    fallbackActive: false,
    lastBeepAttemptMs: null,
  });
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
    setDiagnostics(controller.getDiagnostics());
  }, []);

  const pulseBeat = useCallback(() => {
    setIsPulsing(true);
    setTimeout(() => setIsPulsing(false), 120);
  }, []);

  const ensureController = useCallback(() => {
    if (!controllerRef.current) {
      controllerRef.current = new CaptureMetronome(
        bpmRef.current,
        () => {
          setBeatCount(controllerRef.current?.beatCount ?? 0);
          pulseBeat();
        },
        soundModeRef.current
      );
      controllerRef.current.setVolume(volume);
    }
    return controllerRef.current;
  }, [pulseBeat, volume]);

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
    setDiagnostics({
      audioContextState: "none",
      fallbackActive: false,
      lastBeepAttemptMs: null,
    });
  }, []);

  const setBpm = useCallback((next: number) => {
    const safe = sanitizeMetronomeBpm(next);
    // Same tempo: keep the running metronome (and its unlocked audio) as is.
    if (safe === bpmRef.current) return;
    bpmRef.current = safe;
    setBpmState(safe);
    if (controllerRef.current) {
      const wasRunning = controllerRef.current.isRunning;
      controllerRef.current.dispose();
      controllerRef.current = null;
      setStatus("idle");
      setBeatCount(0);
      setMetronomeStartWallMs(null);
      setAudioUnlocked(false);
      setSoundStatus(soundModeRef.current === "light" ? "off" : "tap_to_enable");
      if (wasRunning) {
        const nextController = new CaptureMetronome(safe, () => {
          setBeatCount(controllerRef.current?.beatCount ?? 0);
          pulseBeat();
        }, soundModeRef.current);
        controllerRef.current = nextController;
        nextController.setVolume(volume);
        nextController.start();
        syncFromController(nextController);
      }
    }
  }, [pulseBeat, syncFromController, volume]);

  const setSoundMode = useCallback((mode: CaptureMetronomeSoundMode) => {
    setSoundModeState(mode);
  }, []);

  const setVolume = useCallback((next: number) => {
    setVolumeState(next);
    controllerRef.current?.setVolume(next);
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
    volume,
    setVolume,
    diagnostics,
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
    audioEngine: controllerRef.current?.getAudioEngine() ?? null,
  };
}
