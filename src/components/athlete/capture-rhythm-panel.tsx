"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useCaptureMetronome } from "@/lib/capture/capture-metronome";
import { sanitizeMetronomeBpm } from "@/lib/game/metronome";

const BPM_MIN = 20;
const BPM_MAX = 240;

export interface CaptureRhythmPanelProps {
  initialBpm?: number;
  targetBpm?: number | null;
  disabled?: boolean;
  autoStart?: boolean;
  onMetronomeStartWallMs?: (ms: number | null) => void;
  onBpmChange?: (bpm: number) => void;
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
}: CaptureRhythmPanelProps) {
  const resolvedInitial = sanitizeMetronomeBpm(targetBpm ?? initialBpm);
  const rhythm = useCaptureMetronome(resolvedInitial);
  const {
    bpm,
    setBpm,
    status,
    beatCount,
    isPulsing,
    metronomeStartWallMs,
    start,
    stop,
    reset,
  } = rhythm;
  const [bpmInput, setBpmInput] = useState(String(bpm));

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
          <p className="font-mono text-2xl font-bold tabular-nums text-fg">{bpm}</p>
          <p className="text-xs text-fg-subtle">
            BPM metronome · beat feedback for your set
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

      <p className="text-xs text-fg-subtle">
        Metronome plays live while you move. Protected Spotify or external music may not be
        embedded in the recorded clip; analysis uses your video movement.
      </p>
    </div>
  );
}
