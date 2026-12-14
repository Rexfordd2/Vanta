"use client";

/**
 * Vanta Vision: the athlete's clip with V2 overlays, mode readout, slow motion,
 * frame stepping, phase timeline, overlay toggles, a synchronized angle chart,
 * coach notes and an on-device annotated MP4 export.
 *
 * Overlays are drawn for the media time of the frame the browser presents
 * (requestVideoFrameCallback), so the skeleton sits on the frame it was measured from.
 */

import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { Button } from "@/components/ui/button";
import type { MeasurementRecord } from "@/lib/measurement/types";
import type { ScoreInputs, V2ScoreResult } from "@/lib/scoring-v2/types";
import { annotationsAt, type CoachAnnotation } from "@/lib/vision/annotations";
import { drawSceneOverlay } from "@/lib/vision/draw";
import { containRect, unproject } from "@/lib/vision/geometry";
import { hudShowsPose, type HudInput, type HudMode } from "@/lib/vision/hud";
import type { AngleId } from "@/lib/vision/readings";
import { buildScene, DEFAULT_LAYERS, layerAvailability, prepareScene, type LayerId, type SceneGhostInput, type SceneInput } from "@/lib/vision/scene";
import { checkTimelineAlignment, stepObserved, type VisionSource } from "@/lib/vision/source";
import { VISION_STATUS_NOTE } from "@/lib/vision/status";
import { VisionExportPanel } from "./vision-export-panel";
import { VisionHud, VisionLegend } from "./vision-hud";
import { VisionMetricChart } from "./vision-metric-chart";
import { VisionNotes } from "./vision-notes";
import { formatMediaTime, VisionTimeline } from "./vision-timeline";

export interface VantaVisionHandle {
  seek: (tMs: number) => void;
  play: () => void;
  pause: () => void;
  setRate: (r: number) => void;
  timeMs: () => number;
}

export interface VantaVisionPlayerProps {
  src: string;
  /** Built from the live session, or from saved pose samples once the video's size is known. */
  source: VisionSource | null | ((video: HTMLVideoElement) => VisionSource | null);
  record: MeasurementRecord | null;
  score: V2ScoreResult | null;
  scoreInputs?: ScoreInputs;
  mode: HudMode;
  hudExtras?: Omit<HudInput, "mode" | "tMs" | "record" | "score" | "deviations">;
  angleIds: readonly AngleId[];
  /** Short line under the player saying where the pose data came from. */
  provenance?: string;
  /** Who adds notes here; omit to hide the notes tool. */
  noteAuthor?: CoachAnnotation["author"];
  /** Hide export and chart, for side-by-side tiles. */
  compact?: boolean;
  onTime?: (tMs: number) => void;
  /** Vanta Ghost reference drawn over the athlete (Phase 5). */
  ghost?: SceneGhostInput | null;
  ref?: Ref<VantaVisionHandle>;
}

const RATES = [1, 0.5, 0.25] as const;

