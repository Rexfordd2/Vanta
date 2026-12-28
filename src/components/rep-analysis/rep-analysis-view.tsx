"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import type { RepAnalysis } from "@/lib/rep-analysis/rep-analysis";
import { readJoints } from "@/lib/rep-analysis/rep-joints";
import { frameAt, type VideoSize } from "@/lib/rep-analysis/rep-geometry";
import { coachReviewReducer, EMPTY_COACH_REVIEW } from "@/lib/rep-analysis/coach-notes";
import { RepAnalysisPanel } from "@/components/rep-analysis/rep-analysis-panel";

/** Nearest travel value to a time, if it was measured. */
function travelNear(analysis: RepAnalysis, ms: number): number | null {
  let best: { d: number; v: number | null } | null = null;
  for (const s of analysis.travel) {
    const d = Math.abs(s.timestampMs - ms);
    if (!best || d < best.d) best = { d, v: s.value };
  }
  return best && best.d <= 250 ? best.v : null;
}

/**
 * Video on the left with numbered joint markers drawn over it, panel on the
 * right; stacked on narrow screens. The markers come from the pose frame
 * nearest the playhead, so they move with the video without a second pose
 * loop.
 */
export function RepAnalysisView({
  analysis,
  frames,
  videoUrl,
  videoSize,
  durationMs,
}: {
  analysis: RepAnalysis;
  frames: readonly LandmarkFrame[];
  videoUrl: string;
  videoSize: VideoSize | null;
  durationMs: number;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [currentMs, setCurrentMs] = useState(0);
  const [review, dispatch] = useReducer(coachReviewReducer, EMPTY_COACH_REVIEW);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let raf = 0;
    const tick = () => {
      setCurrentMs(Math.round(video.currentTime * 1000));
      if (!video.paused && !video.ended) raf = requestAnimationFrame(tick);
    };
    const onPlay = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(tick);
    };
    const onSeeked = () => setCurrentMs(Math.round(video.currentTime * 1000));
    video.addEventListener("play", onPlay);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("timeupdate", onSeeked);
    return () => {
      cancelAnimationFrame(raf);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("timeupdate", onSeeked);
    };
  }, []);

  const onSeek = useCallback((ms: number) => {
    const video = videoRef.current;
    setCurrentMs(ms);
    if (video) video.currentTime = Math.max(0, ms / 1000);
  }, []);

  const frame = useMemo(() => frameAt(frames, currentMs), [frames, currentMs]);
  const readings = useMemo(
    () => (analysis.exercise ? readJoints(analysis.exercise, frame, videoSize, travelNear(analysis, currentMs), analysis.unit) : []),
    [analysis, frame, videoSize, currentMs]
  );
  const aspect = videoSize && videoSize.height > 0 ? `${videoSize.width} / ${videoSize.height}` : "9 / 16";

  return (
    <div data-testid="rep-analysis-view" className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)]">
      <div className="relative mx-auto w-full max-w-md md:max-w-none" style={{ aspectRatio: aspect }}>
        <video
          ref={videoRef}
          src={videoUrl}
          controls
          playsInline
          muted
          className="absolute inset-0 h-full w-full rounded-sm bg-black object-contain"
        />
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          {readings.map((r) =>
            r.anchor ? (
              <span
                key={r.id}
                data-testid={`joint-marker-${r.number}`}
                className="absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-signal-red text-[11px] font-semibold text-white shadow"
                style={{ left: `${r.anchor.x * 100}%`, top: `${r.anchor.y * 100}%` }}
              >
                {r.number}
              </span>
            ) : null
          )}
        </div>
      </div>
      <RepAnalysisPanel
        analysis={analysis}
        currentMs={currentMs}
        durationMs={durationMs}
        readings={readings}
        review={review}
        dispatch={dispatch}
        onSeek={onSeek}
      />
    </div>
  );
}
