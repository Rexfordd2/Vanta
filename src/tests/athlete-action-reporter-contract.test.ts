import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("athlete UI analysis reporting contract", () => {
  it("reports only after the shared analysis path persists its result", () => {
    const source = readFileSync(
      new URL("../app/app/actions.ts", import.meta.url),
      "utf8"
    );
    const start = source.indexOf("async function runAnalysisForCaptureId");
    const end = source.indexOf(
      "export async function submitRepAction",
      start
    );
    const sharedAnalysisPath = source.slice(start, end);

    const persistedAt = sharedAnalysisPath.indexOf(
      "writeRepAnalysis(supabase, payload)"
    );
    const reportedAt = sharedAnalysisPath.indexOf(
      "reportVantaAssessmentToAthleteHouze"
    );

    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(persistedAt).toBeGreaterThanOrEqual(0);
    expect(reportedAt).toBeGreaterThan(persistedAt);
    expect(sharedAnalysisPath).toContain("sourceAthleteId: userId");
    expect(sharedAnalysisPath).toContain("sourceRecordId: written.analysis.id");
  });
});
