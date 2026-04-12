import { z } from "zod";
import { MovementIdSchema } from "./movements";
import type { MovementId } from "./movements";

/**
 * Vanta Trials — Skill Loop Types
 *
 * A Trial is NOT a game. It is a structured skill development loop:
 * coach assigns a target, athlete submits reps until threshold is met or session expires.
 */

export type MissionStatus =
  | "pending"
  | "in-progress"
  | "complete"
  | "expired";

export const MissionStatusSchema = z.enum([
  "pending",
  "in-progress",
  "complete",
  "expired",
]);

export type MissionType = "technique" | "threshold" | "review";

export interface Mission {
  id: string;
  movementId: MovementId;
  type: MissionType;
  title: string;
  description: string;
  targetScore: number;
  status: MissionStatus;
  assignedAt: string;
  expiresAt: string;
  completedAt?: string;
  completionRepId?: string;
  basedOnRepId?: string;
  primaryFaultId?: string;
  primaryCueId?: string;
}

export const MissionSchema = z.object({
  id: z.string().min(1),
  movementId: MovementIdSchema,
  type: z.enum(["technique", "threshold", "review"]),
  title: z.string().min(1),
  description: z.string().min(1),
  targetScore: z.number().min(0).max(100),
  status: MissionStatusSchema,
  assignedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
  completedAt: z.string().datetime().optional(),
  completionRepId: z.string().optional(),
  basedOnRepId: z.string().optional(),
  primaryFaultId: z.string().optional(),
  primaryCueId: z.string().optional(),
});

export interface Achievement {
  id: string;
  code: string;
  title: string;
  description: string;
  movementId?: MovementId;
  earnedAt?: string;
  unlocked: boolean;
}

export type TrialStatus = MissionStatus;
export const TrialStatusSchema = MissionStatusSchema;
export type Trial = Mission;
export const TrialSchema = MissionSchema;
