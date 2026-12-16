import { describe, expect, it } from "vitest";
import { measureSession, PROFILES_BY_ID } from "@/lib/measurement";
import { buildSession, keyed, times, type Px } from "./synthetic-body";

// Found on a real side-view push-up clip (2026-12-16): the feet were outside the picture on
// most frames, so those frames were dropped as partial, and on the rest the model had often
// turned the whole skeleton round (head where the hips were, legs folded over the
// shoulders). Two false reps of 0.2 s were counted for seven real ones.

const NOW = () => new Date("2026-12-16T00:00:00.000Z");
const pushUp = PROFILES_BY_ID.get("just-lift.push-up-rhythm-test")!;
const REPS = 5;

// Plank to 1 s, then five push-ups of 1.6 s: down over 0.7 s, 0.2 s at the bottom, up over 0.7 s.
const keys: Array<[number, number]> = [[0, 0], [1000, 0]];
for (let i = 0; i < REPS; i++) {
  const t0 = 1000 + i * 1600;
  keys.push([t0 + 700, 1], [t0 + 900, 1], [t0 + 1600, 0]);
}
keys.push([10000, 0]);
const depth = keyed(keys);
const END = 10000;

/** A plank facing image-left: shoulders over the wrists, body sloping down to the feet. */
function plank(t: number, lm: Record<string, Px & { visibility: number }>, reversed = false) {
  const ys = 1000 + 180 * depth(t);
  const wrist = { x: 300, y: 1300 };
  const span = wrist.y - ys;
  const elbow = { x: 300 + Math.sqrt(Math.max(0, 160 * 160 - (span / 2) ** 2)), y: ys + span / 2 };
  let pts: Record<string, Px> = {
    shoulder: { x: 300, y: ys },
    elbow,
    wrist,
    hip: { x: 700, y: ys + 60 },
    knee: { x: 950, y: ys + 110 },
    ankle: { x: 1200, y: 1250 },
    nose: { x: 200, y: ys - 20 },
  };
  if (reversed) {
    // The model's turned-round skeleton: head and shoulders where the hips were, legs folded back.
    pts = { ...pts, shoulder: { x: 800, y: ys + 120 }, nose: { x: 880, y: ys + 200 }, hip: { x: 430, y: ys + 30 }, knee: { x: 250, y: ys + 150 }, ankle: { x: 130, y: ys + 280 } };
  }
  for (const side of ["left", "right"] as const) {
    for (const j of ["shoulder", "elbow", "wrist", "hip", "knee", "ankle"]) lm[`${side}_${j}`] = { ...pts[j]!, visibility: side === "left" ? 0.95 : 0.7 };
    lm[`${side}_heel`] = { x: pts.ankle!.x + 20, y: pts.ankle!.y + 10, visibility: 0.9 };
    lm[`${side}_foot_index`] = { x: pts.ankle!.x + 10, y: pts.ankle!.y + 40, visibility: 0.9 };
  }
  lm.nose = { ...pts.nose!, visibility: 0.99 };
}

// Feet outside the picture except on every fifth frame.
const ts = times(0, END, 15);
const feetIn = new Set(ts.filter((_, i) => i % 5 === 0));
function session(opts: { reversedAt?: (t: number) => boolean; from?: number } = {}) {
  const s = buildSession(
    ts.filter((t) => t >= (opts.from ?? 0)),
    () => ({ ankle: { x: 0, y: 0 }, shin: 0, thigh: 0, trunk: 0 }),
    { width: 1080, height: 1920, view: "sagittal", mutate: (t, lm) => plank(t, lm, opts.reversedAt?.(t) ?? false), partial: (t) => !feetIn.has(t) }
  );
  for (const f of s.frames) {
    if (f.framing !== "partial") continue;
    f.partialReason = "cut_off";
    f.cutOffLandmarks = ["left_ankle", "right_ankle"];
  }
  return s;
}
const count = (rec: ReturnType<typeof measureSession>) => rec.attemptMetrics.find((m) => m.metricId === "rep_count");

describe("push-ups filmed from the side with the feet out of the picture", () => {
  it("counts every rep from the frames where only the feet are cut off", () => {
    const rec = measureSession(session(), pushUp, {}, NOW);
    expect(count(rec)?.value).toBe(REPS);
    expect(rec.source.framesUsed).toBeGreaterThan(feetIn.size);
    for (const r of rec.reps) {
      const rom = r.metrics.find((m) => m.metricId === "rep_rom_deg");
      expect(rom?.status).toBe("measured");
      expect(rom?.value as number).toBeGreaterThan(60);
    }
  });

  it("drops frames where the skeleton is turned round instead of counting them as reps", () => {
    // Two frames in a row turned round in the middle of each lowering.
    const bad = (t: number) => {
      const into = (t - 1000) % 1600;
      return t > 1000 && t < 1000 + REPS * 1600 && into >= 330 && into < 470;
    };
    const rec = measureSession(session({ reversedAt: bad }), pushUp, {}, NOW);
    expect(rec.source.framesExcludedReversed).toBeGreaterThan(0);
    expect(count(rec)?.value).toBe(REPS);
  });

  it("counts a rep whose start was missed but doesn't report its lowering", () => {
    // The clip's first usable frame is part-way down the first push-up.
    const rec = measureSession(session({ from: 1400 }), pushUp, {}, NOW);
    expect(count(rec)?.value).toBe(REPS);
    const first = rec.reps[0]!;
    expect(first.metrics.find((m) => m.metricId === "eccentric_s")?.status).toBe("abstained");
    expect(first.metrics.find((m) => m.metricId === "rep_rom_deg")?.status).toBe("abstained");
    expect(rec.reps[1]!.metrics.find((m) => m.metricId === "eccentric_s")?.status).toBe("measured");
  });
});
