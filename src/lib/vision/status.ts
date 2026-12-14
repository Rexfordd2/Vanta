/**
 * Vanta Vision status language.
 *
 * Colour is never the only signal: every status carries a symbol and words, so the
 * meaning survives grayscale, colour-blindness and a muted export.
 * Green means a measured value sat inside the target range for this movement. It is
 * not a safety clearance. Red means an observed criterion sat outside its target. It
 * is not an injury finding.
 */

import type { CriterionResult } from "@/lib/scoring-v2/types";

export type VisionStatus = "within" | "attention" | "outside" | "unavailable";

export interface VisionStatusStyle {
  status: VisionStatus;
  /** Brand signal colours (tailwind `signal.*`, `vanta.smoke`). */
  color: string;
  symbol: string;
  label: string;
}

export const VISION_STATUS: Record<VisionStatus, VisionStatusStyle> = {
  within: { status: "within", color: "#2A9D8F", symbol: "✓", label: "Within target" },
  attention: { status: "attention", color: "#F4A261", symbol: "!", label: "Coaching attention" },
  outside: { status: "outside", color: "#E63946", symbol: "✕", label: "Outside target" },
  unavailable: { status: "unavailable", color: "#8A8A8A", symbol: "–", label: "Not measured" },
};

/** A difference from a Ghost reference that isn't a judgement either way. */
export const VISION_INFO = { color: "#457B9D", symbol: "◇", label: "Reference difference" } as const;

/** Ghost reference skeleton: brand signal blue, drawn translucent. */
export const GHOST_COLOR = "#7FB2D6";

/** Neutral colour for observed landmarks and lines that carry no judgement. */
export const VISION_NEUTRAL = "#E5E5E5";
/** Accent for timing, phase and path layers (brand signal blue). */
export const VISION_ACCENT = "#457B9D";

export const VISION_STATUS_NOTE =
  "Green means the measured value was inside this movement's target range. It isn't a safety clearance, and red isn't an injury finding.";

/**
 * A criterion's display status.
 * - unavailable: not measured, low confidence, or the input wasn't provided.
 * - attention: a value sat within the measurement's error band of the threshold, so the
 *   call could go either way; also any criterion the coaching picked as the correction
 *   while it was technically met.
 * - outside / within: met or not met with values clear of the error band.
 */
export function criterionStatus(c: Pick<CriterionResult, "status" | "withinErrorBand">, opts: { isPrimaryCorrection?: boolean } = {}): VisionStatus {
  if (c.status === "unavailable") return "unavailable";
  if (c.withinErrorBand) return "attention";
  if (c.status === "not_met") return "outside";
  return opts.isPrimaryCorrection ? "attention" : "within";
}

/** Text label that always accompanies a status colour. */
export function statusText(status: VisionStatus): string {
  const s = VISION_STATUS[status];
  return `${s.symbol} ${s.label}`;
}
