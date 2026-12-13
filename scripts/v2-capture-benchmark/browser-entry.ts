/**
 * Browser side of the V2 capture benchmark. Bundled by run.mjs with esbuild and
 * driven by Playwright. Exposes window.__vantaBench. Development tooling only.
 */

import { extractClientPoseFromVideoFile } from "@/lib/capture/extract-client-pose-frames";
import { disposePoseLandmarker } from "@/lib/capture/pose-landmarker-client";
import { createBrowserMotionCaptureDeps, readJsHeapBytes } from "@/lib/motion-capture/browser-deps";
import { runMotionCapture } from "@/lib/motion-capture/capture-engine";
import { toLegacyLandmarkFrames } from "@/lib/motion-capture/legacy-adapter";
import type { MotionCaptureResult } from "@/lib/motion-capture/types";
import {
  drawVerificationOverlay,
  selectVerificationFrames,
} from "@/lib/motion-capture/verification-frames";

async function loadClip(url: string, name: string): Promise<File> {
  const res = await fetch(url);
  const blob = await res.blob();
  return new File([blob], name, { type: blob.type || "video/mp4" });
}

async function runV1(url: string, name: string, movementId: string, cameraAngle: string) {
  const file = await loadClip(url, name);
  const heapBefore = readJsHeapBytes();
  const t0 = performance.now();
  const r = await extractClientPoseFromVideoFile(file, { movementId, cameraAngle });
  const totalMs = performance.now() - t0;
  const heapAfter = readJsHeapBytes();
  const ts = r.frames.map((f) => f.timestampMs);
  return {
    ok: r.ok,
    reason: r.reason ?? null,
    durationMs: r.durationMs,
    sampleAttempts: r.sampleAttempts,
    inferenceCallCount: r.inferenceCallCount,
    landmarkFrameCount: r.landmarkFrameCount,
    returnedFrames: r.frames.length,
    effectiveSampleRateHz: r.durationMs > 0 ? r.inferenceCallCount / (r.durationMs / 1000) : 0,
    trackingCoverage: r.inferenceCallCount > 0 ? r.landmarkFrameCount / r.inferenceCallCount : 0,
    initializationMs: r.initializationMs,
    extractionMs: r.extractionMs,
    totalMs,
    heapBefore,
    heapAfter,
    firstTs: ts[0] ?? null,
    lastTs: ts[ts.length - 1] ?? null,
    videoWidth: r.videoWidth,
    videoHeight: r.videoHeight,
  };
}

let lastV2: { result: MotionCaptureResult; url: string } | null = null;

async function runV2(
  url: string,
  name: string,
  movementId: string,
  cameraAngle: string,
  exerciseType: string | null,
  tier: "low" | "mid" | "high",
  loopBudgetMs: number | null = null
) {
  const file = await loadClip(url, name);
  const deps = createBrowserMotionCaptureDeps();
  const result = await runMotionCapture(
    file,
    { movementId, cameraAngle, exerciseType, budget: loopBudgetMs ? { tier, loopBudgetMs } : { tier } },
    deps
  );
  lastV2 = { result, url };
  const s = result.session;
  const legacy = s ? toLegacyLandmarkFrames(s) : [];
  return {
    ok: result.ok,
    reason: result.reason ?? null,
    metrics: result.metrics,
    video: s?.video ?? null,
    sampling: s?.sampling ?? null,
    provider: s?.provider ?? null,
    regionCoverage: s?.regionCoverage ?? null,
    missingByReason: result.metrics?.failures ?? null,
    observedFrames: s?.frames.length ?? 0,
    legacyFrames: legacy.length,
    legacyBytes: new TextEncoder().encode(JSON.stringify(legacy)).length,
    meanTrackingConfidence:
      s && s.frames.length
        ? s.frames.reduce((a, f) => a + f.trackingConfidence, 0) / s.frames.length
        : null,
  };
}

/** Render the three verification frames for the last V2 run at full display resolution. */
async function renderVerification() {
  if (!lastV2?.result.session) return [];
  const session = lastV2.result.session;
  const picks = selectVerificationFrames(session);
  const blob = await (await fetch(lastV2.url)).blob();
  const objectUrl = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl;
  document.body.appendChild(video);
  await new Promise<void>((res, rej) => {
    video.addEventListener("loadeddata", () => res(), { once: true });
    video.addEventListener("error", () => rej(new Error("load failed")), { once: true });
  });
  const out: Array<{ role: string; timestampMs: number; presentedMs: number | null; dataUrl: string }> = [];
  const frameDurMs = 1000 / session.video.sourceFrameRateHz;
  for (const pick of picks) {
    const presented = await new Promise<number | null>((resolve) => {
      const v = video as HTMLVideoElement & {
        requestVideoFrameCallback?: (cb: (n: number, m: { mediaTime: number }) => void) => number;
      };
      let got: number | null = null;
      let seeked = false;
      const done = () => resolve(got);
      v.requestVideoFrameCallback?.((_n, m) => {
        got = m.mediaTime * 1000;
        if (seeked) done();
      });
      video.addEventListener(
        "seeked",
        () => {
          seeked = true;
          setTimeout(done, 200);
        },
        { once: true }
      );
      video.currentTime = (pick.frame.timestampMs + Math.min(2, frameDurMs / 4)) / 1000;
    });
    const canvas = document.createElement("canvas");
    canvas.width = session.video.displayWidth;
    canvas.height = session.video.displayHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    drawVerificationOverlay(ctx, canvas.width, canvas.height, pick);
    out.push({
      role: pick.role,
      timestampMs: pick.frame.timestampMs,
      presentedMs: presented,
      dataUrl: canvas.toDataURL("image/png"),
    });
    canvas.width = 0;
  }
  video.remove();
  URL.revokeObjectURL(objectUrl);
  return out;
}

declare global {
  interface Window {
    __vantaBench: unknown;
  }
}

window.__vantaBench = {
  runV1,
  runV2,
  renderVerification,
  heap: readJsHeapBytes,
  dispose: disposePoseLandmarker,
};
