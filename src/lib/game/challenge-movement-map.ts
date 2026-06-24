import type { MovementId } from "@/types/movements";

/**
 * Maps challenge exercise types to Phase 1 scoring movement profiles.
 * These are interim scoring proxies until dedicated exercise profiles ship;
 * capture tags use {@link captureMovementTokenForExerciseType} instead.
 */
export const EXERCISE_TYPE_TO_MOVEMENT: Record<string, MovementId> = {
  squat: "landing-mechanics",
  push_up: "landing-mechanics",
  lunge: "sprint-mechanics",
  jump: "basic-jump-takeoff",
  custom_combo: "first-step-acceleration",
  sprint: "first-step-acceleration",
  carry: "landing-mechanics",
  loaded_carry: "landing-mechanics",
  agility: "sprint-mechanics",
  strength_endurance: "landing-mechanics",
  deceleration: "landing-mechanics",
};

/** Semantic movement token embedded in capture tags (max 12 chars). */
export const EXERCISE_TYPE_CAPTURE_MOVEMENT_TOKEN: Record<string, string> = {
  squat: "SQUATTEMPO",
  push_up: "PUSHUP",
  lunge: "LUNGE",
  jump: "JUMPTAKEOFF",
  custom_combo: "WARMUPCOMBO",
  sprint: "FIRSTSTEPACC",
  carry: "CARRY",
  loaded_carry: "LOADEDCARRY",
  agility: "AGILITY",
  strength_endurance: "STRENGTHEND",
  deceleration: "DECELERATION",
};

export function movementIdForExerciseType(exerciseType: string): MovementId {
  return EXERCISE_TYPE_TO_MOVEMENT[exerciseType] ?? "first-step-acceleration";
}

export function captureMovementTokenForExerciseType(exerciseType: string): string {
  return (
    EXERCISE_TYPE_CAPTURE_MOVEMENT_TOKEN[exerciseType] ??
    (exerciseType.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12).toUpperCase() || "MOVEMENT")
  );
}
