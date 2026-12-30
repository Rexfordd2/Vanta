import { describe, expect, it } from "vitest";
import fixtures from "./fixtures/movement-engine-v2.json";
import {
  MOVEMENT_ENGINE_VERSION,
  MOVEMENT_EVENT_SCHEMA,
  MOVEMENT_V2_TUNING,
  PLANNED_MOVEMENT_TYPES,
  createMovementEngine,
  toContractV1Event,
  type MovementEventV2,
} from "@/lib/capture/movement-engine";

/*
 * Shared movement engine v2 cases. The same fixture file and this same
 * expander run in Vanta and GameSpeed, so both apps must read the same moves.
 * The frames are made up; passing says the rules work as written, not that
 * they are accurate on a real phone.
 */

type Pose = { lean?: number; rise?: number; hipRise?: number; scale?: number };
type Track = "ok" | "lost" | "partial" | "dim" | "hidden";
type Segment = { ms: number; pose?: Pose; rampMs?: number; track?: Track };
type FixtureCase = {
  name: string;
  fps: number;
  jitterMs?: number;
  seed?: number;
  noise?: number;
  scale?: number;
  mirrored?: boolean;
  sensitivity?: "low" | "medium" | "high";
  segments: Segment[];
  expect: {
    moves: string[];
    status: string;
    trackingQuality?: string;
    stats?: Record<string, number>;
  };
};
type Point = { x: number; y: number; visibility: number };
type Frame = { t: number; landmarks: Point[] | null };

const BODY = fixtures.body;

