import { describe, expect, it } from "vitest";
import { isStoredConfidenceSummaryComplete } from "@/lib/confidence-summary";

describe("isStoredConfidenceSummaryComplete", () => {
  it("returns false for null, non-objects, and empty objects", () => {
    expect(isStoredConfidenceSummaryComplete(null)).toBe(false);
    expect(isStoredConfidenceSummaryComplete(undefined)).toBe(false);
    expect(isStoredConfidenceSummaryComplete("high")).toBe(false);
    expect(isStoredConfidenceSummaryComplete({})).toBe(false);
  });

  it("returns false when level or score is missing or invalid", () => {
    expect(isStoredConfidenceSummaryComplete({ level: "high" })).toBe(false);
    expect(isStoredConfidenceSummaryComplete({ score: 80 })).toBe(false);
    expect(
      isStoredConfidenceSummaryComplete({ level: "high", score: Number.NaN })
    ).toBe(false);
    expect(
      isStoredConfidenceSummaryComplete({ level: "extreme", score: 80 })
    ).toBe(false);
  });

  it("returns true for a complete stored summary", () => {
    expect(
      isStoredConfidenceSummaryComplete({
        level: "medium",
        score: 62,
        requiresReview: false,
        reasons: [],
      })
    ).toBe(true);
  });
});
