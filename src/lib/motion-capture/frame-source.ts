/**
 * Decoded-frame access for an uploaded video file.
 *
 * Seek-based decoding works on every supported browser. When the browser offers
 * `requestVideoFrameCallback`, each seek also reports the media time of the frame
 * actually presented, so stored timestamps are decoded-frame times rather than the
 * times we asked for. If the callback never fires (detached element, older WebKit),
 * the source stops waiting for it and labels timestamps `seek_reported`.
 */

import type { TimestampSource } from "@/lib/motion-capture/types";

export interface SeekResult {
  presentedMs: number;
  source: TimestampSource;
}

export interface FrameSource {
  readonly displayWidth: number;
  readonly displayHeight: number;
  readonly durationMs: number;
  /** True while presented-frame callbacks are arriving. */
  readonly presentedTimesAvailable: boolean;
  seek(timestampMs: number, signal?: AbortSignal): Promise<SeekResult>;
  /** Draw the current frame into the analysis canvas, scaled to its size. */
  draw(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, w: number, h: number): void;
  close(): void;
}

type VideoWithRvfc = HTMLVideoElement & {
  requestVideoFrameCallback?: (
    cb: (now: number, metadata: { mediaTime: number; presentedFrames?: number }) => void
  ) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

const SEEK_TIMEOUT_MS = 9_000;
/** How long to wait for a presented-frame callback after `seeked`. */
const RVFC_GRACE_MS = 150;
/** Stop waiting for callbacks after this many consecutive misses. */
const RVFC_MISS_LIMIT = 3;

function abortError(): DOMException {
  return new DOMException("Motion capture aborted.", "AbortError");
}

export interface OpenFrameSourceOptions {
  signal?: AbortSignal;
  readyTimeoutMs: number;
  /**
   * Keep the element in the document (visually hidden) so the compositor presents
   * frames and `requestVideoFrameCallback` fires. Removed on close.
   */
  attachHidden?: boolean;
}

export async function openVideoFileFrameSource(
  file: Blob,
  opts: OpenFrameSourceOptions
): Promise<FrameSource> {
  if (opts.signal?.aborted) throw abortError();
  const url = URL.createObjectURL(file);
  const video = document.createElement("video") as VideoWithRvfc;
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  if (opts.attachHidden !== false && typeof document !== "undefined" && document.body) {
    video.setAttribute("aria-hidden", "true");
    video.style.cssText =
      "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1;";
    document.body.appendChild(video);
  }

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try {
      video.pause();
      video.removeAttribute("src");
      video.load();
    } catch {
      /* ignore */
    }
    video.remove();
    URL.revokeObjectURL(url);
  };

  try {
    await new Promise<void>((resolve, reject) => {
      let done = false;
      const finish = (fn: () => void) => {
        if (done) return;
        done = true;
        cleanup();
        fn();
      };
      const check = () => {
        if (video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= 1) {
          finish(resolve);
        }
      };
      const onError = () => finish(() => reject(new Error("Video metadata failed to load.")));
      const onAbort = () => finish(() => reject(abortError()));
      const timer = setTimeout(
        () => finish(() => reject(new Error("Video metadata failed to load."))),
        opts.readyTimeoutMs
      );
      const cleanup = () => {
        clearTimeout(timer);
        video.removeEventListener("loadedmetadata", check);
        video.removeEventListener("loadeddata", check);
        video.removeEventListener("error", onError);
        opts.signal?.removeEventListener("abort", onAbort);
      };
      video.addEventListener("loadedmetadata", check);
      video.addEventListener("loadeddata", check);
      video.addEventListener("error", onError, { once: true });
      opts.signal?.addEventListener("abort", onAbort, { once: true });
      check();
    });
  } catch (error) {
    close();
    throw error;
  }

  const hasRvfc = typeof video.requestVideoFrameCallback === "function";
  let rvfcMisses = 0;
  let rvfcEverFired = false;
  let rvfcEnabled = hasRvfc;

  const seek = (timestampMs: number, signal?: AbortSignal): Promise<SeekResult> =>
    new Promise<SeekResult>((resolve, reject) => {
      if (signal?.aborted || closed) {
        reject(abortError());
        return;
      }
      const targetSec = Math.max(0, timestampMs / 1000);
      let rvfcHandle: number | null = null;
      let presentedSec: number | null = null;
      let seeked = false;
      let graceTimer: ReturnType<typeof setTimeout> | null = null;
      let settled = false;

      const settle = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (graceTimer) clearTimeout(graceTimer);
        if (rvfcHandle != null) video.cancelVideoFrameCallback?.(rvfcHandle);
        video.removeEventListener("seeked", onSeeked);
        signal?.removeEventListener("abort", onAbort);
        fn();
      };
      const finishOk = () => {
        if (presentedSec != null) {
          rvfcMisses = 0;
          rvfcEverFired = true;
          settle(() => resolve({ presentedMs: presentedSec! * 1000, source: "presented_media_time" }));
          return;
        }
        if (rvfcEnabled) {
          rvfcMisses += 1;
          if (rvfcMisses >= RVFC_MISS_LIMIT && !rvfcEverFired) rvfcEnabled = false;
        }
        settle(() => resolve({ presentedMs: video.currentTime * 1000, source: "seek_reported" }));
      };
      const onSeeked = () => {
        seeked = true;
        if (!rvfcEnabled || presentedSec != null) {
          finishOk();
          return;
        }
        graceTimer = setTimeout(finishOk, RVFC_GRACE_MS);
      };
      const onAbort = () => settle(() => reject(abortError()));
      const timeout = setTimeout(
        () => settle(() => reject(new Error("Video seek timed out."))),
        SEEK_TIMEOUT_MS
      );

      if (rvfcEnabled) {
        rvfcHandle = video.requestVideoFrameCallback!((_now, metadata) => {
          rvfcHandle = null;
          presentedSec = metadata.mediaTime;
          if (seeked) finishOk();
        });
      }
      video.addEventListener("seeked", onSeeked);
      signal?.addEventListener("abort", onAbort, { once: true });
      video.currentTime = targetSec;
    });

  return {
    displayWidth: video.videoWidth,
    displayHeight: video.videoHeight,
    durationMs: Number.isFinite(video.duration) ? video.duration * 1000 : NaN,
    get presentedTimesAvailable() {
      return rvfcEnabled;
    },
    seek,
    draw(ctx, w, h) {
      if (video.readyState < 2) throw new Error("Frame not decoded for draw.");
      ctx.drawImage(video, 0, 0, w, h);
    },
    close,
  };
}
