import { describe, expect, it } from "vitest";
import { normalizeCoachMovementId } from "@/lib/supabase/repositories/coach-state-reader";

describe("normalizeCoachMovementId", () => {
  it("keeps canonical movement ids unchanged", () => {
    expect(normalizeCoachMovementId("first-step-acceleration")).toBe(
      "first-step-acceleration"
    );
  });

  it("maps legacy smoke movement ids to canonical values", () => {
    expect(normalizeCoachMovementId("smoke-first-step")).toBe(
      "first-step-acceleration"
    );
  });

  it("uses keyword heuristics for legacy labels", () => {
    expect(normalizeCoachMovementId("Sprint Drill Legacy")).toBe(
      "sprint-mechanics"
    );
    expect(normalizeCoachMovementId("old jump movement")).toBe(
      "basic-jump-takeoff"
    );
    expect(normalizeCoachMovementId("Landing Pattern")).toBe(
      "landing-mechanics"
    );
  });

  it("falls back safely for unknown values", () => {
    expect(normalizeCoachMovementId("something-unknown")).toBe(
      "first-step-acceleration"
    );
    expect(normalizeCoachMovementId(null)).toBe("first-step-acceleration");
  });
});