/** Small seeded random number source, so every run makes the same frames. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function full(pose: Pose | undefined): Required<Pose> {
  return { lean: pose?.lean ?? 0, rise: pose?.rise ?? 0, hipRise: pose?.hipRise ?? 0, scale: pose?.scale ?? 1 };
}

function mix(a: Required<Pose>, b: Required<Pose>, share: number): Required<Pose> {
  const k = Math.max(0, Math.min(1, share));
  return {
    lean: a.lean + (b.lean - a.lean) * k,
    rise: a.rise + (b.rise - a.rise) * k,
    hipRise: a.hipRise + (b.hipRise - a.hipRise) * k,
    scale: a.scale + (b.scale - a.scale) * k,
  };
}

/** Builds 33 pose points from a pose, as a front (mirrored) or rear camera would see them. */
function landmarksFor(pose: Required<Pose>, track: Track, caseScale: number, mirrored: boolean, wobble: () => number, noise: number): Point[] | null {
  if (track === "lost") return null;
  const scale = caseScale * pose.scale;
  const sw = BODY.sw * scale;
  const torso = (BODY.hy - BODY.sy) * scale;
  const midY = (BODY.sy + BODY.hy) / 2;
  const sx = BODY.sx + pose.lean * sw + wobble() * noise * sw;
  const sy = midY - torso / 2 - pose.rise * torso + wobble() * noise * torso;
  const hy = midY + torso / 2 - pose.hipRise * torso + wobble() * noise * torso;
  const visibility = track === "dim" ? 0.62 : track === "hidden" ? 0.4 : 0.9;
  const points: Point[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
  // In the player's view their left shoulder (11) is on the left; a front camera mirrors x.
  const cam = (x: number) => (mirrored ? 1 - x : x);
  const shoulders = track === "partial" ? 0.2 : visibility;
  points[11] = { x: cam(sx - sw / 2), y: sy, visibility: shoulders };
  points[12] = { x: cam(sx + sw / 2), y: sy, visibility: shoulders };
  points[23] = { x: cam(sx - sw / 2), y: hy, visibility };
  points[24] = { x: cam(sx + sw / 2), y: hy, visibility };
  return points;
}

export function expandCase(testCase: FixtureCase): Frame[] {
  const random = mulberry32(testCase.seed ?? 1);
  const wobble = () => random() * 2 - 1;
  const step = 1000 / testCase.fps;
  const frames: Frame[] = [];
  let segmentStart = 0;
  let from = full(undefined);
  let t = 0;
  for (const segment of testCase.segments) {
    const to = full(segment.pose);
    const ramp = segment.rampMs ?? 80;
    const end = segmentStart + segment.ms;
    while (t < end) {
      const pose = mix(from, to, ramp <= 0 ? 1 : (t - segmentStart) / ramp);
      const jitter = testCase.jitterMs ? wobble() * testCase.jitterMs * 0.5 : 0;
      frames.push({
        t: Math.max(frames.length ? frames[frames.length - 1]!.t + 1 : 0, Math.round(t + jitter)),
        landmarks: landmarksFor(pose, segment.track ?? "ok", testCase.scale ?? 1, testCase.mirrored ?? true, wobble, testCase.noise ?? 0),
      });
      t += step;
    }
    from = mix(from, to, ramp <= 0 ? 1 : segment.ms / ramp);
    segmentStart = end;
  }
  return frames;
}

function runCase(testCase: FixtureCase) {
  const engine = createMovementEngine({ sensitivity: testCase.sensitivity ?? "medium", mirrored: testCase.mirrored ?? true });
  const events: MovementEventV2[] = [];
  let last = engine.getState();
  for (const frame of expandCase(testCase)) {
    const { state, event } = engine.update(frame.landmarks, frame.t);
    last = state;
    if (event) events.push(event);
  }
  return { events, state: last, stats: engine.getStats() };
}

describe("movement engine v2 shared cases", () => {
  it("uses the engine version the fixture file was written for", () => {
    expect(fixtures.version).toBe(MOVEMENT_ENGINE_VERSION);
  });

  for (const testCase of fixtures.cases as FixtureCase[]) {
    it(testCase.name, () => {
      const { events, state, stats } = runCase(testCase);
      expect(events.map((event) => event.direction)).toEqual(testCase.expect.moves);
      expect(state.status).toBe(testCase.expect.status);
      if (testCase.expect.trackingQuality) expect(state.trackingQuality).toBe(testCase.expect.trackingQuality);
      for (const [key, value] of Object.entries(testCase.expect.stats ?? {})) {
        expect({ [key]: stats[key as keyof typeof stats] }).toEqual({ [key]: value });
      }
      const ids = new Set<string>();
      for (const event of events) {
        expect(event.schema).toBe(MOVEMENT_EVENT_SCHEMA);
        expect(event.engineVersion).toBe(MOVEMENT_ENGINE_VERSION);
        expect(event.inputSource).toBe("camera");
        expect(event.calibration).toBe("calibrated");
        expect(event.confidence).toBeGreaterThan(0);
        expect(event.confidence).toBeLessThanOrEqual(1);
        expect(event.startedAtMs).toBeLessThanOrEqual(event.detectedAtMs);
        expect(ids.has(event.id)).toBe(false);
        ids.add(event.id);
      }
    });
  }

  it("is deterministic: the same case gives the same events twice", () => {
    const testCase = (fixtures.cases as FixtureCase[]).find((c) => c.noise)!;
    expect(runCase(testCase).events).toEqual(runCase(testCase).events);
  });

  it("never emits a planned movement type it does not detect", () => {
    const seen = new Set<string>();
    for (const testCase of fixtures.cases as FixtureCase[]) {
      for (const event of runCase(testCase).events) seen.add(event.type);
    }
    for (const planned of PLANNED_MOVEMENT_TYPES) expect(seen.has(planned)).toBe(false);
  });

  it("keeps v1 timing when mapped back to a v1 event", () => {
    const testCase = (fixtures.cases as FixtureCase[]).find((c) => c.expect.moves.includes("down"))!;
    const squat = runCase(testCase).events.find((event) => event.direction === "down")!;
    const v1 = toContractV1Event(squat);
    expect(v1.move).toBe("down");
    expect(v1.confirmedAtMs - v1.atMs).toBeGreaterThanOrEqual(MOVEMENT_V2_TUNING.squatHoldMs);
  });

  it("takes keyboard and touch moves with the same event shape", () => {
    const engine = createMovementEngine({ sensitivity: "medium" });
    const event = engine.manualEvent("left", 100, "keyboard");
    expect(event).toMatchObject({ schema: MOVEMENT_EVENT_SCHEMA, direction: "left", inputSource: "keyboard", engineVersion: MOVEMENT_ENGINE_VERSION });
  });
});
