"use client";

import { Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";
import { focusRingClass } from "@/components/ui/button";
import type { AnalyzedRep } from "@/lib/rep-analysis/rep-analysis";
import { scoreTone, SCORE_TONE_CLASSES } from "@/lib/rep-analysis/analysis-live";
import { formatClock } from "@/lib/rep-analysis/coach-notes";

export const PLAYBACK_RATES = [1, 0.5, 0.25] as const;
export type PlaybackRate = (typeof PLAYBACK_RATES)[number];

/**
 * Play, slow motion and a scrubber with each rep marked in its score colour,
 * so the athlete can jump straight to a rep from under the video.
 */
export function AnalysisTransport({
  playing,
  currentMs,
  durationMs,
  reps,
  rate,
  showSkeleton,
  onTogglePlay,
  onSeek,
  onRate,
  onToggleSkeleton,
}: {
  playing: boolean;
  currentMs: number;
  durationMs: number;
  reps: readonly AnalyzedRep[];
  rate: PlaybackRate;
  showSkeleton: boolean;
  onTogglePlay: () => void;
  onSeek: (ms: number) => void;
  onRate: (rate: PlaybackRate) => void;
  onToggleSkeleton: () => void;
}) {
  const span = Math.max(durationMs, 1);
  const nextRate = PLAYBACK_RATES[(PLAYBACK_RATES.indexOf(rate) + 1) % PLAYBACK_RATES.length]!;
  return (
    <div data-testid="analysis-transport" className="flex items-center gap-2">
      <button
        type="button"
        onClick={onTogglePlay}
        aria-label={playing ? "Pause" : "Play"}
        className={cn(
          focusRingClass,
          "flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-fg text-canvas transition-transform active:scale-95"
        )}
      >
        {playing ? <Pause className="size-5" aria-hidden /> : <Play className="ml-0.5 size-5" aria-hidden />}
      </button>
      <div className="relative min-w-0 flex-1">
        <div className="relative h-11">
          <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-edge" />
          {reps.map((rep) => (
            <span
              key={rep.index}
              data-testid={`timeline-rep-${rep.index}`}
              className={cn(
                "absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full opacity-90",
                SCORE_TONE_CLASSES[scoreTone(rep.score)].fill
              )}
              style={{
                left: `${(rep.startMs / span) * 100}%`,
                width: `${Math.max(((rep.endMs - rep.startMs) / span) * 100, 1)}%`,
              }}
            />
          ))}
          <span
            className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-fg shadow"
            style={{ left: `${Math.min(100, (currentMs / span) * 100)}%` }}
            aria-hidden
          />
          <input
            type="range"
            min={0}
            max={span}
            step={10}
            value={Math.min(currentMs, span)}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Position in clip"
            aria-valuetext={formatClock(currentMs)}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            style={{ touchAction: "pan-y" }}
          />
        </div>
      </div>
      <span className="w-12 shrink-0 text-right font-mono text-[11px] tabular-nums text-fg-subtle">{formatClock(currentMs)}</span>
      <button
        type="button"
        onClick={() => onRate(nextRate)}
        aria-label={`Playback speed ${rate}x, change to ${nextRate}x`}
        className={cn(focusRingClass, "h-9 min-w-[3rem] shrink-0 rounded-sm border border-edge bg-depth px-2 font-mono text-xs text-fg")}
      >
        {rate}x
      </button>
      <button
        type="button"
        onClick={onToggleSkeleton}
        aria-pressed={showSkeleton}
        aria-label="Show lines on the video"
        className={cn(
          focusRingClass,
          "h-9 shrink-0 rounded-sm border px-2 font-mono text-[10px] uppercase tracking-[0.12em]",
          showSkeleton ? "border-vanta-lime/70 bg-vanta-lime/10 text-fg" : "border-edge bg-depth text-fg-subtle"
        )}
      >
        Lines
      </button>
    </div>
  );
}
