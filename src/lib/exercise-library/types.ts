import type { MovementIdea } from "@/lib/movement-lab/challenges";

export type ExerciseCategoryId = "speed" | "agility" | "power" | "upper" | "lower" | "trunk" | "mobility";

/** 1 = beginner, 2 = intermediate, 3 = advanced. A first estimate from the name and group. */
export type ExerciseLevel = 1 | 2 | 3;

/** What a session is for. One exercise can suit several. */
export type ExerciseIntent =
  | "warmup"
  | "technique"
  | "explosive"
  | "strength"
  | "muscle"
  | "conditioning"
  | "mobility";

/** Kit, grouped the way an athlete would answer "what do you have?" */
export type EquipmentId =
  | "none"
  | "band"
  | "dumbbell"
  | "kettlebell"
  | "medball"
  | "box"
  | "hurdle"
  | "barbell"
  | "bench"
  | "pullupbar"
  | "cable"
  | "sled"
  | "landmine"
  | "trapbar"
  | "swissball"
  | "plate"
  | "wall"
  | "partner"
  | "ball"
  | "strongman"
  | "other";

/**
 * How much of the exercise the phone camera can grade.
 * full: the movement itself is graded.
 * partial: part of it is graded (the body, not the ball or the bar; or the
 *   athlete leaves the frame); the tip says which part.
 * timer: only how long and how steadily a position is held.
 */
export type CameraFit = "full" | "partial" | "timer";

export interface ExerciseEntry {
  id: string;
  name: string;
  category: ExerciseCategoryId;
  group: string;
  subgroup: string | null;
  level: ExerciseLevel;
  equipment: readonly EquipmentId[];
  intents: readonly ExerciseIntent[];
  /** Lower body, upper body, or both: used to pick a matching warm-up. */
  region: "lower" | "upper" | "full";
  camera: {
    fit: CameraFit;
    /** One line on how to film it. */
    tip: string;
    /** The lab idea the general grader runs for this exercise. */
    idea: MovementIdea;
  };
}
