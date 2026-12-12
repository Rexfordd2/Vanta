/**
 * Default browser wiring for the capture engine.
 */

import type { AnalysisSurface, MotionCaptureDependencies } from "@/lib/motion-capture/capture-engine";
import { openVideoFileFrameSource } from "@/lib/motion-capture/frame-source";
import { createMediapipePoseProvider } from "@/lib/motion-capture/mediapipe-provider";

export function createCanvasSurface(width: number, height: number): AnalysisSurface | null {
  if (typeof document === "undefined" || width <= 0 || height <= 0) return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  // The landmarker reads every frame back; a CPU-backed canvas avoids GPU readback stalls.
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  return {
    canvas,
    ctx,
    release() {
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

export function readJsHeapBytes(): number | null {
  const mem = (performance as Performance & { memory?: { usedJSHeapSize?: number } }).memory;
  return typeof mem?.usedJSHeapSize === "number" ? mem.usedJSHeapSize : null;
}

export function createBrowserMotionCaptureDeps(
  opts: { disposeSharedModelOnRelease?: boolean } = {}
): MotionCaptureDependencies {
  return {
    provider: createMediapipePoseProvider({ disposeSharedOnRelease: opts.disposeSharedModelOnRelease }),
    openFrameSource: (file, o) => openVideoFileFrameSource(file, { ...o, attachHidden: true }),
    createSurface: createCanvasSurface,
    readHeapBytes: readJsHeapBytes,
  };
}
