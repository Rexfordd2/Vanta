"use client";

import type { TimelineMarker } from "@/lib/vision/record-layers";
import { VISION_STATUS } from "@/lib/vision/status";

function fmt(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, "0")}`;
}

export { fmt as formatMediaTime };

/** Scrub bar with rep spans, events (with their ± window) and judged moments. */
export function VisionTimeline({
  durationMs,
  tMs,
  markers,
  onSeek,
}: {
  durationMs: number;
  tMs: number;
  markers: readonly TimelineMarker[];
  onSeek: (tMs: number) => void;
}) {
  const pct = (t: number) => `${(100 * Math.max(0, Math.min(durationMs, t))) / Math.max(1, durationMs)}%`;
  const reps = markers.filter((m): m is Extract<TimelineMarker, { kind: "rep" }> => m.kind === "rep");
  return (
    <div className="space-y-2">
      <div className="relative h-8 rounded bg-depth" aria-hidden>
        {reps.map((m) => (
          <div key={`r${m.startMs}`} className="absolute top-1 bottom-1 rounded-sm bg-signal-blue/35" style={{ left: pct(m.startMs), width: `calc(${pct(m.endMs)} - ${pct(m.startMs)})` }} />
        ))}
        {markers.map((m, i) =>
          m.kind === "event" ? (
            <div
              key={`e${i}`}
              title={`${m.label}${m.estimate ? " (estimate)" : ""}`}
              className="absolute top-0 bottom-0"
              style={{ left: pct(m.tMs - m.uncertaintyMs), width: `max(2px, calc(${pct(m.tMs + m.uncertaintyMs)} - ${pct(m.tMs - m.uncertaintyMs)}))`, background: m.estimate ? VISION_STATUS.attention.color : "#E5E5E5", opacity: 0.8 }}
            />
          ) : m.kind === "deviation" ? (
            <div key={`d${i}`} title={m.label} className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: pct(m.tMs), background: VISION_STATUS[m.status].color }} />
          ) : null
        )}
        <div className="absolute top-0 bottom-0 w-0.5 bg-fg" style={{ left: pct(tMs) }} />
      </div>
      <input
        type="range"
        min={0}
        max={Math.max(1, Math.round(durationMs))}
        step={1}
        value={Math.round(tMs)}
        onChange={(e) => onSeek(Number(e.target.value))}
        className="w-full"
        aria-label="Clip position"
        aria-valuetext={fmt(tMs)}
      />
      {reps.length ? (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Jump to rep">
          {reps.map((m) => (
            <button key={`j${m.startMs}`} type="button" onClick={() => onSeek(m.startMs)} className="rounded border border-edge px-2 py-0.5 text-xs text-fg-muted hover:text-fg">
              {m.label}
            </button>
          ))}
          {markers
            .filter((m): m is Extract<TimelineMarker, { kind: "deviation" }> => m.kind === "deviation")
            .map((m, i) => (
              <button key={`jd${i}`} type="button" onClick={() => onSeek(m.tMs)} className="rounded border border-edge px-2 py-0.5 text-xs" style={{ color: VISION_STATUS[m.status].color }}>
                {VISION_STATUS[m.status].symbol} {m.label} {fmt(m.tMs)}
              </button>
            ))}
        </div>
      ) : null}
    </div>
  );
}
