/**
 * Annotated MP4 export, rendered on the athlete's own device.
 *
 * Each output frame seeks a muted copy of the clip, waits for the browser to present
 * that frame, reads the frame's own media time, and draws the overlay for exactly that
 * time. Frames go through WebCodecs' H.264 encoder and our MP4 writer. Nothing is
 * uploaded: the result is a file in memory that the athlete can save or share.
 *
 * Exports have no sound.
 */

import { drawHudPanel, drawSceneOverlay, drawTimelineStrip, type Ctx2D } from "./draw";
import { exportLayout, type ExportPreset } from "./geometry";
import { muxH264, type Mp4Sample } from "./mp4-muxer";
import { buildScene, prepareScene, type SceneInput } from "./scene";
import { VISION_STATUS_NOTE } from "./status";

export interface ExportRange {
  startMs: number;
  endMs: number;
}

export interface ExportPlan {
  fps: number;
  /** Source media time to show at each output frame, ms. */
  sourceTimesMs: number[];
  /** Output presentation time of each frame, µs. */
  outputTimesUs: number[];
  frameDurationUs: number;
  outputDurationMs: number;
}

/** Longest export allowed, in output time, to keep memory use on phones bounded. */
export const MAX_EXPORT_OUTPUT_MS = 90_000;

/**
 * Which source moments to render. Normal exports keep the clip's own duration; a
 * highlight trims to `range`; slow motion (`speed` < 1) stretches output time while
 * still drawing each overlay at the source moment shown.
 */
export function planExport(clipDurationMs: number, opts: { fps?: number; sourceFps?: number | null; range?: ExportRange | null; speed?: number } = {}): ExportPlan {
  const speed = opts.speed && opts.speed > 0 && opts.speed <= 1 ? opts.speed : 1;
  const fps = Math.max(1, Math.min(60, Math.round(opts.fps ?? Math.min(opts.sourceFps && opts.sourceFps > 0 ? opts.sourceFps : 30, 30))));
  const start = Math.max(0, opts.range?.startMs ?? 0);
  const end = Math.min(clipDurationMs, opts.range?.endMs ?? clipDurationMs);
  if (!(end > start)) throw new Error("The export range is empty.");
  const outputDurationMs = (end - start) / speed;
  if (outputDurationMs > MAX_EXPORT_OUTPUT_MS) throw new Error("That export would be longer than 90 seconds. Pick a shorter highlight.");
  const frameMs = 1000 / fps;
  const n = Math.max(1, Math.round(outputDurationMs / frameMs));
  const sourceTimesMs: number[] = [];
  const outputTimesUs: number[] = [];
  for (let k = 0; k < n; k++) {
    // Sample the middle of each output frame's slice of source time.
    sourceTimesMs.push(Math.min(end - 0.5, start + (k + 0.5) * frameMs * speed));
    outputTimesUs.push(Math.round(k * frameMs * 1000));
  }
  return { fps, sourceTimesMs, outputTimesUs, frameDurationUs: Math.round(frameMs * 1000), outputDurationMs: n * frameMs };
}

export function isAnnotatedExportSupported(): boolean {
  return typeof globalThis !== "undefined" && "VideoEncoder" in globalThis && "VideoFrame" in globalThis;
}

const CODECS = ["avc1.640028", "avc1.4D0028", "avc1.42E028", "avc1.64002A", "avc1.4D002A"];

async function pickCodec(width: number, height: number, fps: number): Promise<VideoEncoderConfig | null> {
  for (const codec of CODECS) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate: Math.round(width * height * fps * 0.12),
      framerate: fps,
      avc: { format: "avc" },
      latencyMode: "quality",
    };
    try {
      const r = await VideoEncoder.isConfigSupported(config);
      if (r.supported) return r.config ?? config;
    } catch {
      // try the next profile
    }
  }
  return null;
}

const lastPresented = new WeakMap<HTMLVideoElement, number>();

