import { describe, expect, it } from "vitest";
import { measureSession, PROFILES_BY_ID } from "@/lib/measurement";
import { buildSession, keyed, times, type BodyPose } from "./synthetic-body";

// Found on a real side-view squat clip (2026-12-15): the capture plan samples the slow
// lowering at its coarse rate (5 Hz) and the faster parts at its dense rate (15 Hz). The
// measurement engine treated every coarse step as a dropped frame, so each rep was cut at
// the start of the next dense window: it began part-way down, with a bent knee, and its
// lowering time and range of motion came out too small.

const NOW = () => new Date("2026-12-15T00:00:00.000Z");
const squat = PROFILES_BY_ID.get("just-lift.squat-tempo-control")!;

// Stand to 800 ms, lower slowly to the bottom at 4,800 ms, hold to 5,200 ms, rise by 6,200 ms, stand.
const depth = keyed([[0, 0], [800, 0], [4800, 1], [5200, 1], [6200, 0], [8000, 0]]);
const pose = (t: number): BodyPose => {
  const x = depth(t);
  return { ankle: { x: 400, y: 1000 }, shin: 30 * x, thigh: 95 * x, trunk: 35 * x };
};
const DENSE = [
  { startMs: 0, endMs: 1200, reason: "motion_energy" as const },
  { startMs: 4400, endMs: 6600, reason: "motion_energy" as const },
];
function plannedTimes(): number[] {
  const inDense = (t: number) => DENSE.some((w) => t >= w.startMs && t <= w.endMs);
  const ts = new Set<number>();
  for (const t of times(0, 8000, 15)) if (inDense(t)) ts.add(t);
  for (const t of times(0, 8000, 5)) if (!inDense(t)) ts.add(t);
  return [...ts].sort((a, b) => a - b);
}
function session(withPlan: boolean) {
  const s = buildSession(plannedTimes(), pose, { width: 1080, height: 1920, view: "sagittal" });
  s.sampling = withPlan
    ? { ...s.sampling, motionClass: "controlled", coarseRateHz: 5, denseRateHz: 15, denseWindows: DENSE }
    : { ...s.sampling, denseWindows: [] };
  return s;
}
const metric = (rec: ReturnType<typeof measureSession>, id: string) =>
  rec.reps[0]?.metrics.find((m) => m.metricId === id);

describe("planned coarse sampling is not a tracking gap", () => {
  it("keeps a slow squat in one rep from standing, with the whole lowering", () => {
    const rec = measureSession(session(true), squat, {}, NOW);
    expect(rec.reps).toHaveLength(1);
    // The rep starts on leaving the top band (10% of the travel), a little after the knees first bend.
    expect(rec.reps[0]!.startMs).toBeLessThan(2200);
    expect(metric(rec, "top_joint_angle_deg")?.value as number).toBeGreaterThan(165);
    expect(metric(rec, "eccentric_s")?.value as number).toBeGreaterThan(2.5);
    expect(metric(rec, "rep_rom_deg")?.value as number).toBeGreaterThan(80);
  });

  it("without the plan, the same frames split at the coarse steps (the old behaviour)", () => {
    const rec = measureSession(session(false), squat, {}, NOW);
    const top = metric(rec, "top_joint_angle_deg");
    expect(rec.reps.length === 0 || (top?.status === "measured" && (top.value as number) < 165)).toBe(true);
  });

  it("still splits at a real dropout inside a coarse stretch", () => {
    const s = session(true);
    s.frames = s.frames.filter((f) => f.timestampMs < 2000 || f.timestampMs > 3000);
    const rec = measureSession(s, squat, {}, NOW);
    const top = metric(rec, "top_joint_angle_deg");
    expect(rec.reps.length === 0 || (top?.status === "measured" && (top.value as number) < 165)).toBe(true);
  });
});

describe("moving toward the camera is not a rep", () => {
  // Also from the real clips: walking up to the phone to stop it moved the hip down and
  // back up the picture while the body grew, and it was counted as a squat.
  it("sets aside an up-and-down movement while the body grows in the picture", () => {
    const ts = times(0, 12000, 15);
    const scale = keyed([[0, 1], [9000, 1], [10000, 1.8], [11000, 1.8], [12000, 1.8]]);
    const s = buildSession(ts, pose, {
      width: 1080,
      height: 1920,
      view: "sagittal",
      mutate: (t, lm) => {
        const k = scale(t);
        if (k === 1) return;
        // Grow about the hip and move it down and back up the picture: what walking toward
        // a low camera looks like.
        const ax = 400;
        const ay = 500;
        for (const p of Object.values(lm)) {
          p.x = ax + (p.x - ax) * k;
          p.y = ay + (p.y - ay) * k + (k - 1) * 200 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 9000) / 2000)));
        }
      },
    });
    const rec = measureSession(s, squat, {}, NOW);
    const count = rec.attemptMetrics.find((m) => m.metricId === "rep_count");
    expect(count?.value).toBe(1);
    expect(rec.abstentions.some((a) => a.detail.includes("toward or away from the camera"))).toBe(true);
  });

  it("keeps an ordinary squat, whose torso stays the same size", () => {
    const rec = measureSession(session(true), squat, {}, NOW);
    expect(rec.attemptMetrics.find((m) => m.metricId === "rep_count")?.value).toBe(1);
    expect(rec.abstentions).toHaveLength(0);
  });
});
