import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const actionsSource = readFileSync(
  new URL("../app/app/actions.ts", import.meta.url),
  "utf8"
);
const analyzeRouteSource = readFileSync(
  new URL("../app/api/analyze/route.ts", import.meta.url),
  "utf8"
);

describe("scoring model persistence contract", () => {
  it("does not persist in-memory registry keys from the authenticated action path", () => {
    const start = actionsSource.indexOf("async function runAnalysisForCaptureId");
    const end = actionsSource.indexOf(
      "export async function runAthleteHouzeSyntheticCanaryAction",
      start
    );
    const sharedAnalysisPath = actionsSource.slice(start, end);

    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(sharedAnalysisPath).toContain("scoringModelId: null");
    expect(sharedAnalysisPath).not.toContain("scoringModelId: scoringModel.id");
  });

  it("accepts only UUID database identifiers at the API boundary", () => {
    expect(analyzeRouteSource).toContain(
      '.uuid("scoringModelId must be a UUID")'
    );
    expect(analyzeRouteSource).toContain(
      "const resolvedScoringModelId = body.scoringModelId ?? null"
    );
    expect(analyzeRouteSource).not.toContain(
      "getScoringModel(body.movementId).id"
    );
  });
});
