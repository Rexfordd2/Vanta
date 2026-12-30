import { describe, expect, it } from "vitest";
import fixtures from "./fixtures/movement-contract-v1.json";
import {
  createLiveMovementReader,
  type LiveMovementSensitivity,
  type LiveMovementState,
  type PoseLandmarkLike,
} from "@/lib/capture/live-movement";
import {
  createMovementEventDetector,
  MOVEMENT_CONTRACT_VERSION,
  selectPrimaryPose,
  type MovementEvent,
} from "@/lib/capture/movement-contract";

type Reading = { sx: number; sy: number; hy: number; sw: number };
type FixtureBody = Reading | "partial" | null;

/** Turns a mirrored body reading back into camera-space shoulder and hip points. */
function landmarksFor(body: Reading | "partial"): PoseLandmarkLike[] {
  const points: PoseLandmarkLike[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
  if (body === "partial") {
    points[23] = { x: 0.45, y: 0.65, visibility: 0.9 };
    points[24] = { x: 0.55, y: 0.65, visibility: 0.9 };
    return points;
  }
  // Mirrored x is 1 - camera x, so the player's left shoulder sits at the higher camera x.
  points[11] = { x: 1 - (body.sx - body.sw / 2), y: body.sy, visibility: 0.9 };
  points[12] = { x: 1 - (body.sx + body.sw / 2), y: body.sy, visibility: 0.9 };
  points[23] = { x: 1 - (body.sx - body.sw / 2), y: body.hy, visibility: 0.9 };
  points[24] = { x: 1 - (body.sx + body.sw / 2), y: body.hy, visibility: 0.9 };
  return points;
}

function framesFor(body: FixtureBody): PoseLandmarkLike[] | null {
  return body === null ? null : landmarksFor(body);
}

describe("movement contract v1 shared cases", () => {
  it("uses the contract version the fixture file was written for", () => {
    expect(fixtures.version).toBe(MOVEMENT_CONTRACT_VERSION);
  });

  for (const testCase of fixtures.readerCases) {
    it(testCase.name, () => {
      const reader = createLiveMovementReader({
        calibrationFrames: testCase.calibrationFrames,
        sensitivity: testCase.sensitivity as LiveMovementSensitivity,
      });
      const detector = createMovementEventDetector();
      const events: MovementEvent[] = [];
      for (const frame of testCase.frames) {
        const state: LiveMovementState = reader.update(framesFor(frame.body as FixtureBody));
        const expected = (frame as { expect?: Partial<LiveMovementState> }).expect;
        if (expected) {
          expect({ at: frame.t, ...pick(state, Object.keys(expected)) }).toEqual({ at: frame.t, ...expected });
        }
        const event = detector.update(state, frame.t);
        if (event) events.push(event);
      }
      expect(events).toEqual(testCase.events);
    });
  }

  for (const testCase of fixtures.primaryPoseCases) {
    it(`primary body: ${testCase.name}`, () => {
      const poses = testCase.poses.map((pose) => landmarksFor(pose as Reading | "partial"));
      const picked = selectPrimaryPose(poses);
      expect(picked === null ? -1 : poses.indexOf(picked as PoseLandmarkLike[])).toBe(testCase.expectIndex);
    });
  }
});

function pick(state: LiveMovementState, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((key) => [key, state[key as keyof LiveMovementState]]));
}
