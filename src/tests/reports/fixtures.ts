/** Synthetic stored assessments for report tests. No real athlete data or footage. */
import { measureSession, PROFILES_BY_ID } from "@/lib/measurement";
import type { MeasurementRecord } from "@/lib/measurement/types";
import { scoreMeasurement } from "@/lib/scoring-v2";
import type { StoredAssessment, WeeklyRep } from "@/lib/reports";
import type { ReactRoundOutcome } from "@/lib/arena/react-game";
import { buildSession, keyed, times, type BodyPose } from "../measurement/synthetic-body";
import { record } from "../scoring-v2/fixtures";

const NOW = () => new Date("2026-12-14T00:00:00.000Z");

function squatDepth(ascents: number[], start = 500) {
  const keys: Array<[number, number]> = [[0, 0]];
  let t = start;
  keys.push([t, 0]);
  for (const up of ascents) {
    keys.push([t + 1000, 1], [t + 1500, 1], [t + 1500 + up, 0]);
    t += 1500 + up + 700;
    keys.push([t, 0]);
  }
  return { depth: keyed(keys), end: t };
}
const squatPose = (d: number, scale = 1): BodyPose => ({ ankle: { x: 400, y: 1700 }, shin: 30 * d * scale, thigh: 80 * d * scale, trunk: 30 * d * scale });

export function squatRecord(ascents: number[], depthScale = 1): MeasurementRecord {
  const { depth, end } = squatDepth(ascents);
  const session = buildSession(times(0, end, 30), (t) => squatPose(depth(t), depthScale), { width: 1080, height: 1920 });
  return measureSession(session, PROFILES_BY_ID.get("just-lift.squat-tempo-control")!, {}, NOW);
}

export function assessment(repId: string, rec: MeasurementRecord | null, capturedAt: string, movementLabel = "Squat tempo control"): StoredAssessment {
  return { repId, capturedAt, movementLabel, record: rec, score: rec ? scoreMeasurement(rec) : null };
}

/** Shallow squats: the depth check isn't met, so there's a correction and drills. */
export const shallowSquat = () => assessment("rep-shallow", squatRecord([800, 1000, 1200, 900, 1100], 0.7), "2026-12-13T17:00:00.000Z");
/** Full-depth squats. */
export const deepSquat = () => assessment("rep-deep", squatRecord([800, 1000, 1200]), "2026-12-14T17:00:00.000Z");

export function landingAssessment(): StoredAssessment {
  const r = record("core.landing-mechanics", { knee_flexion_at_contact_deg: 12, knee_flexion_displacement_deg: 62, trunk_flexion_displacement_deg: 18, peak_knee_flexion_deg: 74 }, [], { view: "sagittal", rateHz: 60 });
  r.events = [
    { kind: "takeoff", timestampMs: 1200, uncertaintyMs: 8, estimate: false },
    { kind: "landing", timestampMs: 1650, uncertaintyMs: 8, estimate: false },
    { kind: "stabilized", timestampMs: 2300, uncertaintyMs: 8, estimate: true },
  ];
  for (const m of r.attemptMetrics) if (m.status === "measured") m.evidenceTimestampsMs = [1650, 1700, 1800];
  return { repId: "rep-landing", capturedAt: "2026-12-12T15:00:00.000Z", movementLabel: "Landing mechanics", record: r, score: scoreMeasurement(r) };
}

export function verticalPower(flight: number, capturedAt: string, repId: string): StoredAssessment {
  const r = record("trial.vertical-power", { jump_count: 1, flight_time_s: { value: flight, plusMinus: 0.017 }, countermovement_depth: 0.31, knee_angle_at_takeoff_deg: 168, hip_angle_at_takeoff_deg: 172 }, [], { view: "sagittal", rateHz: 120 });
  r.events = [
    { kind: "takeoff", timestampMs: 1000, uncertaintyMs: 4, estimate: false },
    { kind: "landing", timestampMs: 1000 + flight * 1000, uncertaintyMs: 4, estimate: false },
  ];
  return { repId, capturedAt, movementLabel: "Vertical power", record: r, score: scoreMeasurement(r) };
}

export const REACT_ROUNDS: ReactRoundOutcome[] = [
  { status: "valid", delayMs: 1800, reactionMs: 241 },
  { status: "valid", delayMs: 2600, reactionMs: 228 },
  { status: "false_start", delayMs: 1500 },
  { status: "valid", delayMs: 3100, reactionMs: 263 },
  { status: "valid", delayMs: 2200, reactionMs: 236 },
];

export function weeklyReps(): WeeklyRep[] {
  const base = { athleteId: "a1", athleteName: "Sam Rivers", methodKey: "mediapipe" } as const;
  const out: WeeklyRep[] = [];
  const days = ["2026-12-08", "2026-12-09", "2026-12-11", "2026-12-13", "2026-12-14"];
  days.forEach((d, i) => {
    out.push({ ...base, capturedAt: `${d}T16:00:00.000Z`, movementLabel: "Squat", score: 70 + i * 3, review: i === 4 ? "awaiting_review" : "automated", confidence: i === 1 ? "low" : "high" });
    out.push({ ...base, capturedAt: `${d}T16:10:00.000Z`, movementLabel: "First step", score: i % 2 ? null : 64 + i, review: "coach_reviewed", confidence: "medium" });
  });
  // Previous week, for the change column.
  for (const d of ["2026-12-02", "2026-12-04"]) out.push({ ...base, capturedAt: `${d}T16:00:00.000Z`, movementLabel: "Squat", score: 68, review: "automated", confidence: "high" });
  // A different method for the same movement must not be averaged in.
  out.push({ ...base, capturedAt: "2026-12-10T16:00:00.000Z", movementLabel: "Squat", methodKey: "heuristic", score: 20, review: "automated", confidence: "low" });
  return out;
}

/** A plain 32×24 grey JPEG made for tests; not from any clip. */
export const TEST_JPEG = new Uint8Array(
  Buffer.from(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAYACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDiaKKKoQUUUUAFFFFABRRRQB//2Q==",
    "base64",
  ),
);
