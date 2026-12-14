/**
 * Captures report stills on this device: the clip's own frame at each picked moment,
 * with Vanta's overlay drawn over it, as JPEG bytes for the PDF. Nothing is uploaded.
 * A frame that can't be read (cross-origin taint, decode failure, timeout) comes back
 * with a failure line, which the report prints in its place instead of a made-up image.
 */

import { drawSceneOverlay, type Ctx2D } from "@/lib/vision/draw";
import { seekPresented } from "@/lib/vision/export";
import { containRect } from "@/lib/vision/geometry";
import { buildScene, prepareScene, type SceneInput } from "@/lib/vision/scene";
import { jpegSize } from "./pdf/writer";
import type { ReportFrameImage, ReportFrameSlot } from "./types";

export const FRAME_FAILURE = {
  load: "The clip couldn't be loaded on this device, so this frame isn't shown.",
  read: "This frame couldn't be read from the video on this device.",
  encode: "This frame couldn't be saved as an image on this device.",
  omitted: "Stills were left out of this copy.",
} as const;

export interface CaptureFramesOptions {
  /** The clip's URL (the same short-lived signed URL the player uses). */
  src: string;
  scene: SceneInput;
  slots: readonly ReportFrameSlot[];
  /** Width of each still in pixels. */
  width?: number;
  signal?: AbortSignal;
}

function loadClip(src: string, signal?: AbortSignal): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    // Without this the canvas is tainted and the still can't be read back.
    video.crossOrigin = "anonymous";
    const timer = setTimeout(() => reject(new Error("timeout")), 15_000);
    const onAbort = () => reject(new DOMException("cancelled", "AbortError"));
    signal?.addEventListener("abort", onAbort, { once: true });
    video.addEventListener(
      "loadeddata",
      () => {
        clearTimeout(timer);
        resolve(video);
      },
      { once: true },
    );
    video.addEventListener(
      "error",
      () => {
        clearTimeout(timer);
        reject(new Error("load"));
      },
      { once: true },
    );
    video.src = src;
  });
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob(
        async (blob) => {
          if (!blob) return resolve(null);
          resolve(new Uint8Array(await blob.arrayBuffer()));
        },
        "image/jpeg",
        quality,
      );
    } catch {
      // A tainted canvas throws here.
      resolve(null);
    }
  });
}

export async function captureReportFrames(opts: CaptureFramesOptions): Promise<ReportFrameImage[]> {
  if (!opts.slots.length) return [];
  let video: HTMLVideoElement;
  try {
    video = await loadClip(opts.src, opts.signal);
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    return opts.slots.map((s) => ({ tMs: s.tMs, jpeg: null, failure: FRAME_FAILURE.load }));
  }
  const out: ReportFrameImage[] = [];
  try {
    const srcW = video.videoWidth;
    const srcH = video.videoHeight;
    const width = Math.round(opts.width ?? 480);
    const height = Math.round(width * 0.75);
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    const ctx = canvas.getContext("2d");
    const sceneInput: SceneInput = { ...opts.scene, prepared: opts.scene.prepared ?? prepareScene(opts.scene) };
    const sourceFrameMs = 1000 / (opts.scene.source?.video.sourceFrameRateHz || 30);
    for (const slot of opts.slots) {
      if (opts.signal?.aborted) throw new DOMException("cancelled", "AbortError");
      if (!ctx || !srcW || !srcH) {
        out.push({ tMs: slot.tMs, jpeg: null, failure: FRAME_FAILURE.read });
        continue;
      }
      try {
        const shown = await seekPresented(video, slot.tMs, sourceFrameMs, opts.signal);
        const rect = containRect(srcW, srcH, { x: 0, y: 0, w: width, h: height });
        ctx.fillStyle = "#0A0A0A";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(video, rect.x, rect.y, rect.w, rect.h);
        drawSceneOverlay(ctx as unknown as Ctx2D, buildScene(sceneInput, shown.tMs), rect);
        const bytes = await canvasToJpeg(canvas, 0.82);
        const size = bytes ? jpegSize(bytes) : null;
        out.push(bytes && size ? { tMs: slot.tMs, jpeg: { bytes, ...size } } : { tMs: slot.tMs, jpeg: null, failure: FRAME_FAILURE.encode });
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") throw e;
        out.push({ tMs: slot.tMs, jpeg: null, failure: FRAME_FAILURE.read });
      }
    }
  } finally {
    video.removeAttribute("src");
    video.load();
  }
  return out;
}

/** Stand-ins when the person leaves stills out of a copy they mean to share. */
export function omittedFrames(slots: readonly ReportFrameSlot[]): ReportFrameImage[] {
  return slots.map((s) => ({ tMs: s.tMs, jpeg: null, failure: FRAME_FAILURE.omitted }));
}
