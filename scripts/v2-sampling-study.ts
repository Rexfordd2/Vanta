/**
 * Supplementary evidence for the V2 acceptance report: how sampling rate alone changes
 * what the V2 engine measures on synthetic squats with known geometry. The "16 frames" and
 * "28 frames" rows mirror V1's actual sampling plan (16 uniform samples per clip, at most
 * 28; see the feature map). This runs the V2 engine at V1's sampling; it is not
 * V1's own analyzer and it is not real footage, so it proves nothing about accuracy on
 * athletes. Run: npx vite-node --config vitest.config.mts scripts/v2-sampling-study.ts
 */
import { measureSession, PROFILES_BY_ID } from "@/lib/measurement";
import { scoreMeasurement } from "@/lib/scoring-v2/score";
import { buildSession, keyed, times, type BodyPose } from "../src/tests/measurement/synthetic-body";

const NOW = () => new Date("2026-12-14T00:00:00.000Z");
const squat = PROFILES_BY_ID.get("just-lift.squat-tempo-control")!;

function clip(thighDeg: number, hz: number, maxFrames: number | null, jitterMs: number) {
  const keys: Array<[number, number]> = [[0, 0], [500, 0]];
  let t = 500;
  for (const up of [900, 1000, 1100]) {
    keys.push([t + 1000, 1], [t + 1500, 1], [t + 1500 + up, 0]);
    t += 1500 + up + 700;
    keys.push([t, 0]);
  }
  const d = keyed(keys);
  let ts = times(0, t, hz, jitterMs);
  if (maxFrames && ts.length > maxFrames) {
    const step = ts.length / maxFrames;
    ts = Array.from({ length: maxFrames }, (_, i) => ts[Math.floor(i * step)]!);
  }
  const pose = (x: number): BodyPose => ({ ankle: { x: 400, y: 1000 }, shin: 30 * x, thigh: thighDeg * x, trunk: 35 * x });
  return { session: buildSession(ts, (tt) => pose(d(tt)), { width: 1080, height: 1920, view: "sagittal" }), durationMs: t };
}

const RATES: Array<{ label: string; hz: number; max: number | null }> = [
  { label: "16 frames per clip (V1 plan)", hz: 30, max: 16 },
  { label: "28 frames per clip (V1 maximum)", hz: 30, max: 28 },
  { label: "15 Hz", hz: 15, max: null },
  { label: "30 Hz", hz: 30, max: null },
  { label: "60 Hz", hz: 60, max: null },
];
const DEPTHS = [60, 80, 90, 100, 110];

const rows: string[] = [];
rows.push("| Sampling | Reps found (truth 3) | Mean abs depth error (°) | Worst depth error (°) | Depth verdict matches truth | Mean time to measure and score (ms) |");
rows.push("|---|---|---|---|---|---|");
for (const r of RATES) {
  const reps: number[] = [];
  const errs: number[] = [];
  let verdictOk = 0;
  let verdictN = 0;
  let ms = 0;
  let runs = 0;
  for (const deg of DEPTHS) {
    for (const jitter of [0, 3]) {
      const { session } = clip(deg, r.hz, r.max, jitter);
      const t0 = performance.now();
      const rec = measureSession(session, squat, {}, NOW);
      const s = scoreMeasurement(rec);
      ms += performance.now() - t0;
      runs++;
      reps.push(rec.reps.length);
      const truth = 90 - deg;
      const vals = rec.reps.flatMap((x) => x.metrics.filter((m) => m.metricId === "thigh_angle_at_bottom_deg" && m.value != null).map((m) => m.value!));
      for (const v of vals) errs.push(Math.abs(v - truth));
      const c = s.criteria.find((x) => x.criterionId === "squat.depth");
      // Truth: met when the thigh reaches parallel within the 5° tolerance.
      if (Math.abs(truth) > 5 && c && c.status !== "unavailable") {
        verdictN++;
        if ((c.status === "met") === (truth <= 0)) verdictOk++;
      }
    }
  }
  const meanErr = errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : NaN;
  rows.push(`| ${r.label} | ${[...new Set(reps)].sort().join(", ")} | ${errs.length ? meanErr.toFixed(2) : "abstained (too few frames)"} | ${errs.length ? Math.max(...errs).toFixed(2) : "n/a"} | ${verdictN ? `${verdictOk}/${verdictN}` : "n/a"} | ${(ms / runs).toFixed(1)} |`);
}
console.log(rows.join("\n"));
