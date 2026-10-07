import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const helperSource = readFileSync(
  new URL("../lib/rep-analysis/run-analysis-for-capture.ts", import.meta.url),
  "utf8"
);
const analyzeRouteSource = readFileSync(
  new URL("../app/api/analyze/route.ts", import.meta.url),
  "utf8"
);

describe("scoring model persistence contract", () => {
  it("does not persist in-memory registry keys from the shared analysis path", () => {
    expect(helperSource).toContain("scoringModelId: null");
    expect(helperSource).not.toContain('getScoringModel(movementId)');
  });

  it("accepts only UUID database identifiers at the API boundary", () => {
    expect(analyzeRouteSource).toContain(
      '.uuid("scoringModelId must be a UUID")'
    );
    expect(analyzeRouteSource).toContain(
      "const resolvedScoringModelId = body.scoringModelId ?? null"
    );
    expect(analyzeRouteSource).not.toContain(
      "getScoringModel(ownedCapture.movement_id).id"
    );
  });
});
