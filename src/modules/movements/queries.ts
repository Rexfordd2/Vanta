import type { MovementId, Movement } from "@/types/movements";
import { MOVEMENT_REGISTRY, ACTIVE_MOVEMENTS } from "./constants";

export function getMovementById(id: MovementId): Movement {
  const movement = MOVEMENT_REGISTRY[id];
  if (!movement) throw new Error(`Unknown movement ID: ${id}`);
  return movement;
}

export function getActiveMovements(): Movement[] {
  return ACTIVE_MOVEMENTS;
}

export function isValidMovementId(id: string): id is MovementId {
  return id in MOVEMENT_REGISTRY;
}
