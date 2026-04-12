import { z } from "zod";
import type { MovementId } from "./movements";

/** Severity levels for a detected fault */
export type FaultSeverity = "critical" | "major" | "minor";

/**
 * A biomechanical fault definition.
 * Faults are movement-specific — a fault ID is only valid within its movement context.
 */
export interface FaultDefinition {
  id: string;
  movementId: MovementId;
  name: string;
  description: string;
  /** Athlete-facing explanation of what this fault means */
  athleteExplanation?: string;
  /** Coach-facing explanation of what to look for biomechanically */
  coachExplanation?: string;
  severity: FaultSeverity;
  /** Scored metric this fault belongs to */
  metricId: string;
  /** Related metrics this fault commonly affects */
  linkedMetrics?: string[];
  /** Score range at which this fault is typically detected */
  typicalScoreRange: [number, number];
}

/** A fault detected in an actual rep analysis */
export interface DetectedFault {
  faultId: string;
  movementId: MovementId;
  name: string;
  severity: FaultSeverity;
  metricId: string;
  /** How much this fault likely pulled the score down (0–100) */
  impactScore: number;
  /** Confidence that this fault is present (0–100) */
  confidenceScore: number;
  /** Human-readable description of what was seen in this specific rep */
  observation?: string;
}

export const FaultSeveritySchema = z.enum(["critical", "major", "minor"]);

export type FaultId = string;
