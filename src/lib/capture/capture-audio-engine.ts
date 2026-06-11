/**
 * Shared Web Audio + WAV fallback engine used by capture metronome and
 * the /app/audio-test diagnostic. Single source of truth for beep/tone playback.
 */

export type CaptureAudioSoundMode = "light" | "beep" | "tone";

export type CaptureAudioEngineStatus =
  | "off"
  | "ready"
  | "tap_to_enable"
  | "blocked";

export interface CaptureAudioEngineDiagnostics {
  audioContextSupported: boolean;
  htmlAudioSupported: boolean;
  initialContextState: AudioContextState | "none";
  currentContextState: AudioContextState | "none";
  fallbackActive: boolean;
  lastBeepAttemptMs: number | null;
  lastOscillatorStarted: boolean;
  lastFallbackPlayResolved: boolean | null;
  lastErrorMessage: string | null;
}

export interface CaptureAudioActionResult {
  success: boolean;
  clickedAtMs: number;
  resumeSuccess: boolean | null;
  contextStateAfter: AudioContextState | "none";
  oscillatorStarted: boolean;
  fallbackPlayResolved: boolean | null;
  errorMessage: string | null;
}

/** Diagnostic beep: 1000 Hz square, 250 ms, gain 0.45 */
export const AUDIO_BEEP_FREQUENCY = 1000;
export const AUDIO_BEEP_DURATION_S = 0.25;
export const AUDIO_BEEP_PEAK_GAIN = 0.45;

/** Diagnostic tone: 660 Hz sine, 300 ms, gain 0.35 */
export const AUDIO_TONE_FREQUENCY = 660;
export const AUDIO_TONE_DURATION_S = 0.3;
export const AUDIO_TONE_PEAK_GAIN = 0.35;

const SAMPLE_RATE = 22050;

