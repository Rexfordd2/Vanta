/**
 * Canvas drawing for a Vanta Vision scene. Used by the on-screen overlay and by the
 * MP4 exporter, so both show the same thing at the same moment.
 */

import type { HudModel } from "./hud";
import { project, type Rect } from "./geometry";
import type { TimelineMarker } from "./record-layers";
import type { Scene } from "./scene";
import { VISION_ACCENT, VISION_INFO, VISION_NEUTRAL, VISION_STATUS } from "./status";

/** The subset of CanvasRenderingContext2D the drawing uses (OffscreenCanvas too). */
export type Ctx2D = Pick<
  CanvasRenderingContext2D,
  | "save"
  | "restore"
  | "beginPath"
  | "moveTo"
  | "lineTo"
  | "arc"
  | "stroke"
  | "fill"
  | "fillRect"
  | "strokeRect"
  | "fillText"
  | "measureText"
  | "setLineDash"
  | "font"
  | "fillStyle"
  | "strokeStyle"
  | "lineWidth"
  | "textBaseline"
  | "textAlign"
  | "globalAlpha"
>;

const FONT = "system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
const PANEL = "rgba(10,10,10,0.72)";

function unit(rect: Rect): number {
  return Math.max(1, Math.min(rect.w, rect.h) / 360);
}

