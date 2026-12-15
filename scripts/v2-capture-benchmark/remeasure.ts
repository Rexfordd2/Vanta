/**
 * Re-run the measurement engine on V2 sessions saved by the capture benchmark (private bench
 * repo, results/<run>/sessions/*.json), without another capture. Prints the squat tempo
 * profile's reps. Development tooling only.
 *   npx vite-node --config vitest.config.mts scripts/v2-capture-benchmark/remeasure.ts <session.json>...
 */
import fs from "node:fs";
import path from "node:path";
import { measureSession, PROFILES_BY_ID } from "@/lib/measurement";
import type { MotionCaptureSession } from "@/lib/motion-capture/types";

const profileId = process.env.PROFILE ?? "just-lift.squat-tempo-control";
const profile = PROFILES_BY_ID.get(profileId)!;
const keep = ["eccentric_s", "bottom_pause_s", "concentric_s", "top_joint_angle_deg", "rep_min_joint_angle", "rep_rom_deg", "thigh_angle_at_bottom_deg", "rep_displacement"];
for (const file of process.argv.slice(2)) {
  const session = JSON.parse(fs.readFileSync(file, "utf8")) as MotionCaptureSession;
  const rec = measureSession(session, profile);
  console.log(`\n== ${path.basename(file)} ${rec.engineVersion} ${rec.status}`);
  for (const r of rec.reps) {
    const m = Object.fromEntries(r.metrics.filter((x) => keep.includes(x.metricId)).map((x) => [x.metricId, x.status === "measured" ? Math.round((x.value as number) * 100) / 100 : x.status]));
    console.log(r.index, Math.round(r.startMs), Math.round(r.endMs), JSON.stringify(m));
  }
  const count = rec.attemptMetrics.find((x) => x.metricId === "rep_count" || x.metricId === "cycle_count");
  console.log("reps:", count?.value ?? count?.status, rec.abstentions.length ? rec.abstentions : "");
}
