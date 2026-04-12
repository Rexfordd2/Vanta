import type { MovementId } from "./movements";
import type { FaultId } from "./faults";

/**
 * A coaching cue definition.
 * Cues are linked to faults. One fault may have multiple cues;
 * the system selects the single highest-priority cue per rep.
 */
export interface CueDefinition {
  id: string;
  movementId: MovementId;
  /** The fault this cue addresses */
  faultId: FaultId;
  /** Short, direct athlete-facing instruction — max ~8 words */
  athleteCue: string;
  /** Optional short variant for athlete UI surfaces */
  shortCue?: string;
  /** Optional expanded variant for athlete or coach drill cards */
  detailedCue?: string;
  /** Longer coach-facing explanation of the correction */
  coachNote: string;
  /** Priority — lower number = shown first when multiple cues apply */
  priority: number;
  /** Which session phase this cue is most useful in */
  phase: "setup" | "execution" | "landing" | "transition";
}

export interface RecommendedCue {
  cueId: string;
  movementId: MovementId;
  faultId: FaultId;
  athleteCue: string;
  shortCue?: string;
  detailedCue?: string;
  coachNote: string;
  priority: number;
  reason: string;
}

export type CueId = string;
