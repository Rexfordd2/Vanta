/**
 * No-model check: maps V1 and V2 sampling plans onto a real clip's decoded frame times.
 * Frame times: ffprobe -v error -select_streams v:0 -show_entries frame=best_effort_timestamp_time -of csv=p=0 clip.mov > pts.txt
 * Run: bundle with esbuild (alias @ -> src) and pass pts.txt and the clip duration in ms.
 */
import fs from "node:fs";
import { buildFirstStepInitialTimestampsMs, buildUniformSampleTimestampsMs } from "@/lib/capture/pose-adaptive-sampling";
import { estimateFrameRateFromPresentedTimes } from "@/lib/motion-capture/frame-rate";
import { planCoarsePass, planDensePass } from "@/lib/motion-capture/sampling-planner";
import { resolveCaptureProfile } from "@/lib/motion-capture/capture-profiles";
import { PROCESSING_BUDGETS, analysisDimensions } from "@/lib/motion-capture/device-capability";

const pts = fs.readFileSync(process.argv[2], "utf8").split("\n").map((l) => l.split(",")[0].trim()).filter(Boolean).map((s) => Number(s) * 1000);
const durationMs = Number(process.argv[3] ?? NaN);
if (!Number.isFinite(durationMs)) throw new Error("usage: plan-coverage <pts.txt> <durationMs>");
const presentedAt = (t: number) => { let f = 0; for (let i = 0; i < pts.length; i++) { if (pts[i] <= t + 0.5) f = i; else break; } return f; };
function coverage(ts: number[]) {
  const frames = [...new Set(ts.map(presentedAt))].sort((a, b) => a - b);
  const gaps = frames.slice(1).map((f, i) => pts[f] - pts[frames[i]]);
  return { requested: ts.length, distinctSourceFrames: frames.length, shareOfSourceFrames: +(frames.length / pts.length).toFixed(3), rateHz: +(frames.length / (durationMs / 1000)).toFixed(2), maxGapMs: Math.round(Math.max(...gaps)), medianGapMs: Math.round(gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)]) };
}
const probe = estimateFrameRateFromPresentedTimes(pts.slice(0, 12));
const probeAll = estimateFrameRateFromPresentedTimes(pts);
const sec = durationMs / 1000;
const out: Record<string, unknown> = {
  sourceFrames: pts.length,
  frameRateProbeFirst12: probe,
  frameRateAllFrames: probeAll,
  v1_firstStepPlan: coverage(buildFirstStepInitialTimestampsMs(sec)),
  v1_uniform16Plan: coverage(buildUniformSampleTimestampsMs(sec, 16)),
};
const profile = resolveCaptureProfile({ movementId: null, exerciseType: "sprint" });
out.profile = { id: profile.id, motionClass: profile.motionClass, coarseRateHz: profile.coarseRateHz, targetDenseRateHz: profile.targetDenseRateHz, minUsefulRateHz: profile.minUsefulRateHz };
const fps = (probe as { rateHz?: number }).rateHz ?? 30;
for (const tier of ["low", "mid", "high"] as const) {
  const b = PROCESSING_BUDGETS[tier];
  const coarse = planCoarsePass(durationMs, fps, profile, b.maxProcessedFrames);
  const coarseTs = coarse.samples.map((s) => s.timestampMs);
  const remaining = b.maxProcessedFrames - coarseTs.length;
  const whole = planDensePass([{ startMs: 0, endMs: durationMs, reason: "whole_clip" }], durationMs, fps, profile, remaining, new Set(coarse.samples.map((s) => s.frameNumber)));
  const all = [...coarseTs, ...whole.samples.map((s) => s.timestampMs)];
  out[`v2_${tier}`] = { analysis: analysisDimensions(1080, 1920, b.maxAnalysisDimension), coarse: coverage(coarseTs), denseRateHz: whole.rateHz, budgetLimited: whole.budgetLimited, coarsePlusDenseIfWholeClipMoves: coverage(all) };
}
console.log(JSON.stringify(out, null, 2));
