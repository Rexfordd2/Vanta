/**
 * Verification frames: three timestamped frames per capture with an anatomical
 * overlay, drawn only from observed landmarks. Selection is pure; drawing needs a
 * 2D canvas context.
 */

import type { MotionCaptureSession, MotionFrame } from "@/lib/motion-capture/types";
import { intervalSpeed } from "@/lib/motion-capture/motion-energy";

export const SKELETON_EDGES: ReadonlyArray<readonly [string, string]> = [
  ["left_shoulder", "right_shoulder"],
  ["left_shoulder", "left_elbow"],
  ["left_elbow", "left_wrist"],
  ["right_shoulder", "right_elbow"],
  ["right_elbow", "right_wrist"],
  ["left_shoulder", "left_hip"],
  ["right_shoulder", "right_hip"],
  ["left_hip", "right_hip"],
  ["left_hip", "left_knee"],
  ["left_knee", "left_ankle"],
  ["left_ankle", "left_heel"],
  ["left_heel", "left_foot_index"],
  ["left_ankle", "left_foot_index"],
  ["right_hip", "right_knee"],
  ["right_knee", "right_ankle"],
  ["right_ankle", "right_heel"],
  ["right_heel", "right_foot_index"],
  ["right_ankle", "right_foot_index"],
  ["nose", "left_ear"],
  ["nose", "right_ear"],
];

export type VerificationRole = "start" | "peak_motion" | "end";

export interface VerificationPick {
  role: VerificationRole;
  frame: MotionFrame;
}

/**
 * Start = first observed frame of the first motion window (or clip), end = last,
 * peak = the frame closing the fastest measurable interval. Falls back to the
 * 25/50/75% observed frames when there is no measurable motion.
 */
export function selectVerificationFrames(
  session: Pick<MotionCaptureSession, "frames" | "sampling" | "video">
): VerificationPick[] {
  // Prefer frames with the whole athlete in shot; partial frames carry misplaced limbs.
  const full = session.frames.filter((f) => f.framing !== "partial");
  const frames = full.length >= 3 ? full : session.frames;
  if (frames.length === 0) return [];
  if (frames.length < 3) {
    return frames.map((frame, i) => ({ role: (["start", "peak_motion", "end"] as const)[i]!, frame }));
  }
  const ar = session.video.displayWidth / Math.max(1, session.video.displayHeight);
  const windows = session.sampling.denseWindows;
  const span = windows.length > 0
    ? { start: windows[0]!.startMs, end: windows[windows.length - 1]!.endMs }
    : { start: frames[0]!.timestampMs, end: frames[frames.length - 1]!.timestampMs };
  const inSpan = frames.filter((f) => f.timestampMs >= span.start && f.timestampMs <= span.end);
  const pool = inSpan.length >= 3 ? inSpan : frames;

  let peak: MotionFrame | null = null;
  let best = -1;
  for (let i = 1; i < pool.length; i++) {
    const s = intervalSpeed(pool[i - 1]!, pool[i]!, ar);
    if (s != null && s > best) {
      best = s;
      peak = pool[i]!;
    }
  }
  const start = pool[0]!;
  const end = pool[pool.length - 1]!;
  if (!peak || peak === start || peak === end) {
    peak = pool[Math.floor(pool.length / 2)]!;
  }
  return [
    { role: "start", frame: start },
    { role: "peak_motion", frame: peak },
    { role: "end", frame: end },
  ];
}

/** Draw skeleton + joints + timestamp label onto a context already holding the video frame. */
export function drawVerificationOverlay(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  pick: VerificationPick,
  floor = 0.5
): void {
  const lm = pick.frame.landmarks;
  const lw = Math.max(2, Math.round(Math.min(width, height) / 180));
  ctx.lineWidth = lw;
  for (const [a, b] of SKELETON_EDGES) {
    const pa = lm[a];
    const pb = lm[b];
    if (!pa || !pb) continue;
    const ok = (pa.visibility ?? 0) >= floor && (pb.visibility ?? 0) >= floor;
    ctx.strokeStyle = ok ? "rgba(0, 230, 160, 0.95)" : "rgba(160, 160, 160, 0.6)";
    ctx.setLineDash(ok ? [] : [lw * 2, lw * 2]);
    ctx.beginPath();
    ctx.moveTo(pa.x * width, pa.y * height);
    ctx.lineTo(pb.x * width, pb.y * height);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const p of Object.values(lm)) {
    const ok = (p.visibility ?? 0) >= floor;
    ctx.fillStyle = ok ? "rgba(255, 255, 255, 0.95)" : "rgba(160, 160, 160, 0.6)";
    ctx.beginPath();
    ctx.arc(p.x * width, p.y * height, lw * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  const label = `${pick.role} · t=${(pick.frame.timestampMs / 1000).toFixed(3)}s (${pick.frame.timestampSource}) · conf ${pick.frame.trackingConfidence.toFixed(2)}`;
  const fontPx = Math.max(12, Math.round(height / 40));
  ctx.font = `${fontPx}px sans-serif`;
  ctx.fillStyle = "rgba(0,0,0,0.65)";
  ctx.fillRect(0, 0, Math.min(width, ctx.measureText(label).width + fontPx), fontPx * 1.6);
  ctx.fillStyle = "#fff";
  ctx.fillText(label, fontPx / 2, fontPx * 1.15);
}
