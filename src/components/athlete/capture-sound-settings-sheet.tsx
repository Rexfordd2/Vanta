"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type {
  CaptureMetronomeSoundMode,
  CaptureMetronomeSoundStatus,
  UseCaptureMetronomeResult,
} from "@/lib/capture/capture-metronome";
import { soundStatusLabel } from "@/components/athlete/capture-rhythm-panel";

const SOUND_MODE_OPTIONS: Array<{ id: CaptureMetronomeSoundMode; label: string }> = [
  { id: "light", label: "Light only" },
  { id: "beep", label: "Beep" },
  { id: "tone", label: "Soft tone" },
];

export interface CaptureSoundSettingsSheetProps {
  open: boolean;
  onClose: () => void;
  rhythm: UseCaptureMetronomeResult;
  disabled?: boolean;
  onSoundModeSelected?: () => void;
}

/**
 * Bottom sheet for metronome sound configuration. Closes on Done or mode selection
 * without starting recording.
 */
export function CaptureSoundSettingsSheet({
  open,
  onClose,
  rhythm,
  disabled = false,
  onSoundModeSelected,
}: CaptureSoundSettingsSheetProps) {
  const {
    soundMode,
    setSoundMode,
    soundStatus,
    volume,
    setVolume,
    unlockAudio,
    playTestBeep,
    diagnostics,
  } = rhythm;

  if (!open) return null;

  const showSoundUnlock =
    soundMode !== "light" &&
    (soundStatus === "tap_to_enable" || soundStatus === "blocked");

  function selectMode(mode: CaptureMetronomeSoundMode) {
    setSoundMode(mode);
    onSoundModeSelected?.();
    onClose();
  }

  async function handleEnableSound() {
    await unlockAudio();
  }

  async function handleTestBeep() {
    await playTestBeep();
  }

  const showDiagnostics =
    process.env.NODE_ENV !== "production" ||
    process.env.NEXT_PUBLIC_CAPTURE_AUDIO_DEBUG === "1";

  return (
    <>
      <button
        type="button"
        className="absolute inset-0 z-40 bg-black/50"
        aria-label="Close sound settings"
        onClick={onClose}
      />
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 z-50 flex flex-col gap-4 rounded-t-xl",
          "border border-white/10 bg-black/90 px-4 pt-4 backdrop-blur-md",
          "pb-[max(1rem,env(safe-area-inset-bottom))]"
        )}
        role="dialog"
        aria-label="Sound settings"
      >
        <div className="mx-auto h-1 w-10 rounded-full bg-white/30" aria-hidden />
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.12em] text-white/60">Sound</p>
          <p className="text-sm text-white/90">{soundStatusLabel(soundMode, soundStatus)}</p>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label="Metronome sound mode">
          {SOUND_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              aria-pressed={soundMode === opt.id}
              onClick={() => selectMode(opt.id)}
              className={cn(
                "rounded-sm border px-3 py-2 text-sm transition-colors",
                soundMode === opt.id
                  ? "border-signal-red bg-signal-red/15 text-white"
                  : "border-white/20 bg-black/40 text-white/80 hover:border-white/40"
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {soundMode !== "light" ? (
          <div className="space-y-2">
            <label className="flex items-center justify-between text-xs text-white/70">
              <span>Volume</span>
              <span className="font-mono tabular-nums">{Math.round(volume * 100)}%</span>
            </label>
            <input
              type="range"
              min={0.3}
              max={1}
              step={0.05}
              value={volume}
              disabled={disabled}
              onChange={(e) => setVolume(Number(e.target.value))}
              className="w-full accent-signal-red"
              aria-label="Metronome volume"
            />
          </div>
        ) : null}

        {soundStatus === "blocked" ? (
          <p className="text-xs text-signal-amber">
            Sound is blocked. Turn volume up, disable silent mode if needed, and tap Enable Sound
            again.
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {showSoundUnlock ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={disabled}
              onPointerDown={(e) => {
                e.preventDefault();
                void handleEnableSound();
              }}
            >
              Enable Sound
            </Button>
          ) : null}
          {soundMode !== "light" ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-white"
              disabled={disabled}
              onPointerDown={(e) => {
                e.preventDefault();
                void handleTestBeep();
              }}
            >
              Test Beep
            </Button>
          ) : null}
          <Button type="button" variant="primary" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>

        {showDiagnostics ? (
          <p className="font-mono text-[10px] text-white/40" data-testid="capture-audio-diagnostics">
            ctx: {diagnostics.audioContextState ?? "none"} · fallback:{" "}
            {diagnostics.fallbackActive ? "on" : "off"} · last:{" "}
            {diagnostics.lastBeepAttemptMs ?? "—"}
          </p>
        ) : null}
      </div>
    </>
  );
}

export function compactSoundStatusLabel(
  soundMode: CaptureMetronomeSoundMode,
  soundStatus: CaptureMetronomeSoundStatus
): string {
  if (soundMode === "light") return "Light only";
  if (soundStatus === "on") return soundMode === "tone" ? "Tone enabled" : "Beep enabled";
  if (soundStatus === "blocked") return "Sound blocked";
  return "Tap to enable sound";
}