/**
 * Seeks and resolves with the media time of the frame the browser actually presented.
 * When the seek lands on the frame already on screen, no new frame is presented, so the
 * last presented frame's time is used. Without frame callbacks the reported currentTime
 * is the best available, and the result says so.
 */
export function seekPresented(video: HTMLVideoElement, tMs: number, sourceFrameMs: number, signal?: AbortSignal): Promise<{ tMs: number; presented: boolean }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Export cancelled", "AbortError"));
    let done = false;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const finish = (r: { tMs: number; presented: boolean }) => {
      if (done) return;
      done = true;
      video.removeEventListener("seeked", onSeeked);
      clearTimeout(timer);
      clearTimeout(settle);
      resolve(r);
    };
    const v = video as HTMLVideoElement & { requestVideoFrameCallback?: HTMLVideoElement["requestVideoFrameCallback"] };
    const hasRvfc = typeof v.requestVideoFrameCallback === "function";
    const onSeeked = () => {
      if (!hasRvfc) return finish({ tMs: video.currentTime * 1000, presented: false });
      // A seek inside the frame already on screen presents no new frame: reuse its time.
      // Otherwise wait for the new frame's callback.
      const prev = lastPresented.get(video);
      if (prev != null && tMs >= prev - 0.5 && tMs < prev + sourceFrameMs - 0.5) {
        settle = setTimeout(() => finish({ tMs: prev, presented: true }), 0);
      }
    };
    if (hasRvfc) {
      v.requestVideoFrameCallback!((_now, meta) => {
        lastPresented.set(video, meta.mediaTime * 1000);
        finish({ tMs: meta.mediaTime * 1000, presented: true });
      });
    }
    video.addEventListener("seeked", onSeeked);
    const timer = setTimeout(() => finish({ tMs: video.currentTime * 1000, presented: false }), 4000);
    video.currentTime = tMs / 1000;
  });
}

export interface ExportCheck {
  frames: number;
  /** Frames whose overlay time came from the presented frame's own media time. */
  presentedTimeFrames: number;
  /** Largest gap between the requested source time and the frame actually shown, ms. */
  maxSeekDriftMs: number;
  codec: string;
}

export interface ExportResult {
  blob: Blob;
  durationMs: number;
  width: number;
  height: number;
  check: ExportCheck;
}

export interface ExportOptions {
  /** A muted, not-displayed video element with the clip loaded (same source as the player). */
  video: HTMLVideoElement;
  scene: SceneInput;
  preset: ExportPreset;
  range?: ExportRange | null;
  speed?: number;
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
}