export function VantaVisionPlayer(props: VantaVisionPlayerProps) {
  const { src, record, score, scoreInputs, mode, hudExtras, angleIds, compact, onTime } = props;
  const ghost = props.ghost ?? null;
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [source, setSource] = useState<VisionSource | null>(typeof props.source === "function" ? null : props.source);
  const [durationMs, setDurationMs] = useState(0);
  const [tMs, setTMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState<number>(1);
  const [layers, setLayers] = useState<Record<LayerId, boolean>>(DEFAULT_LAYERS);
  const [alignment, setAlignment] = useState<{ ok: true } | { ok: false; detail: string }>({ ok: true });
  const [notes, setNotes] = useState<CoachAnnotation[]>([]);
  const [pendingAnchor, setPendingAnchor] = useState<{ x: number; y: number } | null>(null);
  const [chartAngle, setChartAngle] = useState<AngleId>(angleIds[0] ?? "knee");
  const sourceProp = props.source;

  useEffect(() => {
    if (typeof sourceProp !== "function") setSource(sourceProp);
  }, [sourceProp]);

  const prepared = useMemo(() => prepareScene({ record, score, scoreInputs }), [record, score, scoreInputs]);
  const poseUsable = !!source && alignment.ok;
  const sceneInput: SceneInput = useMemo(
    () => ({ source: poseUsable ? source : null, record, score, scoreInputs, mode, hudExtras, layers, angleIds, annotations: notes, prepared, ghost: poseUsable ? ghost : null }),
    [poseUsable, source, record, score, scoreInputs, mode, hudExtras, layers, angleIds, notes, prepared, ghost]
  );
  const availability = useMemo(
    () => layerAvailability({ source: poseUsable ? source : null, record, mode, ghost: poseUsable ? ghost : null }),
    [poseUsable, source, record, mode, ghost]
  );
  const scene = useMemo(() => buildScene(sceneInput, tMs), [sceneInput, tMs]);

  const draw = useCallback(
    (mediaMs: number) => {
      const c = canvasRef.current;
      const v = videoRef.current;
      if (!c || !v || !v.videoWidth) return;
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const rect = containRect(v.videoWidth, v.videoHeight, { x: 0, y: 0, w, h });
      drawSceneOverlay(ctx, buildScene(sceneInput, mediaMs), rect);
    },
    [sceneInput]
  );

  // Frame-accurate redraw loop: one draw per presented frame, at that frame's media time.
  useEffect(() => {
    const v = videoRef.current as (HTMLVideoElement & { requestVideoFrameCallback?: HTMLVideoElement["requestVideoFrameCallback"]; cancelVideoFrameCallback?: (h: number) => void }) | null;
    if (!v) return;
    let handle = 0;
    let raf = 0;
    if (typeof v.requestVideoFrameCallback === "function") {
      const tick: VideoFrameRequestCallback = (_now, meta) => {
        const ms = meta.mediaTime * 1000;
        draw(ms);
        setTMs(ms);
        onTime?.(ms);
        handle = v.requestVideoFrameCallback!(tick);
      };
      handle = v.requestVideoFrameCallback(tick);
      return () => v.cancelVideoFrameCallback?.(handle);
    }
    const loop = () => {
      const ms = v.currentTime * 1000;
      draw(ms);
      setTMs(ms);
      onTime?.(ms);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [draw, onTime]);

  // Redraw when toggles change while paused.
  useEffect(() => {
    draw(tMs);
  }, [draw, tMs]);

  const seek = useCallback((ms: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(v.duration || 0, ms / 1000));
    setTMs(ms);
  }, []);

  useImperativeHandle(
    props.ref,
    () => ({
      seek,
      play: () => void videoRef.current?.play(),
      pause: () => videoRef.current?.pause(),
      setRate: (r) => {
        if (videoRef.current) videoRef.current.playbackRate = r;
        setRate(r);
      },
      timeMs: () => (videoRef.current?.currentTime ?? 0) * 1000,
    }),
    [seek]
  );

  const frameMs = 1000 / (source?.video.sourceFrameRateHz || 30);
  const highlight = useMemo(() => {
    const rep = record?.reps.find((r) => r.startMs <= tMs && tMs < r.endMs) ?? record?.reps[0];
    if (!rep) return null;
    const i = record!.reps.indexOf(rep);
    return { label: `rep ${i + 1}`, range: { startMs: Math.max(0, rep.startMs - 250), endMs: Math.min(durationMs || rep.endMs + 250, rep.endMs + 250) } };
  }, [record, tMs, durationMs]);

  const toggle = (id: LayerId) => setLayers((l) => ({ ...l, [id]: !l[id] }));
  const activeNotes = annotationsAt(notes, tMs);

  return (
    <div className="space-y-3" data-testid="vanta-vision">
      <div className="relative overflow-hidden rounded-md bg-vanta-black">
        <video
          ref={videoRef}
          src={src}
          playsInline
          preload="metadata"
          className="block max-h-[70vh] w-full object-contain"
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            setDurationMs(v.duration * 1000);
            const s = typeof sourceProp === "function" ? sourceProp(v) : sourceProp;
            setSource(s);
            setAlignment(s ? checkTimelineAlignment(s, v.duration * 1000) : { ok: true });
            v.playbackRate = rate;
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
        />
        <canvas
          ref={canvasRef}
          className={`absolute inset-0 h-full w-full ${props.noteAuthor ? "cursor-crosshair" : "pointer-events-none"}`}
          aria-hidden
          onClick={(e) => {
            const v = videoRef.current;
            if (!props.noteAuthor || !v) return;
            const r = e.currentTarget.getBoundingClientRect();
            const rect = containRect(v.videoWidth, v.videoHeight, { x: 0, y: 0, w: r.width, h: r.height });
            const p = unproject({ x: e.clientX - r.left, y: e.clientY - r.top }, rect);
            if (p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1) setPendingAnchor(p);
          }}
        />
      </div>
      <p className="sr-only" aria-live="polite">
        {scene.banners.map((b) => b.text).join(". ")}
        {activeNotes.length ? `. Notes: ${activeNotes.map((n) => n.text).join(". ")}` : ""}
      </p>
      {!alignment.ok ? <p className="text-sm text-signal-amber">! Overlays are off: {alignment.detail}</p> : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => (playing ? videoRef.current?.pause() : void videoRef.current?.play())}>
          {playing ? "Pause" : "Play"}
        </Button>
        <div role="group" aria-label="Playback speed" className="flex gap-1">
          {RATES.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={rate === r}
              onClick={() => {
                if (videoRef.current) videoRef.current.playbackRate = r;
                setRate(r);
              }}
              className={`rounded border px-2 py-1 text-xs ${rate === r ? "border-fg text-fg" : "border-edge text-fg-muted"}`}
            >
              {r}×
            </button>
          ))}
        </div>
        <div role="group" aria-label="Frame step" className="flex gap-1">
          <button type="button" className="rounded border border-edge px-2 py-1 text-xs text-fg-muted" onClick={() => (videoRef.current?.pause(), seek(tMs - frameMs))} aria-label="Back one frame">
            ◀ frame
          </button>
          <button type="button" className="rounded border border-edge px-2 py-1 text-xs text-fg-muted" onClick={() => (videoRef.current?.pause(), seek(tMs + frameMs))} aria-label="Forward one frame">
            frame ▶
          </button>
          {poseUsable && hudShowsPose(mode) ? (
            <>
              <button type="button" className="rounded border border-edge px-2 py-1 text-xs text-fg-muted" onClick={() => { videoRef.current?.pause(); const t = stepObserved(source!, tMs, -1); if (t != null) seek(t); }} aria-label="Previous pose sample">
                ◀ pose
              </button>
              <button type="button" className="rounded border border-edge px-2 py-1 text-xs text-fg-muted" onClick={() => { videoRef.current?.pause(); const t = stepObserved(source!, tMs, 1); if (t != null) seek(t); }} aria-label="Next pose sample">
                pose ▶
              </button>
            </>
          ) : null}
        </div>
        <span className="ml-auto font-mono text-xs text-fg-muted">
          {formatMediaTime(tMs)} / {formatMediaTime(durationMs)}
        </span>
      </div>

      <VisionTimeline durationMs={durationMs} tMs={tMs} markers={scene.markers} onSeek={seek} />

      <details className="rounded-md border border-edge/60 p-3" open={!compact}>
        <summary className="cursor-pointer text-sm text-fg-muted">Overlays</summary>
        <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
          {availability.map((l) => (
            <label key={l.id} className={`flex items-start gap-2 text-sm ${l.unavailable ? "text-fg-subtle" : "text-fg-muted"}`} title={l.unavailable}>
              <input type="checkbox" checked={!l.unavailable && layers[l.id]} disabled={!!l.unavailable} onChange={() => toggle(l.id)} />
              <span>
                {l.label}
                {l.unavailable ? <span className="block text-xs">– {l.unavailable}</span> : null}
              </span>
            </label>
          ))}
        </div>
        <div className="mt-3">
          <VisionLegend />
          <p className="mt-1 text-xs text-fg-subtle">{VISION_STATUS_NOTE}</p>
        </div>
      </details>

      <VisionHud hud={scene.hud} />

      {!compact && poseUsable && hudShowsPose(mode) && angleIds.length ? (
        <VisionMetricChart source={source!} angleIds={angleIds} tMs={tMs} durationMs={durationMs} angle={chartAngle} onAngle={setChartAngle} onSeek={seek} />
      ) : null}

      {props.noteAuthor ? (
        <VisionNotes notes={notes} onChange={setNotes} tMs={tMs} durationMs={durationMs} author={props.noteAuthor} pendingAnchor={pendingAnchor} onClearAnchor={() => setPendingAnchor(null)} onSeek={seek} />
      ) : null}

      {!compact ? <VisionExportPanel src={src} scene={sceneInput} highlight={highlight} /> : null}
      {props.provenance ? <p className="text-xs text-fg-subtle">{props.provenance}</p> : null}
    </div>
  );
}
