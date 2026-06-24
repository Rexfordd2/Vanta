import type { MovementId } from "@/types/movements";

/**
 * Maps challenge exercise types to Phase 1 scoring movement profiles.
 * Each exercise type must map to exactly one registered movement ID so
 * capture tags, manifests, and graders stay aligned.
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

export function movementIdForExerciseType(exerciseType: string): MovementId {
  return EXERCISE_TYPE_TO_MOVEMENT[exerciseType] ?? "first-step-acceleration";
}
