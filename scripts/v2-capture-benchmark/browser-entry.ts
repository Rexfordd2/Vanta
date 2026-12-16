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
import { measureSession, PROFILES_BY_ID } from "@/lib/measurement";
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

type Box = { x0: number; y0: number; x1: number; y1: number };
function boxOf(lms: Array<{ x: number; y: number; visibility?: number }>): Box | null {
  const pts = lms.filter((l) => (l.visibility ?? 1) >= 0.3);
  if (pts.length === 0) return null;
  return {
    x0: Math.min(...pts.map((p) => p.x)),
    y0: Math.min(...pts.map((p) => p.y)),
    x1: Math.max(...pts.map((p) => p.x)),
    y1: Math.max(...pts.map((p) => p.y)),
  };
}
const area = (b: Box) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
function iou(a: Box, b: Box): number {
  const i = area({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
  const u = area(a) + area(b) - i;
  return u > 0 ? i / u : 0;
}
const meanVis = (lms: Array<{ visibility?: number }>) =>
  lms.length ? lms.reduce((a, l) => a + (l.visibility ?? 0), 0) / lms.length : 0;

/** Diagnostic only: what the provider's second pose looks like when it reports one. */
type SecondPoseRecord = { t: number; iou: number | null; areaRatio: number | null; vis1: number; vis2: number; cx2: number | null; cy2: number | null };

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
  const second: SecondPoseRecord[] = [];
  let detectCalls = 0;
  const innerDetect = deps.provider.detect.bind(deps.provider);
  deps.provider.detect = (image, timestampMs) => {
    const d = innerDetect(image, timestampMs);
    detectCalls += 1;
    if (d.poses.length >= 2) {
      const a = boxOf(d.poses[0].landmarks);
      const b = boxOf(d.poses[1].landmarks);
      second.push({
        t: Math.round(timestampMs),
        iou: a && b ? iou(a, b) : null,
        areaRatio: a && b && area(a) > 0 ? area(b) / area(a) : null,
        vis1: meanVis(d.poses[0].landmarks),
        vis2: meanVis(d.poses[1].landmarks),
        cx2: b ? (b.x0 + b.x1) / 2 : null,
        cy2: b ? (b.y0 + b.y1) / 2 : null,
      });
    }
    return d;
  };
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
    secondPose: { detectCalls, framesWithSecondPose: second.length, records: second },
    // Phase 2: run the measurement engine on the real capture with a few profiles. This
    // exercises the engine on real landmarks; it is not a validation of any number.
    measurement: s
      ? Object.fromEntries(
          ["apoc.carry-the-wounded", "core.sprint-mechanics", "core.first-step-acceleration", "core.landing-mechanics", "just-lift.squat-tempo-control", "just-lift.push-up-rhythm-test", "just-lift.lunge-flow-challenge", "core.jump-takeoff", "just-lift.explosive-jump-timing"].map((id) => {
            try {
              return [id, measureSession(s, PROFILES_BY_ID.get(id)!)];
            } catch (e) {
              return [id, { error: String(e) }];
            }
          })
        )
      : null,
    // Diagnostic only: per observed frame, when it was, how confident, and whether the
    // visible landmarks span the body (head to ankles) or only part of it.
    perFrame: (s?.frames ?? []).map((f) => {
      const b = boxOf(Object.values(f.landmarks));
      const vis = (n: string) => (f.landmarks as Record<string, { visibility?: number }>)[n]?.visibility ?? 0;
      return {
        t: Math.round(f.timestampMs),
        pass: f.pass,
        conf: Math.round(f.trackingConfidence * 1000) / 1000,
        poseCount: f.poseCount,
        framing: f.framing,
        partialReason: f.partialReason ?? null,
        cutOff: f.cutOffLandmarks ?? [],
        box: b ? [b.x0, b.y0, b.x1, b.y1].map((v) => Math.round(v * 1000) / 1000) : null,
        noseVis: Math.round(vis("nose") * 100) / 100,
        // Shoulder-centre to hip-centre length in normalized height units (diagnostic for the
        // "moved toward or away from the camera" rep guard).
        torso: (() => {
          const L = f.landmarks as Record<string, { x: number; y: number } | undefined>;
          const [ls, rs, lh, rh] = [L.left_shoulder, L.right_shoulder, L.left_hip, L.right_hip];
          if (!ls || !rs || !lh || !rh) return null;
          const ar = (s?.video.displayWidth ?? 1) / (s?.video.displayHeight ?? 1);
          const dx = ((ls.x + rs.x) / 2 - (lh.x + rh.x) / 2) * ar;
          const dy = (ls.y + rs.y) / 2 - (lh.y + rh.y) / 2;
          return Math.round(Math.hypot(dx, dy) * 1000) / 1000;
        })(),
        ankleVis: Math.round(Math.max(vis("left_ankle"), vis("right_ankle")) * 100) / 100,
      };
    }),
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
  // The last V2 session (landmarks per frame), saved to the private bench repo so the
  // measurement engine can be re-run on real footage without another capture.
  lastSession: () => lastV2?.result.session ?? null,
  heap: readJsHeapBytes,
  dispose: disposePoseLandmarker,
};
