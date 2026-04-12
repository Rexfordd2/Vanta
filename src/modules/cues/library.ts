import type { CueDefinition, RecommendedCue } from "@/types/cues";
import type { MovementId } from "@/types/movements";
import type { DetectedFault } from "@/types/faults";
import {
  BASIC_JUMP_TAKEOFF_CUES,
  FIRST_STEP_ACCELERATION_CUES,
  LANDING_MECHANICS_CUES,
  SPRINT_MECHANICS_CUES,
} from "@/modules/movements";

/**
 * Cue library — athlete-facing corrections mapped to fault IDs.
 * Each cue must be short, direct, and immediately actionable.
 * Max ~8 words for the athleteCue field.
 */
export const CUE_LIBRARY: Record<MovementId, CueDefinition[]> = {
  "first-step-acceleration": FIRST_STEP_ACCELERATION_CUES,
  "sprint-mechanics": SPRINT_MECHANICS_CUES,
  "basic-jump-takeoff": BASIC_JUMP_TAKEOFF_CUES,
  "landing-mechanics": LANDING_MECHANICS_CUES,
};

export function getCuesForFault(
  movementId: MovementId,
  faultId: string
): CueDefinition[] {
  return (CUE_LIBRARY[movementId] ?? [])
    .filter((c) => c.faultId === faultId)
    .sort((a, b) => a.priority - b.priority);
}

export function getPrimaryCueForFault(
  movementId: MovementId,
  faultId: string
): CueDefinition | undefined {
  return getCuesForFault(movementId, faultId)[0];
}

export function buildRecommendedCues(
  movementId: MovementId,
  detectedFaults: DetectedFault[]
): RecommendedCue[] {
  return detectedFaults
    .flatMap((fault) =>
      getCuesForFault(movementId, fault.faultId).map((cue) => ({
        cueId: cue.id,
        movementId,
        faultId: cue.faultId,
        athleteCue: cue.athleteCue,
        shortCue: cue.shortCue,
        detailedCue: cue.detailedCue,
        coachNote: cue.coachNote,
        priority: cue.priority,
        reason: `Addresses ${fault.name.toLowerCase()}.`,
      }))
    )
    .sort((left, right) => left.priority - right.priority);
}

export function selectPrimaryCue(
  recommendedCues: RecommendedCue[],
  primaryFault?: DetectedFault | null
): RecommendedCue | null {
  if (recommendedCues.length === 0) {
    return null;
  }

  const ranked = primaryFault
    ? recommendedCues.filter((cue) => cue.faultId === primaryFault.faultId)
    : recommendedCues;

  return [...(ranked.length > 0 ? ranked : recommendedCues)].sort(
    (left, right) => left.priority - right.priority
  )[0];
}
