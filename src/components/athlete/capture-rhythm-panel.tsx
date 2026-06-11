"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  useCaptureMetronome,
  type CaptureMetronomeSoundMode,
} from "@/lib/capture/capture-metronome";
import { sanitizeMetronomeBpm } from "@/lib/game/metronome";

const BPM_MIN = 20;
const BPM_MAX = 240;

const SOUND_MODE_OPTIONS: Array<{ id: CaptureMetronomeSoundMode; label: string }> = [
  { id: "light", label: "Light only" },
  { id: "beep", label: "Beep" },
  { id: "tone", label: "Soft tone" },
];

export interface CaptureRhythmPanelProps {
  initialBpm?: number;
  targetBpm?: number | null;
  disabled?: boolean;
  autoStart?: boolean;
  onMetronomeStartWallMs?: (ms: number | null) => void;
  onBpmChange?: (bpm: number) => void;
  onRhythmActiveChange?: (active: boolean) => void;
  /** When true, show rhythm/BPM readiness indicator on capture overlay. */
  rhythmEnabled?: boolean;
}

function soundStatusLabel(
  soundMode: CaptureMetronomeSoundMode,
  soundStatus: "off" | "on" | "tap_to_enable"
): string {
  if (soundMode === "light") return "Sound off (light only)";
  if (soundStatus === "on") return "Sound on";
  return "Tap to enable sound";
}

/**
 * Capture-safe BPM/metronome controls. Plays audible clicks for the athlete
 * during live recording; clicks are not embedded in protected external music.
 */
export function CaptureRhythmPanel({
  initialBpm = 60,
  targetBpm,
  disabled = false,
  autoStart = false,
  onMetronomeStartWallMs,
  onBpmChange,
  onRhythmActiveChange,
  rhythmEnabled = true,
}: CaptureRhythmPanelProps) {
  const resolvedInitial = sanitizeMetronomeBpm(targetBpm ?? initialBpm);
  const rhythm = useCaptureMetronome(resolvedInitial, "beep");
  const {
    bpm,
    setBpm,
    soundMode,
    setSoundMode,
    soundStatus,
    status,
    beatCount,
    isPulsing,
    metronomeStartWallMs,
    unlockAudio,
    playTestBeep,
    start,
    stop,
    reset,
  } = rhythm;
  const [bpmInput, setBpmInput] = useState(String(bpm));
  const [unlockPending, setUnlockPending] = useState(false);

  useEffect(() => {
    setBpmInput(String(bpm));
  }, [bpm]);

  useEffect(() => {
    if (targetBpm != null) {
      setBpm(sanitizeMetronomeBpm(targetBpm));
    }
  }, [targetBpm, setBpm]);

  useEffect(() => {
    onBpmChange?.(bpm);
  }, [bpm, onBpmChange]);

  useEffect(() => {
    onMetronomeStartWallMs?.(metronomeStartWallMs);
  }, [metronomeStartWallMs, onMetronomeStartWallMs]);

  useEffect(() => {
    onRhythmActiveChange?.(status === "running" && rhythmEnabled);
  }, [status, rhythmEnabled, onRhythmActiveChange]);

  useEffect(() => {
    if (autoStart && !disabled) {
      start();
      return () => {
        stop();
      };
    }
    if (!autoStart && status === "running") {
      stop();
    }
    return undefined;
  }, [autoStart, disabled, start, stop, status]);

  useEffect(() => {
    return () => {
      reset();
    };
  }, [reset]);

  const isRunning = status === "running";
  const showSoundUnlock = soundMode !== "light" && soundStatus === "tap_to_enable";

  async function handleEnableSound() {
    setUnlockPending(true);
    try {
      await unlockAudio();
    } finally {
      setUnlockPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-sm border border-edge/60 bg-depth/30 p-4">
      <div className="flex items-center gap-3">
        <div
          aria-hidden
          className={cn(
            "h-5 w-5 rounded-full transition-all duration-75",
            isPulsing && isRunning ? "scale-125 bg-signal-red" : "bg-edge"
          )}
        />
        <div className="min-w-0 flex-1">
          <p className="font-mono text-xs uppercase tracking-[0.12em] text-fg-muted">Metronome</p>
          <p className="font-mono text-2xl font-bold tabular-nums text-fg">{bpm}</p>
          <p className="text-xs text-fg-subtle">
            BPM · beat feedback for your set
            {targetBpm != null ? ` · target ${targetBpm}` : ""}
          </p>
        </div>
        {isRunning ? (
          <p className="font-mono text-xs tabular-nums text-fg-muted" aria-live="polite">
            beat {beatCount + 1}
          </p>
        ) : null}
      </div>

      <input
        type="range"
        min={BPM_MIN}
        max={BPM_MAX}
        step={1}
        value={bpm}
        disabled={disabled || isRunning}
        onChange={(e) => {
          const next = Number(e.target.value);
          setBpm(next);
          setBpmInput(String(next));
        }}
        className="w-full accent-signal-red disabled:opacity-[0.52]"
        aria-label="Capture BPM"
      />

      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="capture-bpm-input" className="text-xs uppercase tracking-[0.12em] text-fg-subtle">
          BPM
        </label>
        <input
          id="capture-bpm-input"
          type="number"
          min={BPM_MIN}
          max={BPM_MAX}
          value={bpmInput}
          disabled={disabled || isRunning}
          onChange={(e) => setBpmInput(e.target.value)}
          onBlur={() => {
            const parsed = Number(bpmInput);
            setBpm(Number.isNaN(parsed) ? bpm : parsed);
          }}
          className="w-20 rounded-sm border border-edge bg-depth px-2 py-1 font-mono text-sm tabular-nums text-fg"
        />
        <Button
          type="button"
          variant={isRunning ? "secondary" : "primary"}
          size="sm"
          disabled={disabled}
          onClick={() => (isRunning ? stop() : start())}
        >
          {isRunning ? "Stop metronome" : "Start metronome"}
        </Button>
      </div>

      <div className="space-y-2">
        <p className="text-xs uppercase tracking-[0.12em] text-fg-subtle">Sound</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Metronome sound mode">
          {SOUND_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={disabled || isRunning}
              aria-pressed={soundMode === opt.id}
              onClick={() => setSoundMode(opt.id)}
              className={cn(
                "rounded-sm border px-2 py-1 text-xs transition-colors",
                soundMode === opt.id
                  ? "border-signal-red bg-signal-red/10 text-fg"
                  : "border-edge bg-depth text-fg-subtle hover:border-edge-strong"
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-fg-muted" aria-live="polite">
          {soundStatusLabel(soundMode, soundStatus)}
        </p>
        <div className="flex flex-wrap gap-2">
          {showSoundUnlock ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={disabled || unlockPending}
              onClick={() => void handleEnableSound()}
            >
              {unlockPending ? "Enabling…" : "Tap to enable sound"}
            </Button>
          ) : null}
          {soundMode !== "light" ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => void playTestBeep()}
            >
              Test beep
            </Button>
          ) : null}
        </div>
      </div>

      <p className="text-xs text-fg-subtle">
        Metronome cues play live during recording. External music may not be saved into the
        recorded clip.
      </p>
      <p className="text-xs text-fg-subtle">
        Start your song in Spotify, then return here and enable metronome cues. Both can play
        together when your device allows.
      </p>
    </div>
  );
}
