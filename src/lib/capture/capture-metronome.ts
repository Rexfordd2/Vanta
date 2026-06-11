import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildBeatGrid,
  sanitizeMetronomeBpm,
  type BeatGrid,
} from "@/lib/game/metronome";

const BEEP_FREQUENCY = 1000;
const BEEP_DURATION_S = 0.18;
const BEEP_PEAK_GAIN = 0.35;
const TONE_FREQUENCY = 660;
const TONE_DURATION_S = 0.22;
const TONE_PEAK_GAIN = 0.25;
const SAMPLE_RATE = 22050;

export type CaptureMetronomeStatus = "idle" | "running";
export type CaptureMetronomeSoundMode = "light" | "beep" | "tone";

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

function createWavDataUri(
  frequency: number,
  durationS: number,
  peakGain = 0.4,
  wave: "sine" | "square" = "sine"
): string {
  const numSamples = Math.floor(SAMPLE_RATE * durationS);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, numSamples * 2, true);

  const attackSamples = Math.floor(SAMPLE_RATE * 0.008);
  const releaseSamples = Math.floor(SAMPLE_RATE * 0.04);
  const sustainEnd = numSamples - releaseSamples;

  for (let i = 0; i < numSamples; i += 1) {
    let envelope = peakGain;
    if (i < attackSamples) {
      envelope = (peakGain * i) / attackSamples;
    } else if (i >= sustainEnd) {
      envelope = (peakGain * (numSamples - i)) / releaseSamples;
    }
    const phase = (2 * Math.PI * frequency * i) / SAMPLE_RATE;
    const sample =
      wave === "square"
        ? (Math.sin(phase) >= 0 ? 1 : -1) * envelope
        : Math.sin(phase) * envelope;
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, clamped * 0x7fff, true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

function scheduleTone(
  ctx: AudioContext,
  timeS: number,
  mode: CaptureMetronomeSoundMode,
  volume: number
) {
  if (mode === "light") return;

  const durationS = mode === "tone" ? TONE_DURATION_S : BEEP_DURATION_S;
  const peak = (mode === "tone" ? TONE_PEAK_GAIN : BEEP_PEAK_GAIN) * volume;
  const frequency = mode === "tone" ? TONE_FREQUENCY : BEEP_FREQUENCY;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);
  gain.connect(ctx.destination);

  const attackS = 0.006;
  const releaseS = 0.04;
  const endS = timeS + durationS;

  osc.type = mode === "tone" ? "sine" : "square";
  osc.frequency.value = frequency;

  gain.gain.setValueAtTime(0, timeS);
  gain.gain.linearRampToValueAtTime(peak, timeS + attackS);
  gain.gain.setValueAtTime(peak, endS - releaseS);
  gain.gain.linearRampToValueAtTime(0, endS);
  osc.start(timeS);
  osc.stop(endS + 0.01);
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
  private wallNextBeatMs = 0;
  private beatCountValue = 0;
  private status: CaptureMetronomeStatus = "idle";
  private grid: BeatGrid | null = null;
  private metronomeStartWallMsValue: number | null = null;
  private onBeatTick: (() => void) | null = null;
  private soundModeValue: CaptureMetronomeSoundMode = "beep";
  private volumeValue = 1;
  private audioUnlockedValue = false;
  private soundBlockedValue = false;
  private fallbackActiveValue = false;
  private lastBeepAttemptMsValue: number | null = null;
  private fallbackAudio: HTMLAudioElement | null = null;
  private useWallClock = false;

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
    if (mode === "light") {
      this.soundBlockedValue = false;
    }
  }

  getSoundMode(): CaptureMetronomeSoundMode {
    return this.soundModeValue;
  }

  setVolume(volume: number) {
    this.volumeValue = Math.max(0.3, Math.min(1, volume));
  }

  getVolume(): number {
    return this.volumeValue;
  }

  getSoundStatus(): CaptureMetronomeSoundStatus {
    if (this.soundModeValue === "light") return "off";
    if (this.soundBlockedValue) return "blocked";
    if (this.audioUnlockedValue) return "on";
    return "tap_to_enable";
  }

  getDiagnostics(): CaptureMetronomeDiagnostics {
    return {
      audioContextState: this.audioCtx?.state ?? "none",
      fallbackActive: this.fallbackActiveValue,
      lastBeepAttemptMs: this.lastBeepAttemptMsValue,
    };
  }

  private ensureContext(): AudioContext | null {
    if (!this.audioCtx) {
      this.audioCtx = createAudioContext();
    }
    return this.audioCtx;
  }

  private stopFallbackAudio() {
    if (this.fallbackAudio) {
      this.fallbackAudio.pause();
      this.fallbackAudio.src = "";
      this.fallbackAudio = null;
    }
    this.fallbackActiveValue = false;
  }

  private markBeepAttempt() {
    this.lastBeepAttemptMsValue = Date.now();
  }

  private async playFallbackBeep(): Promise<boolean> {
    if (typeof window === "undefined") {
      this.soundBlockedValue = true;
      this.audioUnlockedValue = false;
      return false;
    }
    this.markBeepAttempt();
    try {
      const mode = this.soundModeValue;
      const durationS = mode === "tone" ? TONE_DURATION_S : BEEP_DURATION_S;
      const peak = (mode === "tone" ? TONE_PEAK_GAIN : BEEP_PEAK_GAIN) * this.volumeValue;
      const frequency = mode === "tone" ? TONE_FREQUENCY : BEEP_FREQUENCY;
      const wave = mode === "tone" ? "sine" : "square";
      const uri = createWavDataUri(frequency, durationS, peak, wave);
      this.stopFallbackAudio();
      const audio = new Audio(uri);
      audio.volume = Math.min(1, 0.85 * this.volumeValue + 0.15);
      await audio.play();
      this.fallbackAudio = audio;
      this.fallbackActiveValue = true;
      this.soundBlockedValue = false;
      this.audioUnlockedValue = true;
      return true;
    } catch {
      this.fallbackActiveValue = false;
      this.soundBlockedValue = true;
      this.audioUnlockedValue = false;
      return false;
    }
  }

  private playBeatSoundAtAudioTime(beatTimeS: number) {
    const mode = this.soundModeValue;
    if (mode === "light" || !this.audioUnlockedValue) return;

    this.markBeepAttempt();
    const ctx = this.audioCtx;
    if (ctx && ctx.state === "running") {
      scheduleTone(ctx, beatTimeS, mode, this.volumeValue);
      return;
    }

    void this.playFallbackBeep();
  }

  private fireBeat(isAccent: boolean) {
    this.playBeatSoundAtAudioTime(
      this.audioCtx?.state === "running"
        ? this.audioCtx.currentTime + 0.005
        : 0
    );
    void isAccent;
    this.onBeatTick?.();
  }

  async unlockAudio(): Promise<boolean> {
    if (this.soundModeValue === "light") {
      this.audioUnlockedValue = true;
      this.soundBlockedValue = false;
      return true;
    }

    const ctx = this.ensureContext();
    if (!ctx) {
      const fallback = await this.playFallbackBeep();
      return fallback;
    }

    try {
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
      if (ctx.state === "running") {
        this.audioUnlockedValue = true;
        this.soundBlockedValue = false;
        this.fallbackActiveValue = false;
        return true;
      }
      const fallback = await this.playFallbackBeep();
      if (!fallback) this.soundBlockedValue = true;
      return fallback;
    } catch {
      const fallback = await this.playFallbackBeep();
      if (!fallback) this.soundBlockedValue = true;
      return fallback;
    }
  }

  async playTestBeep(): Promise<boolean> {
    if (this.soundModeValue === "light") {
      this.onBeatTick?.();
      return true;
    }

    const unlocked = await this.unlockAudio();
    if (!unlocked) return false;

    this.markBeepAttempt();
    const ctx = this.audioCtx;
    if (ctx && ctx.state === "running") {
      scheduleTone(ctx, ctx.currentTime + 0.02, this.soundModeValue, this.volumeValue);
      this.onBeatTick?.();
      this.soundBlockedValue = false;
      return true;
    }

    const played = await this.playFallbackBeep();
    if (played) this.onBeatTick?.();
    return played;
  }

  private clearBeatTimeouts() {
    for (const t of this.beatTimeouts) {
      clearTimeout(t);
    }
    this.beatTimeouts = [];
  }

  private scheduleAudioTimeline = () => {
    const ctx = this.audioCtx;
    if (!ctx || !this.grid || this.status !== "running") return;

    const scheduleAheadS = 0.15;
    const currentTime = ctx.currentTime;

    while (this.nextBeatTime < currentTime + scheduleAheadS) {
      const localBeatCount = this.beatCountValue;
      const isAccent = localBeatCount % this.grid.beatsPerRep === 0;
      const beatTime = this.nextBeatTime;

      if (this.soundModeValue !== "light" && this.audioUnlockedValue) {
        scheduleTone(ctx, beatTime, this.soundModeValue, this.volumeValue);
        this.markBeepAttempt();
      }

      const delayMs = (beatTime - ctx.currentTime) * 1000;
      const clampedDelay = Math.max(0, delayMs);
      const timeoutId = setTimeout(() => {
        if (this.status === "running") {
          this.onBeatTick?.();
        }
      }, clampedDelay);
      this.beatTimeouts.push(timeoutId);

      void isAccent;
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
      const beatAt = this.wallNextBeatMs;
      const timeoutId = setTimeout(() => {
        if (this.status === "running") {
          this.fireBeat(isAccent);
        }
      }, delayMs);
      this.beatTimeouts.push(timeoutId);
      void beatAt;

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

    const ctx = this.ensureContext();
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
    this.stopFallbackAudio();
  }

  dispose() {
    this.stop();
    void this.audioCtx?.close().catch(() => undefined);
    this.audioCtx = null;
    this.audioUnlockedValue = false;
    this.soundBlockedValue = false;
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
}

/** React hook wrapping CaptureMetronome with cleanup on unmount. */
export function useCaptureMetronome(
  initialBpm = 60,
  initialSoundMode: CaptureMetronomeSoundMode = "beep"
): UseCaptureMetronomeResult {
  const [bpm, setBpmState] = useState(() => sanitizeMetronomeBpm(initialBpm));
  const [soundMode, setSoundModeState] = useState<CaptureMetronomeSoundMode>(initialSoundMode);
  const [volume, setVolumeState] = useState(1);
  const [status, setStatus] = useState<CaptureMetronomeStatus>("idle");
  const [beatCount, setBeatCount] = useState(0);
  const [isPulsing, setIsPulsing] = useState(false);
  const [metronomeStartWallMs, setMetronomeStartWallMs] = useState<number | null>(null);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [soundStatus, setSoundStatus] = useState<CaptureMetronomeSoundStatus>("tap_to_enable");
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
  };
}
