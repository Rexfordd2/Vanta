"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import type { RepAnalysis } from "@/lib/rep-analysis/rep-analysis";
import { readJoints } from "@/lib/rep-analysis/rep-joints";
import { frameAt, type VideoSize } from "@/lib/rep-analysis/rep-geometry";
import { poseAt, skeletonLines } from "@/lib/rep-analysis/pose-skeleton";
import { liveSampleAt } from "@/lib/rep-analysis/analysis-live";
import { coachReviewReducer, EMPTY_COACH_REVIEW } from "@/lib/rep-analysis/coach-notes";
import { phaseAtTime, RepAnalysisPanel, repAtTime } from "@/components/rep-analysis/rep-analysis-panel";
import { AnalysisStage } from "@/components/rep-analysis/analysis-stage";
import { AnalysisTransport, type PlaybackRate } from "@/components/rep-analysis/analysis-transport";

/**
 * The analysis studio. On a phone the video stays pinned under the header
 * with the grade, rep, phase, skeleton lines and live numbers drawn on it,
 * and the panel scrolls underneath. On a wide screen the video sits on the
 * left and the panel on the right.
 *
 * Everything on the video follows the playhead: the skeleton is drawn from
 * the pose frames blended to the exact time, while joint values and the
 * hips' travel come from the nearest measured frame, so no number is
 * invented between samples.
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
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState<PlaybackRate>(1);
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [clipMs, setClipMs] = useState(durationMs);
  const [review, dispatch] = useReducer(coachReviewReducer, EMPTY_COACH_REVIEW);
  const sorted = useMemo(() => [...frames].sort((a, b) => a.timestampMs - b.timestampMs), [frames]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let raf = 0;
    const tick = () => {
      setCurrentMs(Math.round(video.currentTime * 1000));
      if (!video.paused && !video.ended) raf = requestAnimationFrame(tick);
    };
    const onPlay = () => {
      setPlaying(true);
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(tick);
    };
    const onPause = () => {
      setPlaying(false);
      setCurrentMs(Math.round(video.currentTime * 1000));
    };
    const onSeeked = () => setCurrentMs(Math.round(video.currentTime * 1000));
    const onMeta = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) setClipMs(Math.round(video.duration * 1000));
    };
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("ended", onPause);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("timeupdate", onSeeked);
    video.addEventListener("loadedmetadata", onMeta);
    return () => {
      cancelAnimationFrame(raf);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onPause);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("timeupdate", onSeeked);
      video.removeEventListener("loadedmetadata", onMeta);
    };
  }, []);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = rate;
  }, [rate]);

  const onSeek = useCallback((ms: number) => {
    const video = videoRef.current;
    setCurrentMs(ms);
    if (video) video.currentTime = Math.max(0, ms / 1000);
  }, []);

  const onTogglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      const attempt = video.play();
      if (attempt && typeof attempt.catch === "function") attempt.catch(() => setPlaying(false));
    } else {
      video.pause();
    }
  }, []);

  const frame = useMemo(() => frameAt(sorted, currentMs), [sorted, currentMs]);
  const pose = useMemo(() => poseAt(sorted, currentMs), [sorted, currentMs]);
  const lines = useMemo(() => skeletonLines(pose), [pose]);
  const live = useMemo(() => liveSampleAt(analysis.travel, currentMs), [analysis.travel, currentMs]);
  const readings = useMemo(() => {
    if (!analysis.exercise) return [];
    const measured = readJoints(analysis.exercise, frame, videoSize, live.value, analysis.unit);
    // Markers ride on the blended pose so they move with the lines; values stay from the measured frame.
    const drawn = readJoints(analysis.exercise, pose, videoSize, live.value, analysis.unit);
    return measured.map((m, i) => ({ ...m, anchor: drawn[i]?.anchor ?? m.anchor }));
  }, [analysis, frame, pose, videoSize, live.value]);

  const rep = repAtTime(analysis.reps, currentMs);
  const phase = rep && currentMs >= rep.startMs && currentMs <= rep.endMs + 250 ? phaseAtTime(rep, currentMs) : null;
  const aspect = videoSize && videoSize.height > 0 ? `${videoSize.width} / ${videoSize.height}` : "9 / 16";
  const span = Math.max(clipMs, durationMs, 1);

  return (
    <div
      data-testid="rep-analysis-view"
      data-wide-stage=""
      className="grid gap-4 [--stage-h:46svh] md:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)] md:items-start md:gap-6 md:[--stage-h:calc(100svh-11rem)]"
    >
      <div
        data-testid="analysis-stage-dock"
        className="sticky top-14 z-30 -mx-4 space-y-2 border-b border-edge/50 bg-canvas/95 px-4 pb-2 pt-2 backdrop-blur-[3px] md:top-20 md:mx-0 md:border-0 md:bg-transparent md:px-0 md:pt-0"
      >
        <AnalysisStage
          ref={videoRef}
          analysis={analysis}
          videoUrl={videoUrl}
          aspect={aspect}
          lines={lines}
          readings={readings}
          rep={rep}
          phase={phase}
          live={live}
          showSkeleton={showSkeleton}
          onTogglePlay={onTogglePlay}
        />
        <AnalysisTransport
          playing={playing}
          currentMs={currentMs}
          durationMs={span}
          reps={analysis.reps}
          rate={rate}
          showSkeleton={showSkeleton}
          onTogglePlay={onTogglePlay}
          onSeek={onSeek}
          onRate={setRate}
          onToggleSkeleton={() => setShowSkeleton((v) => !v)}
        />
      </div>
      <RepAnalysisPanel
        analysis={analysis}
        currentMs={currentMs}
        durationMs={span}
        readings={readings}
        review={review}
        dispatch={dispatch}
        onSeek={onSeek}
      />
    </div>
  );
}
