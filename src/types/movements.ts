import { z } from "zod";
import type { MetricDefinition } from "./scoring";
import { BASIC_JUMP_TAKEOFF_MOVEMENT_GOAL } from "@/modules/movements/basic-jump-takeoff";
import { FIRST_STEP_ACCELERATION_MOVEMENT_GOAL } from "@/modules/movements/first-step-acceleration";
import { LANDING_MECHANICS_MOVEMENT_GOAL } from "@/modules/movements/landing-mechanics";
import { SPRINT_MECHANICS_MOVEMENT_GOAL } from "@/modules/movements/sprint-mechanics";

/**
 * Phase 1 movement identifiers.
 * All movement IDs in the system must be drawn from this union.
 * Do NOT add new movements without updating the product constitution.
 */
export const MOVEMENT_IDS = [
  "first-step-acceleration",
  "sprint-mechanics",
  "basic-jump-takeoff",
  "landing-mechanics",
] as const;

export type MovementId = (typeof MOVEMENT_IDS)[number];

export const MovementIdSchema = z.enum(MOVEMENT_IDS);

/** Movement categories for grouping and filtering */
export type MovementCategory = "speed" | "power" | "stability" | "agility";

/** Full metadata for a registered movement */
export interface Movement {
  id: MovementId;
  name: string;
  category: MovementCategory[];
  description: string;
  /** Brief athlete-facing description of what is being measured */
  athletePrompt: string;
  /** Phase this movement was introduced */
  phase: 1 | 2 | 3;
  /** Whether this movement is active in the current build */
  active: boolean;
}

export interface MovementProfile {
  movementId: MovementId;
  name: string;
  description: string;
  scoringModelId: string;
  metricDefinitions: MetricDefinition[];
  outputMetricIds: string[];
}

/** Registry of all Phase 1 movements */
export const MOVEMENT_REGISTRY: Record<MovementId, Movement> = {
  "first-step-acceleration": {
    id: "first-step-acceleration",
    name: "First-Step Acceleration",
    category: ["speed", "power"],
    description: FIRST_STEP_ACCELERATION_MOVEMENT_GOAL,
    athletePrompt: "Stay low. Push out. Win the first step.",
    phase: 1,
    active: true,
  },
  "sprint-mechanics": {
    id: "sprint-mechanics",
    name: "Sprint Mechanics",
    category: ["speed"],
    description: SPRINT_MECHANICS_MOVEMENT_GOAL,
    athletePrompt: "Run tall. Strike under. Keep rhythm.",
    phase: 1,
    active: true,
  },
  "basic-jump-takeoff": {
    id: "basic-jump-takeoff",
    name: "Basic Jump Takeoff",
    category: ["power"],
    description: BASIC_JUMP_TAKEOFF_MOVEMENT_GOAL,
    athletePrompt: "Own the load. Sweep and punch. Finish tall.",
    phase: 1,
    active: true,
  },
  "landing-mechanics": {
    id: "landing-mechanics",
    name: "Landing Mechanics",
    category: ["power", "stability"],
    description: LANDING_MECHANICS_MOVEMENT_GOAL,
    athletePrompt: "Stick the landing. Absorb through your hips.",
    phase: 1,
    active: true,
  },
} as const;

export const ACTIVE_MOVEMENTS = Object.values(MOVEMENT_REGISTRY).filter(
  (m) => m.active
);
