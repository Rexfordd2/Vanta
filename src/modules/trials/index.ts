import type { MovementId } from "@/types/movements";

export interface TrialDefinition {
  movementId: MovementId;
  title: string;
  summary: string;
  standard: string;
  sessionFocus: string;
}

export const TRIAL_DEFINITIONS: Record<MovementId, TrialDefinition> = {
  "first-step-acceleration": {
    movementId: "first-step-acceleration",
    title: "First-Step Trial",
    summary: "Projection, push angle, and first-step intent off the line.",
    standard: "A clean rep wins ground without rising out of the launch.",
    sessionFocus: "Attack one launch correction and prove it on the next rep.",
  },
  "sprint-mechanics": {
    movementId: "sprint-mechanics",
    title: "Sprint Mechanics Trial",
    summary: "Posture, strike position, and rhythm through the sprint cycle.",
    standard: "A clean rep stays tall, stacked, and sharp under the hips.",
    sessionFocus: "Lock one rhythm correction and carry it through the cycle.",
  },
  "basic-jump-takeoff": {
    movementId: "basic-jump-takeoff",
    title: "Jump Takeoff Trial",
    summary: "Load, arm timing, and vertical finish into takeoff.",
    standard: "A clean rep owns the dip, times the sweep, and finishes tall.",
    sessionFocus: "Tighten one takeoff leak and repeat it with force.",
  },
  "landing-mechanics": {
    movementId: "landing-mechanics",
    title: "Landing Control Trial",
    summary: "Absorption, knee line, and trunk control on the way down.",
    standard: "A clean rep absorbs force without collapse or drift.",
    sessionFocus: "Fix one landing leak and show control on the retry.",
  },
};

export function getTrialDefinition(movementId: MovementId): TrialDefinition {
  return TRIAL_DEFINITIONS[movementId];
}
