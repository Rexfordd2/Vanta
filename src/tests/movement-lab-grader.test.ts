/**
 * Movement Lab general grader on synthetic clips. These check the logic:
 * repeats are counted, steady reps score high on rhythm, holds and jumps are
 * read, uneven sides cost balance, and a clip the camera can't follow is not
 * graded rather than guessed.
 */
import { describe, expect, it } from "vitest";
import { FREESTYLE, getIdea, MOVEMENT_IDEAS, ideaSports, ideasForSport, surpriseIdea } from "@/lib/movement-lab/challenges";
import { gradeLetter, gradeMovement, tierFor } from "@/lib/movement-lab/general-grader";
import { SIZE, alternating, hold, jump, makeClip, squats } from "@/tests/fixtures/movement-lab-fixture";

const idea = (id: string) => {
  const found = getIdea(id);
  if (!found) throw new Error(`missing idea ${id}`);
  return found;
};

describe("ideas deck", () => {
  it("has unique ids, a how-to and at least one weighted measure for every idea", () => {
    const ids = MOVEMENT_IDEAS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const i of [FREESTYLE, ...MOVEMENT_IDEAS]) {
      expect(i.howTo.length).toBeGreaterThan(10);
      expect(Object.values(i.weights).some((w) => (w ?? 0) > 0)).toBe(true);
    }
  });

  it("filters by sport and always offers Any first", () => {
    expect(ideaSports()[0]).toBe("Any");
    expect(ideasForSport("Boxing").map((i) => i.id)).toContain("shadow-boxing");
    expect(ideasForSport("Boxing").every((i) => i.sports.includes("Boxing"))).toBe(true);
    expect(ideasForSport("Any")).toHaveLength(MOVEMENT_IDEAS.length);
  });

  it("surprise skips the idea just shown", () => {
    const first = MOVEMENT_IDEAS[0]!;
    expect(surpriseIdea(first.id, () => 0).id).not.toBe(first.id);
  });
});

describe("grade bands", () => {
  it("maps scores to letters and tiers", () => {
    expect([gradeLetter(95), gradeLetter(85), gradeLetter(72), gradeLetter(60), gradeLetter(10)]).toEqual(["S", "A", "B", "C", "D"]);
    expect([tierFor(95), tierFor(85), tierFor(72), tierFor(60), tierFor(10)]).toEqual(["Elite", "Gold", "Silver", "Bronze", "Rookie"]);
  });
});

describe("general grader", () => {
  it("counts steady squats and scores their rhythm high", () => {
    const result = gradeMovement({ idea: idea("bodyweight-squat"), frames: squats(15, 1.5), videoSize: SIZE });
    expect(result.graded).toBe(true);
    expect(result.reps).toBeGreaterThanOrEqual(9);
    expect(result.reps).toBeLessThanOrEqual(10);
    const rhythm = result.measures.find((m) => m.id === "rhythm")!;
    expect(rhythm.score).toBeGreaterThanOrEqual(80);
    expect(result.driverLabel).toMatch(/knee/i);
    expect(result.score).not.toBeNull();
    expect(result.grade).not.toBeNull();
    expect(result.strength).not.toBeNull();
  });

  it("scores uneven rhythm lower than even rhythm", () => {
    const uneven = makeClip(15, (t) => {
      // Reps alternate between quick and slow.
      const period = Math.floor(t / 2) % 2 === 0 ? 1 : 2.4;
      const d = 0.15 * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / period));
      return { leftKnee: d, rightKnee: d };
    });
    const even = gradeMovement({ idea: idea("bodyweight-squat"), frames: squats(15, 1.5), videoSize: SIZE });
    const bumpy = gradeMovement({ idea: idea("bodyweight-squat"), frames: uneven, videoSize: SIZE });
    const r = (res: typeof even) => res.measures.find((m) => m.id === "rhythm")?.score ?? 0;
    expect(r(bumpy)).toBeLessThan(r(even));
  });

  it("adds both legs' reps when the sides take turns", () => {
    const result = gradeMovement({ idea: idea("high-knees"), frames: alternating(10, 1), videoSize: SIZE });
    expect(result.graded).toBe(true);
    expect(result.reps).toBeGreaterThanOrEqual(17);
  });

  it("costs balance when one side moves much less", () => {
    const lopsided = makeClip(12, (t) => {
      const phase = (2 * Math.PI * t) / 1.2;
      return { leftKnee: 0.15 * (0.5 - 0.5 * Math.cos(phase)), rightKnee: 0.04 * (0.5 + 0.5 * Math.cos(phase)) };
    });
    const even = gradeMovement({ idea: idea("lunge-walk"), frames: alternating(12, 1.2), videoSize: SIZE });
    const uneven = gradeMovement({ idea: idea("lunge-walk"), frames: lopsided, videoSize: SIZE });
    const s = (res: typeof even) => res.measures.find((m) => m.id === "symmetry")?.score ?? 0;
    expect(s(even)).toBeGreaterThan(90);
    expect(s(uneven)).toBeLessThan(s(even));
  });

  it("reads a still hold in seconds", () => {
    const result = gradeMovement({ idea: idea("single-leg-balance"), frames: hold(15), videoSize: SIZE });
    expect(result.graded).toBe(true);
    const still = result.measures.find((m) => m.id === "stillness")!;
    expect(still.value).toBeGreaterThan(14);
    expect(still.score).toBeGreaterThan(65);
  });

  it("reads how high the hips rose in a jump", () => {
    const result = gradeMovement({ idea: idea("vertical-hop"), frames: jump(4), videoSize: SIZE });
    expect(result.graded).toBe(true);
    const lift = result.measures.find((m) => m.id === "lift")!;
    // 0.15 of the frame against a 650 px shoulder-to-ankle body length.
    expect(lift.value).toBeGreaterThanOrEqual(21);
    expect(lift.value).toBeLessThanOrEqual(25);
  });

  it("does not grade a clip where the body is out of view half the time", () => {
    const patchy = makeClip(10, (t) => (Math.floor(t * 2) % 2 === 0 ? {} : null));
    const result = gradeMovement({ idea: FREESTYLE, frames: patchy, videoSize: SIZE });
    expect(result.graded).toBe(false);
    expect(result.score).toBeNull();
    expect(result.reason).toMatch(/out of view/);
  });

  it("does not grade a clip that is too short", () => {
    const result = gradeMovement({ idea: FREESTYLE, frames: squats(0.5, 1.5), videoSize: SIZE });
    expect(result.graded).toBe(false);
    expect(result.reason).toMatch(/too short/);
  });

  it("leaves out a measure it can't read and says why, instead of scoring it zero", () => {
    const result = gradeMovement({ idea: idea("bodyweight-squat"), frames: squats(3, 1.5), videoSize: SIZE });
    const rhythm = result.measures.find((m) => m.id === "rhythm")!;
    expect(rhythm.score).toBeNull();
    expect(rhythm.reason).toMatch(/four repeats/);
    expect(result.graded).toBe(true);
  });

  it("grades freestyle on its default mix", () => {
    const result = gradeMovement({ idea: FREESTYLE, frames: squats(10, 1.25), videoSize: SIZE });
    expect(result.graded).toBe(true);
    expect(result.measures.map((m) => m.id).sort()).toEqual(["range", "rhythm", "speed", "symmetry"]);
  });
});
