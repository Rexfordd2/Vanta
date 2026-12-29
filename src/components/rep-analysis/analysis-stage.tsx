"use client";

import { forwardRef } from "react";
import { cn } from "@/lib/utils";
import type { AnalyzedRep, RepAnalysis } from "@/lib/rep-analysis/rep-analysis";
import type { JointReading } from "@/lib/rep-analysis/rep-joints";
import { skeletonDots, type OverlayLine } from "@/lib/rep-analysis/pose-skeleton";
import {
  formatSpeed,
  scoreTone,
  scoreToneLabel,
  SCORE_TONE_CLASSES,
  ungradedReason,
  type LiveSample,
} from "@/lib/rep-analysis/analysis-live";
import { formatTravel } from "@/lib/rep-analysis/rep-joints";

/** Places a value label beside its marker, away from the nearest frame edge. */
function labelSide(x: number): "left" | "right" {
  return x > 0.62 ? "left" : "right";
}

const LINE_CLASS: Record<OverlayLine["side"], string> = {
  left: "stroke-vanta-cyan",
  right: "stroke-vanta-lime",
  centre: "stroke-white/85",
};

export function StageGrade({ analysis }: { analysis: RepAnalysis }) {
  const tone = scoreTone(analysis.setScore);
  const styles = SCORE_TONE_CLASSES[tone];
  return (
    <div data-testid="stage-grade" className="text-right" aria-label="Set grade">
      {analysis.setScore != null ? (
        <>
          <p className="font-display text-[2.6rem] font-bold leading-none tabular-nums text-white drop-shadow">
            {analysis.setScore}
            <span className="ml-0.5 align-top text-sm font-semibold text-white/70">/100</span>
          </p>
          <p className={cn("mt-0.5 text-[10px] font-mono uppercase tracking-[0.14em]", styles.text)}>
            {scoreToneLabel(analysis.setScore)} · {analysis.scoredCount} {analysis.scoredCount === 1 ? "rep" : "reps"}
          </p>
        </>
      ) : (
        <>
          <p className="font-display text-2xl font-bold leading-none text-white/80">Not graded</p>
          <p className="mt-1 max-w-[9rem] text-[10px] leading-snug text-white/70">{ungradedReason(analysis.reps)}</p>
        </>
      )}
    </div>
  );
}

export interface AnalysisStageProps {
  analysis: RepAnalysis;
  videoUrl: string;
  aspect: string;
  lines: readonly OverlayLine[];
  readings: readonly JointReading[];
  rep: AnalyzedRep | null;
  phase: string | null;
  live: LiveSample;
  showSkeleton: boolean;
  onTogglePlay: () => void;
}

/**
 * The video with everything that moves drawn on it: skeleton lines, numbered
 * joint markers with their live values, the set grade, the rep and phase,
 * and the hips' travel and speed now. Sized to the clip's own shape so the
 * overlay lines up with the body.
 */
export const AnalysisStage = forwardRef<HTMLVideoElement, AnalysisStageProps>(function AnalysisStage(
  { analysis, videoUrl, aspect, lines, readings, rep, phase, live, showSkeleton, onTogglePlay },
  videoRef
) {
  const dots = showSkeleton ? skeletonDots(lines) : [];
  const [aw, ah] = aspect.split("/").map((v) => Number(v));
  const ratio = aw && ah ? aw / ah : 9 / 16;
  const repTone = SCORE_TONE_CLASSES[scoreTone(rep?.score ?? null)];
  const phaseLabel = phase ? analysis.phases.find((p) => p.id === phase)?.label ?? null : null;
  const speed = formatSpeed(live.speed, analysis.unit);
  return (
    <div
      data-testid="analysis-stage"
      className="relative mx-auto overflow-hidden rounded-md bg-black shadow-vanta-md ring-1 ring-white/10"
      style={{
        aspectRatio: aspect,
        width: `min(100%, calc(var(--stage-h) * (${aspect})))`,
      }}
    >
      <video
        ref={videoRef}
        src={videoUrl}
        playsInline
        muted
        preload="auto"
        onClick={onTogglePlay}
        className="absolute inset-0 h-full w-full object-fill"
      />

      {showSkeleton ? (
        <svg
          data-testid="skeleton-overlay"
          className="pointer-events-none absolute inset-0 h-full w-full"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {lines.map((line) => (
            <line
              key={line.id}
              x1={line.from.x * 100}
              y1={line.from.y * 100}
              x2={line.to.x * 100}
              y2={line.to.y * 100}
              className={LINE_CLASS[line.side]}
              strokeWidth={3}
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {dots.map((p) => (
            <ellipse
              key={`${p.x}-${p.y}`}
              cx={p.x * 100}
              cy={p.y * 100}
              rx={0.9}
              ry={0.9 * ratio}
              className="fill-white"
            />
          ))}
        </svg>
      ) : null}

      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {readings.map((r) =>
          r.anchor ? (
            <span
              key={r.id}
              data-testid={`joint-marker-${r.number}`}
              className="absolute -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${r.anchor.x * 100}%`, top: `${r.anchor.y * 100}%` }}
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-vanta-lime text-[12px] font-bold text-black shadow-[0_0_0_2px_rgb(0_0_0/0.55)]">
                {r.number}
              </span>
              {r.value ? (
                <span
                  data-testid={`joint-value-${r.number}`}
                  className={cn(
                    "absolute top-1/2 -translate-y-1/2 whitespace-nowrap rounded-sm bg-black/70 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-white",
                    labelSide(r.anchor.x) === "right" ? "left-7" : "right-7"
                  )}
                >
                  {r.value}
                </span>
              ) : null}
            </span>
          ) : null
        )}
      </div>

      {/* Top: what this is and the grade. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 bg-gradient-to-b from-black/80 via-black/40 to-transparent px-3 pb-8 pt-2.5">
        <div className="min-w-0">
          <p className="font-display text-lg font-bold uppercase leading-tight tracking-wide text-white">
            {analysis.exercise?.title ?? analysis.movementId}
          </p>
          <p data-testid="stage-rep" className="text-[11px] text-white/75">
            {analysis.reps.length === 0 ? "No reps found" : `Rep ${rep?.index ?? 1} of ${analysis.reps.length}`}
            {rep ? (
              <span className={cn("ml-1.5 font-mono font-semibold", repTone.text)}>
                {rep.scored ? rep.score : "not scored"}
              </span>
            ) : null}
          </p>
        </div>
        <StageGrade analysis={analysis} />
      </div>

      {/* Bottom: phase and the hips now. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pb-2.5 pt-10">
        <div className="flex items-end justify-between gap-3">
          <div data-testid="stage-live" className="min-w-0">
            <p className="font-display text-[1.9rem] font-bold leading-none tabular-nums text-white">
              {live.value != null ? formatTravel(live.value, analysis.unit) : "—"}
            </p>
            <p className="mt-0.5 text-[11px] text-white/75">
              {analysis.exercise?.travelLabel ?? "Hips vs start"}
              {speed ? (
                <span className="ml-1.5 font-mono text-vanta-cyan">
                  {live.direction === "up" ? "▲" : live.direction === "down" ? "▼" : "•"} {speed}
                </span>
              ) : null}
            </p>
          </div>
          {phaseLabel ? (
            <span
              data-testid="stage-phase"
              className="shrink-0 rounded-sm bg-vanta-cyan px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-black"
            >
              {phaseLabel}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
});