function textBox(ctx: Ctx2D, x: number, y: number, text: string, color: string, u: number, align: "left" | "center" = "left"): number {
  ctx.font = `600 ${Math.round(11 * u)}px ${FONT}`;
  const w = ctx.measureText(text).width + 10 * u;
  const h = 18 * u;
  const left = align === "center" ? x - w / 2 : x;
  ctx.fillStyle = PANEL;
  ctx.fillRect(left, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(left, y, 3 * u, h);
  ctx.fillStyle = VISION_NEUTRAL;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(text, left + 6 * u, y + h / 2);
  return h;
}

/** Overlay on the picture: skeleton, angles, paths, notes, banners and chips. */
export function drawSceneOverlay(ctx: Ctx2D, scene: Scene, video: Rect): void {
  const u = unit(video);
  ctx.save();
  for (const p of scene.primitives) {
    ctx.globalAlpha = "alpha" in p && p.alpha != null ? p.alpha : 1;
    if (p.kind === "segment") {
      const a = project(p.a, video);
      const b = project(p.b, video);
      ctx.setLineDash(p.dashed ? [6 * u, 5 * u] : []);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.width * u;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    } else if (p.kind === "point") {
      const c = project(p.at, video);
      ctx.setLineDash(p.dashed ? [3 * u, 3 * u] : []);
      ctx.beginPath();
      ctx.arc(c.x, c.y, p.radius * u, 0, Math.PI * 2);
      if (p.dashed) {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.5 * u;
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.fill();
      }
    } else if (p.kind === "path") {
      ctx.setLineDash([]);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.width * u;
      ctx.beginPath();
      p.points.forEach((pt, i) => {
        const q = project(pt, video);
        if (i === 0) ctx.moveTo(q.x, q.y);
        else ctx.lineTo(q.x, q.y);
      });
      ctx.stroke();
    } else if (p.kind === "arc") {
      const c = project(p.center, video);
      const a = project(p.a, video);
      const b = project(p.c, video);
      const a1 = Math.atan2(a.y - c.y, a.x - c.x);
      const a2 = Math.atan2(b.y - c.y, b.x - c.x);
      let d = a2 - a1;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      ctx.setLineDash([]);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2 * u;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 18 * u, a1, a1 + d, d < 0);
      ctx.stroke();
    } else if (p.kind === "label") {
      const c = project(p.at, video);
      textBox(ctx, c.x + 8 * u, c.y - 9 * u, p.status ? `${VISION_STATUS[p.status].symbol} ${p.text}` : p.text, p.status ? VISION_STATUS[p.status].color : p.color, u);
    }
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  let y = video.y + 6 * u;
  for (const b of scene.banners) {
    const style = b.status === "info" ? VISION_INFO : VISION_STATUS[b.status];
    const color = style.color;
    const text = b.text.startsWith(style.symbol) ? b.text : `${style.symbol} ${b.text}`;
    y += textBox(ctx, video.x + 6 * u, y, text, color, u) + 4 * u;
  }
  let x = video.x + 6 * u;
  const chipY = video.y + video.h - 24 * u;
  for (const c of scene.chips) {
    ctx.font = `600 ${Math.round(11 * u)}px ${FONT}`;
    const color = c.status ? VISION_STATUS[c.status].color : VISION_ACCENT;
    const text = c.status ? `${VISION_STATUS[c.status].symbol} ${c.text}` : c.text;
    const w = ctx.measureText(text).width + 10 * u;
    if (x + w > video.x + video.w) break;
    textBox(ctx, x, chipY, text, color, u);
    x += w + 4 * u;
  }
  ctx.restore();
}

/** Readout panel for exports (the player shows the same model as HTML). */
/** Shortens text with an ellipsis until it fits the measured width. */
function fitText(ctx: Ctx2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0 || ctx.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return `${text.slice(0, lo).trimEnd()}…`;
}

export function drawHudPanel(ctx: Ctx2D, hud: HudModel, rect: Rect): void {
  const u = Math.max(1, Math.min(rect.w, 1080) / 360);
  ctx.save();
  ctx.fillStyle = "#111111";
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  let y = rect.y + 8 * u;
  const pad = 10 * u;
  ctx.font = `700 ${Math.round(13 * u)}px ${FONT}`;
  ctx.fillStyle = VISION_NEUTRAL;
  ctx.fillText(`VANTA VISION · ${hud.title.toUpperCase()}`, rect.x + pad, y);
  y += 20 * u;
  for (const line of hud.lines) {
    if (y > rect.y + rect.h - 26 * u) break;
    const st = line.status ? VISION_STATUS[line.status] : null;
    ctx.font = `500 ${Math.round(10 * u)}px ${FONT}`;
    ctx.fillStyle = "#A3A3A3";
    ctx.fillText(line.label, rect.x + pad, y);
    ctx.font = `600 ${Math.round(12 * u)}px ${FONT}`;
    ctx.fillStyle = st ? st.color : VISION_NEUTRAL;
    const value = st ? `${st.symbol} ${line.value}` : line.value;
    ctx.fillText(fitText(ctx, value, rect.w - pad * 2 - 110 * u), rect.x + pad + 110 * u, y - 1 * u);
    y += 17 * u;
  }
  if (hud.footnote && y < rect.y + rect.h - 14 * u) {
    ctx.font = `400 ${Math.round(9 * u)}px ${FONT}`;
    ctx.fillStyle = "#8A8A8A";
    ctx.fillText(hud.footnote.length > 120 ? `${hud.footnote.slice(0, 119)}…` : hud.footnote, rect.x + pad, rect.y + rect.h - 14 * u);
  }
  ctx.restore();
}

/** Phase timeline strip with rep spans, events, deviations and the playhead. */
export function drawTimelineStrip(ctx: Ctx2D, markers: readonly TimelineMarker[], durationMs: number, tMs: number, rect: Rect): void {
  if (!(durationMs > 0)) return;
  const xOf = (t: number) => rect.x + (Math.max(0, Math.min(durationMs, t)) / durationMs) * rect.w;
  ctx.save();
  ctx.setLineDash([]);
  ctx.fillStyle = "#1C1C1C";
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  for (const m of markers) {
    if (m.kind === "rep") {
      ctx.fillStyle = "rgba(69,123,157,0.35)";
      ctx.fillRect(xOf(m.startMs), rect.y + rect.h * 0.2, Math.max(1, xOf(m.endMs) - xOf(m.startMs)), rect.h * 0.6);
    } else if (m.kind === "event") {
      ctx.fillStyle = m.estimate ? VISION_STATUS.attention.color : VISION_NEUTRAL;
      const w = Math.max(2, xOf(m.tMs + m.uncertaintyMs) - xOf(m.tMs - m.uncertaintyMs));
      ctx.fillRect(xOf(m.tMs - m.uncertaintyMs), rect.y + rect.h * 0.1, w, rect.h * 0.8);
    } else if (m.kind === "deviation") {
      ctx.fillStyle = VISION_STATUS[m.status].color;
      ctx.beginPath();
      ctx.arc(xOf(m.tMs), rect.y + rect.h / 2, Math.max(3, rect.h * 0.18), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = VISION_NEUTRAL;
  ctx.fillRect(xOf(tMs) - 1, rect.y, 2, rect.h);
  ctx.restore();
}
