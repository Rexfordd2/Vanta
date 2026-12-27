import { describe, expect, it } from "vitest";
import {
  createLiveMovementReader,
  laneFromKeys,
  readBody,
  type PoseLandmarkLike,
} from "@/lib/capture/live-movement";

/** Builds a 33-point pose with shoulders and hips placed (in camera x, not mirrored). */
function pose(input: {
  cx?: number;
  shoulderY?: number;
  hipY?: number;
  width?: number;
  visibility?: number;
}): PoseLandmarkLike[] {
  const cx = input.cx ?? 0.5;
  const width = input.width ?? 0.2;
  const shoulderY = input.shoulderY ?? 0.35;
  const hipY = input.hipY ?? 0.6;
  const visibility = input.visibility ?? 0.95;
  const points: PoseLandmarkLike[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
  points[11] = { x: cx + width / 2, y: shoulderY, visibility };
  points[12] = { x: cx - width / 2, y: shoulderY, visibility };
  points[23] = { x: cx + width / 3, y: hipY, visibility };
  points[24] = { x: cx - width / 3, y: hipY, visibility };
  return points;
}

function calibrated(frames = 5) {
  const reader = createLiveMovementReader({ calibrationFrames: frames });
  for (let i = 0; i < frames; i += 1) reader.update(pose({}));
  return reader;
}

describe("readBody", () => {
  it("needs both shoulders and both hips in view", () => {
    expect(readBody(pose({ visibility: 0.3 }))).toBeNull();
    expect(readBody([])).toBeNull();
    expect(readBody(null)).toBeNull();
  });

  it("mirrors x so a move to the camera's left reads as the player's right", () => {
    const centre = readBody(pose({ cx: 0.5 }))!;
    const moved = readBody(pose({ cx: 0.4 }))!;
    expect(moved.sx).toBeGreaterThan(centre.sx);
    expect(centre.sw).toBeCloseTo(0.2, 5);
  });
});

describe("live movement reader", () => {
  it("waits for a still calibration before reading moves", () => {
    const reader = createLiveMovementReader({ calibrationFrames: 4 });
    expect(reader.update(pose({})).status).toBe("calibrating");
    reader.update(pose({}));
    reader.update(pose({}));
    const ready = reader.update(pose({}));
    expect(ready.status).toBe("ready");
    expect(reader.getBaseline()?.torso).toBeCloseTo(0.25, 5);
  });

  it("restarts calibration when the player moves during it", () => {
    const reader = createLiveMovementReader({ calibrationFrames: 4 });
    reader.update(pose({}));
    reader.update(pose({}));
    const moved = reader.update(pose({ cx: 0.3 }));
    expect(moved.status).toBe("calibrating");
    expect(moved.calibrationProgress).toBe(0);
  });

  it("reports no body or a partial body without losing calibration", () => {
    const reader = calibrated();
    expect(reader.update(null).status).toBe("no_body");
    expect(reader.update(pose({ visibility: 0.2 })).status).toBe("partial_body");
    expect(reader.update(pose({})).status).toBe("ready");
  });

  it("changes lanes on a clear lean and holds them in the buffer zone", () => {
    const reader = calibrated();
    // Shoulder width 0.2, so a lean of 0.1 is half a shoulder width.
    let state = reader.update(pose({ cx: 0.4 }));
    for (let i = 0; i < 6; i += 1) state = reader.update(pose({ cx: 0.4 }));
    expect(state.lane).toBe(1);
    // A third of a shoulder width sits between the enter and leave lines.
    for (let i = 0; i < 8; i += 1) state = reader.update(pose({ cx: 0.5 - 0.066 }));
    expect(state.lane).toBe(1);
    for (let i = 0; i < 8; i += 1) state = reader.update(pose({ cx: 0.5 }));
    expect(state.lane).toBe(0);
    for (let i = 0; i < 8; i += 1) state = reader.update(pose({ cx: 0.6 }));
    expect(state.lane).toBe(-1);
  });

  it("reads a jump when shoulders and hips rise together", () => {
    const reader = calibrated();
    let state = reader.update(pose({}));
    for (let i = 0; i < 6; i += 1) state = reader.update(pose({ shoulderY: 0.27, hipY: 0.52 }));
    expect(state.jump).toBe(true);
    expect(state.squat).toBe(false);
  });

  it("does not call a shoulder shrug a jump", () => {
    const reader = calibrated();
    let state = reader.update(pose({}));
    for (let i = 0; i < 6; i += 1) state = reader.update(pose({ shoulderY: 0.27, hipY: 0.6 }));
    expect(state.jump).toBe(false);
  });

  it("reads a squat when the shoulders drop", () => {
    const reader = calibrated();
    let state = reader.update(pose({}));
    for (let i = 0; i < 6; i += 1) state = reader.update(pose({ shoulderY: 0.46, hipY: 0.66 }));
    expect(state.squat).toBe(true);
  });

  it("asks for bigger moves on low sensitivity", () => {
    const low = createLiveMovementReader({ calibrationFrames: 3, sensitivity: "low" });
    const high = createLiveMovementReader({ calibrationFrames: 3, sensitivity: "high" });
    for (let i = 0; i < 3; i += 1) {
      low.update(pose({}));
      high.update(pose({}));
    }
    let lowState = low.getState();
    let highState = high.getState();
    for (let i = 0; i < 8; i += 1) {
      lowState = low.update(pose({ cx: 0.5 - 0.095 }));
      highState = high.update(pose({ cx: 0.5 - 0.095 }));
    }
    expect(highState.lane).toBe(1);
    expect(lowState.lane).toBe(0);
  });

  it("recalibrates on request", () => {
    const reader = calibrated();
    reader.recalibrate();
    expect(reader.getBaseline()).toBeNull();
    expect(reader.update(pose({})).status).toBe("calibrating");
  });
});

describe("laneFromKeys", () => {
  it("maps arrow keys to lanes", () => {
    expect(laneFromKeys({ left: true, right: false })).toBe(-1);
    expect(laneFromKeys({ left: false, right: true })).toBe(1);
    expect(laneFromKeys({ left: true, right: true })).toBe(0);
  });
});
