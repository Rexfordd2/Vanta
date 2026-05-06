export const MVP_EXERCISE_OPTIONS = [
  "squat",
  "deadlift",
  "bench_press",
  "push_up",
  "lunge",
  "jump",
  "sprint",
  "shoulder_press",
  "row",
  "custom_other",
] as const;

export type ExerciseTypeId = (typeof MVP_EXERCISE_OPTIONS)[number];

export const EXERCISE_LABELS: Record<ExerciseTypeId, string> = {
  squat: "Squat",
  deadlift: "Deadlift",
  bench_press: "Bench Press",
  push_up: "Push-Up",
  lunge: "Lunge",
  jump: "Jump",
  sprint: "Sprint",
  shoulder_press: "Shoulder Press",
  row: "Row",
  custom_other: "Custom / Other",
};

export function movementToDefaultExercise(movementId: string): ExerciseTypeId {
  if (movementId.includes("sprint")) return "sprint";
  if (movementId.includes("jump") || movementId.includes("landing")) return "jump";
  if (movementId.includes("first-step")) return "sprint";
  return "custom_other";
}

export function normalizeExerciseType(
  value: unknown,
  fallbackMovementId?: string
): ExerciseTypeId {
  if (typeof value === "string" && (MVP_EXERCISE_OPTIONS as readonly string[]).includes(value)) {
    return value as ExerciseTypeId;
  }
  return movementToDefaultExercise(fallbackMovementId ?? "");
}
