"use client";

import { Button } from "@/components/ui/button";
import { CaptureRhythmPanel } from "@/components/athlete/capture-rhythm-panel";
import { cn } from "@/lib/utils";
import type { UseCaptureMetronomeResult } from "@/lib/capture/capture-metronome";

export interface CaptureRhythmSheetProps {
  open: boolean;
  onClose: () => void;
  rhythm: UseCaptureMetronomeResult;
  targetBpm?: number | null;
  disabled?: boolean;
  onBpmChange?: (bpm: number) => void;
  onMetronomeStartWallMs?: (ms: number | null) => void;
}

/**
 * Bottom sheet for BPM/rhythm settings — hidden by default in fullscreen capture.
 */
export function CaptureRhythmSheet({
  open,
  onClose,
  rhythm,
  targetBpm,
  disabled = false,
  onBpmChange,
  onMetronomeStartWallMs,
}: CaptureRhythmSheetProps) {
  if (!open) return null;

  return (
    <>
      <button
        type="button"
        className="absolute inset-0 z-40 bg-black/50"
        aria-label="Close rhythm settings"
        onClick={onClose}
      />
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 z-50 flex flex-col gap-3 rounded-t-xl",
          "border border-white/10 bg-black/90 px-4 pt-4 backdrop-blur-md",
          "pb-[max(1rem,env(safe-area-inset-bottom))]"
        )}
        role="dialog"
        aria-label="Rhythm and BPM"
        data-testid="capture-rhythm-sheet"
      >
        <div className="mx-auto h-1 w-10 rounded-full bg-white/30" aria-hidden />
        <div className="flex items-center justify-between">
          <p className="font-mono text-xs uppercase tracking-[0.12em] text-white/60">Rhythm / BPM</p>
          <Button type="button" variant="primary" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
        <CaptureRhythmPanel
          rhythm={rhythm}
          targetBpm={targetBpm}
          disabled={disabled}
          autoStart={false}
          hideSoundControls
          rhythmEnabled
          variant="compact"
          onBpmChange={onBpmChange}
          onMetronomeStartWallMs={onMetronomeStartWallMs}
        />
        <p className="text-[10px] text-white/50">
          Changing BPM does not start recording. Tap Record when ready.
        </p>
      </div>
    </>
  );
}
