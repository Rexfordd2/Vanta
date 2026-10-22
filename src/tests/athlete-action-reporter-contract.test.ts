import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const helperSource = readFileSync(
  new URL("../lib/rep-analysis/run-analysis-for-capture.ts", import.meta.url),
  "utf8"
);
const actionsSource = readFileSync(
  new URL("../app/app/actions.ts", import.meta.url),
  "utf8"
);

describe("athlete analysis reporting contract", () => {
  it("reports only after the shared analysis helper persists its result", () => {
    const persistedAt = helperSource.indexOf("writeRepAnalysis(writer, payload)");
    const reportedAt = helperSource.indexOf(
      "reportPersistedVantaAssessment(assessment",
      persistedAt
    );
    expect(persistedAt).toBeGreaterThanOrEqual(0);
    expect(reportedAt).toBeGreaterThan(persistedAt);
    expect(helperSource).toContain("sourceAthleteId: userId");
    expect(helperSource).toContain("sourceRecordId: written.analysis.id");
    expect(helperSource).toContain("readHouzeEnrollmentStatus");
    expect(helperSource.indexOf("rememberConsentedVantaDelivery(", reportedAt)).toBeGreaterThan(reportedAt);
  });

  it("gates the operator canary to the configured source UUID", () => {
    const start = actionsSource.indexOf(
      "export async function runAthleteHouzeSyntheticCanaryAction"
    );
    const end = actionsSource.indexOf("export async function submitRepAction", start);
    const canaryAction = actionsSource.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(canaryAction).toContain("loadAthleteHouzeReporterConfig()");
    expect(canaryAction).toContain("user.id !== config.canarySourceAthleteId");
    expect(canaryAction).toContain("synthetic_test_data: true");
    expect(canaryAction).toContain("runAnalysisForCaptureId");
    expect(canaryAction).toContain("requireAthleteHouzeDelivery: true");
  });

  it("has no Houze sender outside the canary-gated reporter", () => {
    expect(actionsSource).not.toContain("athlete-houze-bridge");
    expect(actionsSource).not.toContain("reportVantaEventToAthleteHouze");
    expect(
      existsSync(new URL("../lib/athlete-houze-bridge/report-to-houze.ts", import.meta.url))
    ).toBe(false);
  });
});
