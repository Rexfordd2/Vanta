/**
 * Coordinate transforms between pose space and the pixels on screen or in an export.
 *
 * Pose landmarks are normalized to the displayed (rotation-applied) video frame. The
 * player and the exporter both fit that frame inside a box without cropping
 * ("contain"), so no annotation can fall outside the picture.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Largest rect with the source aspect ratio centred inside the box. */
export function containRect(srcW: number, srcH: number, box: Rect): Rect {
  if (srcW <= 0 || srcH <= 0 || box.w <= 0 || box.h <= 0) return { x: box.x, y: box.y, w: 0, h: 0 };
  const scale = Math.min(box.w / srcW, box.h / srcH);
  const w = srcW * scale;
  const h = srcH * scale;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/** Normalized landmark → pixel in the drawn video rect. */
export function project(p: { x: number; y: number }, rect: Rect): { x: number; y: number } {
  return { x: rect.x + p.x * rect.w, y: rect.y + p.y * rect.h };
}

/** Inverse of `project`: a pixel in the drawn rect → normalized coordinates. */
export function unproject(px: { x: number; y: number }, rect: Rect): { x: number; y: number } | null {
  if (rect.w <= 0 || rect.h <= 0) return null;
  return { x: (px.x - rect.x) / rect.w, y: (px.y - rect.y) / rect.h };
}

export type ExportPresetId = "social_portrait" | "vertical" | "landscape";

export interface ExportPreset {
  id: ExportPresetId;
  label: string;
  width: number;
  height: number;
}

export const EXPORT_PRESETS: Record<ExportPresetId, ExportPreset> = {
  social_portrait: { id: "social_portrait", label: "Social portrait 1080×1350", width: 1080, height: 1350 },
  vertical: { id: "vertical", label: "Vertical 1080×1920", width: 1080, height: 1920 },
  landscape: { id: "landscape", label: "Landscape 1920×1080", width: 1920, height: 1080 },
};

export interface ExportLayout {
  width: number;
  height: number;
  /** Where the source video is drawn. */
  video: Rect;
  /** Band reserved for the readout panel. Never overlaps the video rect. */
  hud: Rect;
  /** Band for the phase timeline. */
  timeline: Rect;
}

/**
 * Layout for an export frame. Portrait presets stack video above a readout band;
 * landscape puts the readout to the right. The video is contain-fitted into what's left,
 * so the athlete is never cropped and every overlay stays on the picture.
 */
export function exportLayout(preset: ExportPreset, srcW: number, srcH: number): ExportLayout {
  const { width, height } = preset;
  const timelineH = Math.round(height * 0.05);
  if (width >= height) {
    const hudW = Math.round(width * 0.28);
    const area: Rect = { x: 0, y: 0, w: width - hudW, h: height - timelineH };
    return {
      width,
      height,
      video: containRect(srcW, srcH, area),
      hud: { x: width - hudW, y: 0, w: hudW, h: height - timelineH },
      timeline: { x: 0, y: height - timelineH, w: width, h: timelineH },
    };
  }
  const hudH = Math.round(height * 0.2);
  const area: Rect = { x: 0, y: 0, w: width, h: height - hudH - timelineH };
  return {
    width,
    height,
    video: containRect(srcW, srcH, area),
    timeline: { x: 0, y: height - hudH - timelineH, w: width, h: timelineH },
    hud: { x: 0, y: height - hudH, w: width, h: hudH },
  };
}