export function isAudioContextSupported(): boolean {
  if (typeof globalThis === "undefined") return false;
  const scope = globalThis as typeof globalThis & {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return Boolean(scope.AudioContext ?? scope.webkitAudioContext);
}

export function isHtmlAudioSupported(): boolean {
  return typeof globalThis !== "undefined" && typeof Audio !== "undefined";
}

export function createAudioContext(): AudioContext | null {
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

export function createWavDataUri(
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

export function scheduleTone(
  ctx: AudioContext,
  timeS: number,
  mode: CaptureAudioSoundMode,
  volume: number
): boolean {
  if (mode === "light") return false;

  const durationS = mode === "tone" ? AUDIO_TONE_DURATION_S : AUDIO_BEEP_DURATION_S;
  const peak = (mode === "tone" ? AUDIO_TONE_PEAK_GAIN : AUDIO_BEEP_PEAK_GAIN) * volume;
  const frequency = mode === "tone" ? AUDIO_TONE_FREQUENCY : AUDIO_BEEP_FREQUENCY;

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
  return true;
}

function soundParams(mode: CaptureAudioSoundMode) {
  if (mode === "tone") {
    return {
      frequency: AUDIO_TONE_FREQUENCY,
      durationS: AUDIO_TONE_DURATION_S,
      peak: AUDIO_TONE_PEAK_GAIN,
      wave: "sine" as const,
    };
  }
  return {
    frequency: AUDIO_BEEP_FREQUENCY,
    durationS: AUDIO_BEEP_DURATION_S,
    peak: AUDIO_BEEP_PEAK_GAIN,
    wave: "square" as const,
  };
}

/**
 * Imperative audio engine shared by capture metronome and diagnostic page.
 */
export class CaptureAudioEngine {
  private audioCtx: AudioContext | null = null;
  private initialContextState: AudioContextState | "none" = "none";
  private unlocked = false;
  private blocked = false;
  private fallbackActive = false;
  private lastBeepAttemptMs: number | null = null;
  private lastOscillatorStarted = false;
  private lastFallbackPlayResolved: boolean | null = null;
  private lastErrorMessage: string | null = null;
  private fallbackAudio: HTMLAudioElement | null = null;
  private metronomeTimer: ReturnType<typeof setTimeout> | null = null;
  private metronomeBeatTimeouts: ReturnType<typeof setTimeout>[] = [];
  private metronomeRunning = false;
  private volumeValue = 1;
  private onBeatTick: (() => void) | null = null;

  constructor(onBeatTick?: () => void) {
    this.onBeatTick = onBeatTick ?? null;
    const ctx = createAudioContext();
    if (ctx) {
      this.audioCtx = ctx;
      this.initialContextState = ctx.state;
    }
  }

  setVolume(volume: number) {
    this.volumeValue = Math.max(0.3, Math.min(1, volume));
  }

  getVolume(): number {
    return this.volumeValue;
  }

  isUnlocked(): boolean {
    return this.unlocked;
  }

  isBlocked(): boolean {
    return this.blocked;
  }

  getStatus(mode: CaptureAudioSoundMode): CaptureAudioEngineStatus {
    if (mode === "light") return "off";
    if (this.blocked) return "blocked";
    if (this.unlocked) return "ready";
    return "tap_to_enable";
  }

  getDiagnostics(): CaptureAudioEngineDiagnostics {
    return {
      audioContextSupported: isAudioContextSupported(),
      htmlAudioSupported: isHtmlAudioSupported(),
      initialContextState: this.initialContextState,
      currentContextState: this.audioCtx?.state ?? "none",
      fallbackActive: this.fallbackActive,
      lastBeepAttemptMs: this.lastBeepAttemptMs,
      lastOscillatorStarted: this.lastOscillatorStarted,
      lastFallbackPlayResolved: this.lastFallbackPlayResolved,
      lastErrorMessage: this.lastErrorMessage,
    };
  }

  private ensureContext(): AudioContext | null {
    if (!this.audioCtx) {
      this.audioCtx = createAudioContext();
      if (this.audioCtx && this.initialContextState === "none") {
        this.initialContextState = this.audioCtx.state;
      }
    }
    return this.audioCtx;
  }

  private stopFallbackAudio() {
    if (this.fallbackAudio) {
      this.fallbackAudio.pause();
      this.fallbackAudio.src = "";
      this.fallbackAudio = null;
    }
    this.fallbackActive = false;
  }

  private markAttempt() {
    this.lastBeepAttemptMs = Date.now();
  }

  private buildResult(
    clickedAtMs: number,
    success: boolean,
    resumeSuccess: boolean | null,
    errorMessage: string | null
  ): CaptureAudioActionResult {
    return {
      success,
      clickedAtMs,
      resumeSuccess,
      contextStateAfter: this.audioCtx?.state ?? "none",
      oscillatorStarted: this.lastOscillatorStarted,
      fallbackPlayResolved: this.lastFallbackPlayResolved,
      errorMessage,
    };
  }

  async unlockAudio(): Promise<CaptureAudioActionResult> {
    const clickedAtMs = Date.now();
    this.lastOscillatorStarted = false;
    this.lastFallbackPlayResolved = null;
    this.lastErrorMessage = null;

    const ctx = this.ensureContext();
    if (!ctx) {
      const fallback = await this.playFallbackBeep("beep");
      return this.buildResult(clickedAtMs, fallback.success, null, fallback.errorMessage);
    }

    let resumeSuccess: boolean | null = true;
    try {
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
      if (ctx.state === "running") {
        this.unlocked = true;
        this.blocked = false;
        this.fallbackActive = false;
        return this.buildResult(clickedAtMs, true, resumeSuccess, null);
      }
      const fallback = await this.playFallbackBeep("beep");
      if (!fallback.success) this.blocked = true;
      return this.buildResult(clickedAtMs, fallback.success, resumeSuccess, fallback.errorMessage);
    } catch (err) {
      resumeSuccess = false;
      this.lastErrorMessage = err instanceof Error ? err.message : String(err);
      const fallback = await this.playFallbackBeep("beep");
      if (!fallback.success) this.blocked = true;
      return this.buildResult(clickedAtMs, fallback.success, resumeSuccess, this.lastErrorMessage);
    }
  }

  async playFallbackBeep(mode: CaptureAudioSoundMode): Promise<{
    success: boolean;
    errorMessage: string | null;
  }> {
    if (typeof window === "undefined" || mode === "light") {
      this.blocked = true;
      this.unlocked = false;
      this.lastFallbackPlayResolved = false;
      return { success: false, errorMessage: "HTMLAudio unavailable" };
    }

    this.markAttempt();
    this.lastOscillatorStarted = false;

    try {
      const { frequency, durationS, peak, wave } = soundParams(mode);
      const uri = createWavDataUri(frequency, durationS, peak * this.volumeValue, wave);
      this.stopFallbackAudio();
      const audio = new Audio(uri);
      audio.volume = Math.min(1, 0.85 * this.volumeValue + 0.15);
      await audio.play();
      this.fallbackAudio = audio;
      this.fallbackActive = true;
      this.blocked = false;
      this.unlocked = true;
      this.lastFallbackPlayResolved = true;
      this.lastErrorMessage = null;
      return { success: true, errorMessage: null };
    } catch (err) {
      this.fallbackActive = false;
      this.blocked = true;
      this.unlocked = false;
      this.lastFallbackPlayResolved = false;
      this.lastErrorMessage = err instanceof Error ? err.message : String(err);
      return { success: false, errorMessage: this.lastErrorMessage };
    }
  }

  async playTestSound(mode: CaptureAudioSoundMode): Promise<CaptureAudioActionResult> {
    const clickedAtMs = Date.now();
    this.lastOscillatorStarted = false;
    this.lastFallbackPlayResolved = null;
    this.lastErrorMessage = null;

    if (mode === "light") {
      this.onBeatTick?.();
      return this.buildResult(clickedAtMs, true, null, null);
    }

    const unlock = await this.unlockAudio();
    if (!unlock.success) {
      return unlock;
    }

    this.markAttempt();
    const ctx = this.audioCtx;
    if (ctx && ctx.state === "running") {
      this.lastOscillatorStarted = scheduleTone(ctx, ctx.currentTime + 0.02, mode, this.volumeValue);
      this.blocked = false;
      this.onBeatTick?.();
      return this.buildResult(clickedAtMs, true, true, null);
    }

    const fallback = await this.playFallbackBeep(mode);
    if (fallback.success) this.onBeatTick?.();
    return this.buildResult(clickedAtMs, fallback.success, unlock.resumeSuccess, fallback.errorMessage);
  }

  getContext(): AudioContext | null {
    return this.audioCtx;
  }

  playBeatAtAudioTime(beatTimeS: number, mode: CaptureAudioSoundMode) {
    if (mode === "light" || !this.unlocked) return;

    this.markAttempt();
    const ctx = this.audioCtx;
    if (ctx && ctx.state === "running") {
      this.lastOscillatorStarted = scheduleTone(ctx, beatTimeS, mode, this.volumeValue);
      return;
    }
    void this.playFallbackBeep(mode);
  }

  startMetronomeTest(bpm: number, durationMs: number, mode: CaptureAudioSoundMode) {
    this.stopMetronomeTest();
    if (mode === "light") return;

    this.metronomeRunning = true;
    const intervalMs = 60000 / bpm;
    const endAt = Date.now() + durationMs;
    let nextBeat = Date.now();

    const tick = () => {
      if (!this.metronomeRunning || Date.now() >= endAt) {
        this.stopMetronomeTest();
        return;
      }

      const delay = Math.max(0, nextBeat - Date.now());
      const timeoutId = setTimeout(() => {
        if (!this.metronomeRunning) return;
        const ctx = this.audioCtx;
        if (ctx && ctx.state === "running" && this.unlocked) {
          this.lastOscillatorStarted = scheduleTone(
            ctx,
            ctx.currentTime + 0.005,
            mode,
            this.volumeValue
          );
        } else {
          void this.playFallbackBeep(mode);
        }
        this.onBeatTick?.();
      }, delay);
      this.metronomeBeatTimeouts.push(timeoutId);
      nextBeat += intervalMs;

      this.metronomeTimer = setTimeout(tick, Math.max(25, intervalMs / 2));
    };

    tick();
  }

  stopMetronomeTest() {
    this.metronomeRunning = false;
    if (this.metronomeTimer !== null) {
      clearTimeout(this.metronomeTimer);
      this.metronomeTimer = null;
    }
    for (const t of this.metronomeBeatTimeouts) {
      clearTimeout(t);
    }
    this.metronomeBeatTimeouts = [];
    this.stopFallbackAudio();
  }

  dispose() {
    this.stopMetronomeTest();
    void this.audioCtx?.close().catch(() => undefined);
    this.audioCtx = null;
    this.unlocked = false;
    this.blocked = false;
  }
}
