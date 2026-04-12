import type { ConfidenceLevel } from "@/types/analysis";

const LEVELS = new Set<ConfidenceLevel>(["high", "medium", "low"]);

/**
 * True when `rep_analyses.confidence_summary` contains a persisted level and
 * numeric score we can trust for athlete UI.
 *
 * Empty objects, null, or partial legacy rows are treated as incomplete so we
 * never show the default reconstructor fallback ("medium" + score 0) as real
 * confidence data.
 */
export function isStoredConfidenceSummaryComplete(raw: unknown): boolean {
  if (raw == null || typeof raw !== "object") return false;
  const o = raw as Record<string, unknown>;
  if (typeof o.level !== "string" || !LEVELS.has(o.level as ConfidenceLevel)) {
    return false;
  }
  if (typeof o.score !== "number" || !Number.isFinite(o.score)) {
    return false;
  }
  return true;
}
