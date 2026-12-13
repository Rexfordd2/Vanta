"use client";

import { useMemo } from "react";
import { ANGLE_LABELS, angleSeries, type AngleId } from "@/lib/vision/readings";
import type { VisionSource } from "@/lib/vision/source";

/**
 * Joint angle over the clip, synchronized with the playhead. Points are observed
 * frames only; a gap in the capture is a gap in the line.
 */
export function VisionMetricChart({ source, angleIds, tMs, durationMs, angle, onAngle, onSeek }: { source: VisionSource; angleIds: readonly AngleId[]; tMs: number; durationMs: number; angle: AngleId; onAngle: (a: AngleId) => void; onSeek: (t: number) => void }) {
  const series = useMemo(() => angleSeries(source, angle), [source, angle]);
  const W = 600;
  const H = 120;
  const lo = series.length ? Math.min(...series.map((p) => p.deg)) : 0;
  const hi = series.length ? Math.max(...series.map((p) => p.deg)) : 180;
  const pad = Math.max(5, (hi - lo) * 0.1);
  const y = (d: number) => H - 14 - ((d - (lo - pad)) / Math.max(1, hi - lo + 2 * pad)) * (H - 24);
  const x = (t: number) => (Math.max(0, Math.min(durationMs, t)) / Math.max(1, durationMs)) * W;
  const segments: string[] = [];
  let cur = "";
  for (let i = 0; i < series.length; i++) {
    const gap = i > 0 && series[i].tMs - series[i - 1].tMs > 150;
    if (gap && cur) {
      segments.push(cur);
      cur = "";
    }
    cur += `${cur ? "L" : "M"}${x(series[i].tMs).toFixed(1)},${y(series[i].deg).toFixed(1)}`;
  }
  if (cur) segments.push(cur);
  const now = series.reduce<{ tMs: number; deg: number } | null>((best, p) => (Math.abs(p.tMs - tMs) < 20 && (!best || Math.abs(p.tMs - tMs) < Math.abs(best.tMs - tMs)) ? p : best), null);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs text-fg-muted">
          Chart{" "}
          <select value={angle} onChange={(e) => onAngle(e.target.value as AngleId)} className="rounded border border-edge bg-raised px-1 py-0.5 text-xs text-fg">
            {angleIds.map((a) => (
              <option key={a} value={a}>
                {ANGLE_LABELS[a]}
              </option>
            ))}
          </select>
        </label>
        <span className="text-xs text-fg-muted">{now ? `${Math.round(now.deg)}° at this frame` : "No reading at this moment"}</span>
      </div>
      {series.length ? (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-28 w-full cursor-pointer rounded bg-depth"
          role="img"
          aria-label={`${ANGLE_LABELS[angle]} from ${Math.round(lo)}° to ${Math.round(hi)}° over the clip`}
          onClick={(e) => {
            const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
            onSeek(((e.clientX - r.left) / r.width) * durationMs);
          }}
        >
          {segments.map((d, i) => (
            <path key={i} d={d} fill="none" stroke="#457B9D" strokeWidth={2} />
          ))}
          <line x1={x(tMs)} x2={x(tMs)} y1={0} y2={H} stroke="#E5E5E5" strokeWidth={1.5} />
          <text x={4} y={12} fill="#8A8A8A" fontSize={10}>
            {Math.round(hi)}°
          </text>
          <text x={4} y={H - 2} fill="#8A8A8A" fontSize={10}>
            {Math.round(lo)}°
          </text>
        </svg>
      ) : (
        <p className="text-xs text-fg-subtle">No {ANGLE_LABELS[angle].toLowerCase()} readings in this clip.</p>
      )}
    </div>
  );
}