export async function exportAnnotatedMp4(opts: ExportOptions): Promise<ExportResult> {
  if (!isAnnotatedExportSupported()) throw new Error("This browser can't render video files. Try the latest Chrome or Safari.");
  const { video, preset } = opts;
  const srcW = video.videoWidth;
  const srcH = video.videoHeight;
  if (!srcW || !srcH) throw new Error("The clip hasn't loaded yet.");
  const durationMs = video.duration * 1000;
  const plan = planExport(durationMs, { sourceFps: opts.scene.source?.video.sourceFrameRateHz ?? null, range: opts.range, speed: opts.speed });
  const config = await pickCodec(preset.width, preset.height, plan.fps);
  if (!config) throw new Error("This device can't encode H.264 at that size.");

  const layout = exportLayout(preset, srcW, srcH);
  const canvas: OffscreenCanvas | HTMLCanvasElement =
    typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(preset.width, preset.height) : Object.assign(document.createElement("canvas"), { width: preset.width, height: preset.height });
  const ctx = canvas.getContext("2d") as unknown as (Ctx2D & { drawImage: CanvasRenderingContext2D["drawImage"] }) | null;
  if (!ctx) throw new Error("Couldn't start the renderer.");

  const samples: Mp4Sample[] = [];
  let avcC: Uint8Array | null = null;
  let encodeError: unknown = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      if (!avcC && meta?.decoderConfig?.description) {
        const d = meta.decoderConfig.description;
        avcC = d instanceof ArrayBuffer ? new Uint8Array(d.slice(0)) : new Uint8Array((d as ArrayBufferView).buffer.slice((d as ArrayBufferView).byteOffset, (d as ArrayBufferView).byteOffset + (d as ArrayBufferView).byteLength));
      }
      samples.push({ data, timestampUs: chunk.timestamp, durationUs: chunk.duration ?? plan.frameDurationUs, keyframe: chunk.type === "key" });
    },
    error: (e) => {
      encodeError = e;
    },
  });
  encoder.configure(config);

  const prepared = prepareScene(opts.scene);
  const sceneInput: SceneInput = { ...opts.scene, prepared };
  const check: ExportCheck = { frames: 0, presentedTimeFrames: 0, maxSeekDriftMs: 0, codec: config.codec };
  const sourceDuration = opts.scene.source?.video.durationMs ?? durationMs;
  const sourceFrameMs = 1000 / (opts.scene.source?.video.sourceFrameRateHz || 30);

  try {
    for (let k = 0; k < plan.sourceTimesMs.length; k++) {
      if (encodeError) throw encodeError;
      const want = plan.sourceTimesMs[k];
      const shown = await seekPresented(video, want, sourceFrameMs, opts.signal);
      const shownMs = shown.tMs;
      check.frames++;
      if (shown.presented) check.presentedTimeFrames++;
      check.maxSeekDriftMs = Math.max(check.maxSeekDriftMs, Math.abs(shownMs - want));
      const scene = buildScene(sceneInput, shownMs);
      ctx.fillStyle = "#0A0A0A";
      ctx.fillRect(0, 0, preset.width, preset.height);
      ctx.drawImage(video, layout.video.x, layout.video.y, layout.video.w, layout.video.h);
      drawSceneOverlay(ctx, scene, layout.video);
      drawTimelineStrip(ctx, scene.markers, sourceDuration, shownMs, layout.timeline);
      drawHudPanel(ctx, { ...scene.hud, footnote: scene.hud.footnote ?? VISION_STATUS_NOTE }, layout.hud);
      const frame = new VideoFrame(canvas as CanvasImageSource, { timestamp: plan.outputTimesUs[k], duration: plan.frameDurationUs });
      encoder.encode(frame, { keyFrame: k % plan.fps === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 5));
      opts.onProgress?.((k + 1) / plan.sourceTimesMs.length);
    }
    await encoder.flush();
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
  if (encodeError) throw encodeError;
  if (!avcC) throw new Error("The encoder didn't report its settings.");
  // Samples stay in the order the encoder emitted them: decode order.
  const muxed = muxH264({ width: preset.width, height: preset.height, avcC }, samples);
  const bytes = muxed.bytes;
  return {
    blob: new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: "video/mp4" }),
    durationMs: muxed.durationUs / 1000,
    width: preset.width,
    height: preset.height,
    check,
  };
}

/** Saves the export on this device. Nothing is uploaded. */
export function downloadExport(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Opens the device's share sheet with the file, only when the athlete taps Share. */
export async function shareExport(blob: Blob, fileName: string): Promise<"shared" | "cancelled" | "unsupported"> {
  const file = new File([blob], fileName, { type: "video/mp4" });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (!nav.share || !nav.canShare?.({ files: [file] })) return "unsupported";
  try {
    await nav.share({ files: [file], title: "Vanta Vision breakdown" });
    return "shared";
  } catch {
    return "cancelled";
  }
}

export function exportFileName(presetId: string, when: Date = new Date()): string {
  const stamp = when.toISOString().slice(0, 19).replace(/[:T]/g, "-");
  return `vanta-vision-${presetId}-${stamp}.mp4`;
}
