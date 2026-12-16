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

  it("without the plan, rep counting still carries the series across steps under 0.3 s", () => {
    // Since 2.1.3 rep counting bridges holes up to REP_BRIDGE_MS, so the 200 ms coarse steps
    // no longer cut the rep even when the plan isn't known.
    const rec = measureSession(session(false), squat, {}, NOW);
    expect(rec.reps).toHaveLength(1);
    expect(metric(rec, "top_joint_angle_deg")?.value as number).toBeGreaterThan(165);
  });

  it("still splits at a real dropout inside a coarse stretch", () => {
    const s = session(true);
    s.frames = s.frames.filter((f) => f.timestampMs < 2000 || f.timestampMs > 3000);
    const rec = measureSession(s, squat, {}, NOW);
    // The rep after the dropout starts part-way down: its top isn't reported as standing.
    const top = metric(rec, "top_joint_angle_deg");
    expect(rec.reps.length === 0 || top?.status === "abstained" || (top?.status === "measured" && (top.value as number) < 165)).toBe(true);
  });
});


describe("setup and walk-up at the clip edges don't stretch a rep", () => {
  // From the real clips: the phone is set down (the body sits higher in the picture for a
  // moment), the athlete stands still, squats slowly, stands, then walks up to stop the
  // recording (the body rises in the picture again). The rep must start and end at the
  // still standing, not at those moments.
  const d = keyed([[0, 0], [8000, 0], [12000, 1], [12400, 1], [13400, 0], [20000, 0]]);
  const lift = keyed([[0, -150], [1500, -150], [2500, 0], [14500, 0], [15500, -200], [20000, -200]]);
  function edgeSession() {
    const ts = times(0, 20000, 15);
    return buildSession(ts, (t) => ({ ankle: { x: 400, y: 1000 }, shin: 30 * d(t), thigh: 95 * d(t), trunk: 35 * d(t) }), {
      width: 1080,
      height: 1920,
      view: "sagittal",
      mutate: (t, lm) => {
        const dy = lift(t);
        for (const p of Object.values(lm)) p.y += dy;
      },
    });
  }

  it("starts the lowering at the end of the standing, not at the setup", () => {
    const rec = measureSession(edgeSession(), squat, {}, NOW);
    expect(rec.reps).toHaveLength(1);
    const ecc = metric(rec, "eccentric_s")?.value as number;
    // True lowering is 8.0 → 12.0 s; the bands trim a little at each end.
    expect(ecc).toBeGreaterThan(2.5);
    expect(ecc).toBeLessThan(4.2);
    expect(rec.reps[0]!.startMs).toBeGreaterThan(7900);
  });

  it("doesn't take a hold part-way down for the standing", () => {
    // Clip A held its height for a moment part-way down a slow lowering; the knee was at
    // about 110°, so that hold must not become the top of the rep.
    const dh = keyed([[0, 0], [8000, 0], [9000, 0.4], [9700, 0.4], [12000, 1], [12400, 1], [13400, 0], [20000, 0]]);
    const ts = times(0, 20000, 15);
    const s = buildSession(ts, (t) => ({ ankle: { x: 400, y: 1000 }, shin: 30 * dh(t), thigh: 95 * dh(t), trunk: 35 * dh(t) }), {
      width: 1080,
      height: 1920,
      view: "sagittal",
      mutate: (t, lm) => {
        const dy = lift(t);
        for (const p of Object.values(lm)) p.y += dy;
      },
    });
    const rec = measureSession(s, squat, {}, NOW);
    expect(rec.reps).toHaveLength(1);
    expect(rec.reps[0]!.startMs).toBeLessThan(9000);
    // Read where the standing ends and the knees start to bend; the hold was at about 110°.
    expect(metric(rec, "top_joint_angle_deg")?.value as number).toBeGreaterThan(155);
  });

  it("ends the rising when standing is reached, not during the walk-up", () => {
    const rec = measureSession(edgeSession(), squat, {}, NOW);
    const conc = metric(rec, "concentric_s")?.value as number;
    // True rising is 12.4 → 13.4 s.
    expect(conc).toBeLessThan(1.2);
    expect(rec.reps[0]!.endMs).toBeLessThan(13600);
  });
});
