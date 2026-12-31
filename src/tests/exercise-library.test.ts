// @vitest-environment jsdom

/**
 * Exercise library and workout builder: the whole sheet is in the catalogue
 * with a camera grade for every exercise, the filters work, and the builder
 * keeps to the kit, the level, training order and one of each exercise.
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  EXERCISE_IDEA_PREFIX,
  allExercises,
  equipmentFor,
  exerciseIdea,
  filterExercises,
  getExercise,
  gradeHref,
} from "@/lib/exercise-library/catalog";
import {
  WORKOUTS_STORAGE_KEY,
  buildWorkout,
  hasKit,
  kitFrom,
  loadSavedWorkouts,
  restoreWorkout,
  saveWorkout,
  swapItem,
  type BuilderInput,
} from "@/lib/exercise-library/builder";
import { gradeMovement } from "@/lib/movement-lab/general-grader";
import { SIZE, hold, squats } from "@/tests/fixtures/movement-lab-fixture";

describe("exercise catalogue", () => {
  it("holds all 531 exercises from the sheet, with unique ids, in seven categories", () => {
    const all = allExercises();
    expect(all).toHaveLength(531);
    expect(new Set(all.map((e) => e.id)).size).toBe(531);
    const counts = Object.fromEntries(["speed", "agility", "power", "upper", "lower", "trunk", "mobility"].map((c) => [c, all.filter((e) => e.category === c).length]));
    expect(counts).toEqual({ speed: 40, agility: 39, power: 125, upper: 107, lower: 80, trunk: 54, mobility: 86 });
  });

  it("gives every exercise a lab idea the general grader can run, with a level, kit and intent", () => {
    for (const e of allExercises()) {
      expect(e.camera.idea.id).toBe(`${EXERCISE_IDEA_PREFIX}${e.id}`);
      expect(e.camera.idea.title).toBe(e.name);
      expect(e.camera.tip.length).toBeGreaterThan(10);
      expect([1, 2, 3]).toContain(e.level);
      expect(e.equipment.length).toBeGreaterThan(0);
      expect(e.intents.length).toBeGreaterThan(0);
      const weights = Object.values(e.camera.idea.weights).reduce<number>((a, b) => a + (b ?? 0), 0);
      expect(weights).toBeGreaterThan(0);
    }
  });

  it("grades a library exercise from a clip like any lab idea", () => {
    const squat = exerciseIdea("ex-lower-back-squat")!;
    expect(squat.kind).toBe("reps");
    const result = gradeMovement({ idea: squat, frames: squats(15, 1.5), videoSize: SIZE });
    expect(result.graded).toBe(true);
    const plank = exerciseIdea("ex-trunk-plank")!;
    expect(plank.kind).toBe("hold");
    expect(gradeMovement({ idea: plank, frames: hold(20), videoSize: SIZE }).graded).toBe(true);
  });

  it("is honest about what the camera sees: neck work and stretches are timed holds", () => {
    for (const id of ["mobility-neck-cars", "mobility-lateral-neck-stretch", "mobility-couch-stretch"]) {
      expect(getExercise(id)?.camera.fit).toBe("timer");
    }
    expect(getExercise("lower-back-squat")?.camera.fit).toBe("full");
  });

  it("reads level and kit from names", () => {
    expect(getExercise("lower-box-squat")?.level).toBe(1);
    expect(getExercise("lower-overhead-squat")?.level).toBe(3);
    expect(getExercise("lower-back-squat")?.equipment).toEqual(["barbell"]);
    expect(getExercise("trunk-plank")?.equipment).toEqual(["none"]);
    expect(equipmentFor("DB Neutral Press")).toEqual(expect.arrayContaining(["dumbbell", "bench"]));
    expect(equipmentFor("DB Floor Press")).not.toContain("bench");
  });

  it("links each exercise to the lab, and the lab id resolves back", () => {
    const e = getExercise("speed-2-point-start")!;
    expect(gradeHref(e)).toBe("/app/grade/movement-lab?idea=ex-speed-2-point-start");
    expect(exerciseIdea("ex-speed-2-point-start")?.title).toBe("2 Point Start");
    expect(exerciseIdea("speed-2-point-start")).toBeNull();
    expect(exerciseIdea("ex-nope")).toBeNull();
  });

  it("filters by words, category, level, intent and camera fit together", () => {
    const squats = filterExercises({ query: "split squat" });
    expect(squats.length).toBeGreaterThan(3);
    expect(squats.every((e) => /split/i.test(e.name) && /squat/i.test(e.name))).toBe(true);
    const hard = filterExercises({ category: "power", level: 3 });
    expect(hard.length).toBeGreaterThan(0);
    expect(hard.every((e) => e.category === "power" && e.level === 3)).toBe(true);
    const timed = filterExercises({ fit: "timer" });
    expect(timed.every((e) => e.category === "mobility")).toBe(true);
    expect(filterExercises({ intent: "explosive" }).every((e) => e.intents.includes("explosive"))).toBe(true);
    expect(filterExercises({ query: "zzzz" })).toEqual([]);
  });
});

const base: BuilderInput = { goal: "allround", level: 2, intent: "strength", minutes: 45, kit: [], seed: 7 };

describe("workout builder", () => {
  beforeEach(() => window.localStorage.clear());

  it("uses only bodyweight and a wall when no kit is picked", () => {
    const w = buildWorkout(base);
    const have = kitFrom([]);
    expect(w.items.length).toBeGreaterThan(0);
    for (const i of w.items) expect(i.exercise.equipment.every((k) => have.has(k))).toBe(true);
  });

  it("never goes above the chosen level", () => {
    for (const level of [1, 2] as const) {
      const w = buildWorkout({ ...base, level, kit: ["free", "barbell", "boxes", "bands", "pullup"] });
      expect(w.items.every((i) => i.exercise.level <= level)).toBe(true);
    }
  });

  it("lays the session out in training order with a warm-up and cool-down, and the right count for the time", () => {
    const order = ["warmup", "speed", "power", "strength", "trunk", "mobility", "cooldown"];
    for (const [minutes, mains] of [[20, 3], [30, 4], [45, 6], [60, 8]] as const) {
      const w = buildWorkout({ ...base, minutes, kit: ["free", "barbell", "boxes", "bands", "pullup", "medball"] });
      const idx = w.items.map((i) => order.indexOf(i.block));
      expect(idx).toEqual([...idx].sort((a, b) => a - b));
      expect(w.items[0]?.block).toBe("warmup");
      expect(w.items.at(-1)?.block).toBe("cooldown");
      expect(w.items.filter((i) => i.block !== "warmup" && i.block !== "cooldown")).toHaveLength(mains);
      expect(w.missing).toBe(0);
    }
  });

  it("puts each exercise in once", () => {
    for (let seed = 1; seed < 20; seed++) {
      const w = buildWorkout({ ...base, goal: "core", minutes: 60, seed });
      const names = w.items.map((i) => i.exercise.name.toLowerCase());
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it("builds speed sessions from sprint work and recovery from mobility only", () => {
    const speed = buildWorkout({ ...base, goal: "speed", intent: "explosive", minutes: 30 });
    expect(speed.items.filter((i) => i.block === "speed").every((i) => i.exercise.category === "speed")).toBe(true);
    expect(speed.items.some((i) => i.exercise.category === "speed")).toBe(true);
    const rest = buildWorkout({ ...base, goal: "strength", intent: "recovery" });
    expect(rest.items.every((i) => i.exercise.category === "mobility")).toBe(true);
  });

  it("is the same for the same seed, and a swap brings in a new exercise for the same slot", () => {
    const a = buildWorkout(base);
    const b = buildWorkout(base);
    expect(a.items.map((i) => i.exercise.id)).toEqual(b.items.map((i) => i.exercise.id));
    const idx = a.items.findIndex((i) => i.block === "strength");
    const swapped = swapItem(a, idx);
    expect(swapped.items[idx]!.exercise.id).not.toBe(a.items[idx]!.exercise.id);
    expect(swapped.items[idx]!.slot).toBe(a.items[idx]!.slot);
  });

  it("treats DB/BB names as needing either, and band or cable work as needing one", () => {
    const e = getExercise("lower-db-bb-iso-extreme-split-squat")!;
    expect(hasKit(e, kitFrom(["free"]))).toBe(true);
    expect(hasKit(e, kitFrom([]))).toBe(false);
    const pull = getExercise("upper-band-lat-pulldown")!;
    expect(hasKit(pull, kitFrom(["bands"]))).toBe(true);
  });

  it("saves to this browser and opens again", () => {
    const w = buildWorkout(base);
    saveWorkout(w, new Date("2026-12-30T12:00:00Z"));
    const saved = loadSavedWorkouts();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.title).toBe("All-round, strength, 45 min");
    expect(window.localStorage.getItem(WORKOUTS_STORAGE_KEY)).toContain(w.items[0]!.exercise.id);
    expect(restoreWorkout(saved[0]!).items.map((i) => i.exercise.id)).toEqual(w.items.map((i) => i.exercise.id));
  });
});
