import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const actionsSource = readFileSync(
  new URL("../app/app/actions.ts", import.meta.url),
  "utf8"
);

describe("athlete UI analysis reporting contract", () => {
  it("reports only after the shared analysis path persists its result", () => {
    const start = actionsSource.indexOf("async function runAnalysisForCaptureId");
    const end = actionsSource.indexOf(
      "export async function runAthleteHouzeSyntheticCanaryAction",
      start
    );
    const sharedAnalysisPath = actionsSource.slice(start, end);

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

  it("gates the operator canary to the configured source UUID", () => {
    const start = actionsSource.indexOf(
      "export async function runAthleteHouzeSyntheticCanaryAction"
    );
    const end = actionsSource.indexOf(
      "export async function submitRepAction",
      start
    );
    const canaryAction = actionsSource.slice(start, end);

    const configAt = canaryAction.indexOf("loadAthleteHouzeReporterConfig()");
    const identityGateAt = canaryAction.indexOf(
      "user.id !== config.canarySourceAthleteId"
    );
    const captureAt = canaryAction.indexOf(
      "synthetic_test_data: true"
    );
    const analysisAt = canaryAction.indexOf("runAnalysisForCaptureId");
    const requiredDeliveryAt = canaryAction.indexOf(
      "requireAthleteHouzeDelivery: true"
    );

    expect(configAt).toBeGreaterThanOrEqual(0);
    expect(identityGateAt).toBeGreaterThan(configAt);
    expect(captureAt).toBeGreaterThan(identityGateAt);
    expect(analysisAt).toBeGreaterThan(captureAt);
    expect(requiredDeliveryAt).toBeGreaterThan(analysisAt);
    expect(canaryAction).not.toContain('mode: "all"');
  });
});
