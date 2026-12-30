/** Synthetic Rep Analysis fixtures shared by the tests. Made-up pose only. */
import { buildRepAnalysis } from "@/lib/rep-analysis/rep-analysis";
import type { LiveCoachAssess, LiveCoachSegment } from "@/lib/capture/live-coach-engine";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import type { MovementScoringResult } from "@/types/analysis";
import type { DetectedFault } from "@/types/faults";
import type { MovementId } from "@/types/movements";

export const JUMP: MovementId = "basic-jump-takeoff";
export const SIZE = { width: 1080, height: 1920 };
export const REP_MS = 1500;

/** A standing athlete, nose at 15% and heels at 85% of frame height, with a hip dip each rep. */
export function frame(i: number, t: number, opts: { dipAt?: (t: number) => number; drop?: string[] } = {}): LandmarkFrame {
  const dip = opts.dipAt ? opts.dipAt(t) : 0;
  const p = (x: number, y: number) => ({ x, y, visibility: 0.95 });
  const all: Record<string, { x: number; y: number; visibility: number }> = {
    nose: p(0.5, 0.15 + dip),
    left_shoulder: p(0.46, 0.28 + dip),
    right_shoulder: p(0.54, 0.28 + dip),
    left_hip: p(0.47, 0.5 + dip),
    right_hip: p(0.53, 0.5 + dip),
    left_knee: p(0.5, 0.67),
    right_knee: p(0.52, 0.67),
    left_ankle: p(0.47, 0.82),
    right_ankle: p(0.53, 0.82),
    left_heel: p(0.47, 0.85),
    right_heel: p(0.53, 0.85),
    left_foot_index: p(0.5, 0.85),
    right_foot_index: p(0.56, 0.85),
    left_wrist: p(0.45, 0.5 + dip),
    right_wrist: p(0.55, 0.5 + dip),
    left_elbow: p(0.45, 0.4 + dip),
    right_elbow: p(0.55, 0.4 + dip),
    left_ear: p(0.48, 0.14 + dip),
    right_ear: p(0.52, 0.14 + dip),
  };
  for (const name of opts.drop ?? []) delete all[name];
  return { frameIndex: i, timestampMs: t, landmarks: all };
}

/** Hip dip of 5% of frame height in the middle of each rep. */
export const dipAt = (t: number) => {
  const phase = (t % REP_MS) / REP_MS;
  return phase > 0.2 && phase < 0.47 ? 0.05 * Math.sin(((phase - 0.2) / 0.27) * Math.PI) : 0;
};

export function clip(seconds: number, stepMs = 83, opts: { drop?: (t: number) => string[] } = {}): LandmarkFrame[] {
  const out: LandmarkFrame[] = [];
  for (let i = 0, t = 0; t <= seconds * 1000; i += 1, t += stepMs) out.push(frame(i, t, { dipAt, drop: opts.drop?.(t) }));
  return out;
}

/** One complete rep each REP_MS of clip time, with the jump's four phases. */
export const segment: LiveCoachSegment = (input) => {
  const first = input.frames[0]!.timestampMs;
  const last = input.frames[input.frames.length - 1]!.timestampMs;
  const end = Math.floor(last / REP_MS) * REP_MS;
  const complete = end - 1200 >= first;
  const ev = (phaseId: string, label: string, timestampMs: number) => ({
    phaseId,
    label,
    frameIndex: 0,
    timestampMs,
    confidenceScore: 80,
    evidenceClass: "derived",
    proxy: true,
    method: "fake",
    evidence: [],
  });
  return {
    movementId: input.movementId,
    events: complete
      ? [ev("countermovement", "Load", end - 1200), ev("reversal", "Reverse", end - 800), ev("propulsion", "Drive", end - 600), ev("takeoff", "Takeoff", end)]
      : [],
    confidenceScore: 80,
    complete,
    proxy: true,
    notes: [],
  } as unknown as ReturnType<LiveCoachSegment>;
};

export const goodAssess: LiveCoachAssess = () => ({ decision: "score", confidenceCap: 100, reasons: [] }) as unknown as ReturnType<LiveCoachAssess>;

export function fault(faultId: string, severity: DetectedFault["severity"], metricId: string): DetectedFault {
  return { faultId, movementId: JUMP, name: faultId.replace(/_/g, " "), severity, metricId, impactScore: 20, confidenceScore: 72, observation: "seen" } as DetectedFault;
}

export function scoring(total: number, faults: DetectedFault[], published = true): MovementScoringResult {
  return {
    totalScore: total,
    confidenceScore: 70,
    publishedToAthlete: published,
    metricScores: published
      ? [
          { metricId: "loadingPosition", label: "Loading position", score: 70, weight: 1, confidenceScore: 70 },
          { metricId: "hipKneeAnkleSequencing", label: "Triple extension", score: 41, weight: 1, confidenceScore: 70, rawValue: 151.24, unit: "deg" },
          { metricId: "trunkPosition", label: "Trunk", score: 66, weight: 1, confidenceScore: 70 },
        ]
      : [],
    detectedFaults: faults,
    confidenceRating: { score: published ? 70 : 30, level: published ? "medium" : "low", reasons: published ? [] : ["Too little evidence."], requiresReview: !published },
  } as unknown as MovementScoringResult;
}

export function run(over: Partial<Parameters<typeof buildRepAnalysis>[0]> = {}) {
  return buildRepAnalysis({
    movementId: JUMP,
    cameraAngle: "side",
    experimentalAllowed: true,
    frames: clip(6),
    videoSize: SIZE,
    heightCm: 172.7,
    segment,
    assess: goodAssess,
    analyze: () => scoring(80, []),
    ...over,
  });
}

