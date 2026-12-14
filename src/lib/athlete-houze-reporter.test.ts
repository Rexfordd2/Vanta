import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  buildVantaAssessmentReport,
  loadAthleteHouzeReporterConfig,
  reportVantaAssessmentToAthleteHouze,
  sendAthleteHouzeReport,
} from "./athlete-houze-reporter";

const assessment = {
  sourceRecordId: "00000000-0000-4000-8000-000000000101",
  repCaptureId: "00000000-0000-4000-8000-000000000102",
  sourceAthleteId: "00000000-0000-4000-8000-000000000103",
  externalAthleteId: "vanta-canary-0001",
  occurredAt: "2026-08-09T20:00:00.000Z",
  movementId: "flying-10",
  totalScore: 82,
  confidenceScore: 91,
  analysisStatus: "completed",
  manualReviewRequired: false,
  environment: "production" as const,
};

describe("Athlete Houze Vanta reporter", () => {
  it("fails closed unless an explicit reporting mode is configured", () => {
    expect(loadAthleteHouzeReporterConfig({})).toBeNull();
    expect(
      loadAthleteHouzeReporterConfig({
        ATHLETE_HOUZE_REPORT_URL: "https://example.test/api/app-reports",
        ATHLETE_HOUZE_REPORT_HMAC_SECRET: "test-secret",
      }),
    ).toBeNull();
    expect(
      loadAthleteHouzeReporterConfig({
        ATHLETE_HOUZE_REPORT_URL: "https://example.test/api/app-reports",
        ATHLETE_HOUZE_REPORT_HMAC_SECRET: "test-secret",
        ATHLETE_HOUZE_REPORTING_MODE: "canary",
        ATHLETE_HOUZE_REPORT_CANARY_EXTERNAL_ID: "vanta-canary-0001",
      }),
    ).toBeNull();
  });

  it("builds deterministic, privacy-minimized assessment evidence", () => {
    const first = buildVantaAssessmentReport(assessment);
    const second = buildVantaAssessmentReport(assessment);
    expect(first.eventId).toBe(second.eventId);
    expect(first.idempotencyKey).toBe(second.idempotencyKey);
    expect(first.sourceSystem).toBe("vanta");
    expect(first.evidencePayload.attributes?.synthetic_test_data).toBe(true);
    expect(JSON.stringify(first)).not.toContain("email");
    expect(JSON.stringify(first)).not.toContain("phone");
    expect(JSON.stringify(first)).not.toContain("school");
  });

  it("does not deliver in canary mode for a different athlete", async () => {
    const prior = { ...process.env };
    process.env.ATHLETE_HOUZE_REPORT_URL =
      "https://example.test/api/app-reports";
    process.env.ATHLETE_HOUZE_REPORT_HMAC_SECRET = "test-secret";
    process.env.ATHLETE_HOUZE_REPORTING_MODE = "canary";
    process.env.ATHLETE_HOUZE_REPORT_CANARY_EXTERNAL_ID =
      "vanta-canary-0001";
    process.env.ATHLETE_HOUZE_REPORT_CANARY_SOURCE_ATHLETE_ID =
      assessment.sourceAthleteId;
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    try {
      const { externalAthleteId: _externalAthleteId, ...sourceAssessment } =
        assessment;
      const result = await reportVantaAssessmentToAthleteHouze({
        ...sourceAssessment,
        sourceAthleteId: "00000000-0000-4000-8000-000000000999",
      });
      expect(result).toEqual({
        ok: false,
        skipped: true,
        reason: "not_synthetic_canary",
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
      process.env = prior;
    }
  });

  it("signs the exact body and retries temporary failures", async () => {
    const secret = "test-secret-do-not-use-in-production";
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockResolvedValueOnce(
        new Response('{"accepted":true}', { status: 202 }),
      );
    const report = { eventId: "event-0001" };
    const result = await sendAthleteHouzeReport(report, {
      endpoint: "https://example.test/api/app-reports",
      hmacSecret: secret,
      mode: "canary",
      canaryExternalAthleteId: "vanta-canary-0001",
      canarySourceAthleteId: assessment.sourceAthleteId,
      maxAttempts: 2,
      fetchImpl,
    });

    expect(result).toMatchObject({ ok: true, status: 202, attempts: 2 });
    const [, request] = fetchImpl.mock.calls[1];
    const timestamp = request.headers["x-ah-timestamp"];
    const expected = createHmac("sha256", secret)
      .update(`${timestamp}.`)
      .update(JSON.stringify(report))
      .digest("hex");
    expect(request.headers["x-ah-signature"]).toBe(`sha256=${expected}`);
  });

  it("reports a linked real athlete without the synthetic marker", async () => {
    const prior = { ...process.env };
    process.env.ATHLETE_HOUZE_REPORT_URL = "https://example.test/api/app-reports";
    process.env.ATHLETE_HOUZE_REPORT_HMAC_SECRET = "test-secret";
    process.env.ATHLETE_HOUZE_REPORTING_MODE = "linked";
    delete process.env.ATHLETE_HOUZE_REPORT_CANARY_EXTERNAL_ID;
    delete process.env.ATHLETE_HOUZE_REPORT_CANARY_SOURCE_ATHLETE_ID;
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response('{"status":"accepted"}', { status: 201 }));
    const realAthlete = "00000000-0000-4000-8000-000000000555";
    const isLinked = vi.fn(async (id: string) => id === realAthlete);

    try {
      const { externalAthleteId: _externalAthleteId, ...sourceAssessment } =
        assessment;
      const result = await reportVantaAssessmentToAthleteHouze(
        { ...sourceAssessment, sourceAthleteId: realAthlete },
        { isLinked },
      );
      expect(result).toMatchObject({ ok: true, status: 201 });
      expect(isLinked).toHaveBeenCalledWith(realAthlete);
      const [, request] = fetchSpy.mock.calls[0]!;
      const body = JSON.parse(String((request as RequestInit).body));
      expect(body.externalAthleteId).toBe(realAthlete);
      expect(body.evidencePayload.attributes).toBeUndefined();
      expect(JSON.stringify(body)).not.toContain("synthetic_test_data");
    } finally {
      fetchSpy.mockRestore();
      process.env = prior;
    }
  });

  it("does not report an athlete who has not linked, or when the lookup fails", async () => {
    const prior = { ...process.env };
    process.env.ATHLETE_HOUZE_REPORT_URL = "https://example.test/api/app-reports";
    process.env.ATHLETE_HOUZE_REPORT_HMAC_SECRET = "test-secret";
    process.env.ATHLETE_HOUZE_REPORTING_MODE = "linked";
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const { externalAthleteId: _externalAthleteId, ...sourceAssessment } =
        assessment;
      await expect(
        reportVantaAssessmentToAthleteHouze(sourceAssessment, {
          isLinked: async () => false,
        }),
      ).resolves.toEqual({ ok: false, skipped: true, reason: "not_linked" });
      await expect(
        reportVantaAssessmentToAthleteHouze(sourceAssessment, {
          isLinked: async () => {
            throw new Error("db down");
          },
        }),
      ).resolves.toEqual({ ok: false, skipped: true, reason: "not_linked" });
      await expect(
        reportVantaAssessmentToAthleteHouze(sourceAssessment),
      ).resolves.toEqual({ ok: false, skipped: true, reason: "not_linked" });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
      process.env = prior;
    }
  });

  it("never reports real athletes in canary mode, even if linked", async () => {
    const prior = { ...process.env };
    process.env.ATHLETE_HOUZE_REPORT_URL = "https://example.test/api/app-reports";
    process.env.ATHLETE_HOUZE_REPORT_HMAC_SECRET = "test-secret";
    process.env.ATHLETE_HOUZE_REPORTING_MODE = "canary";
    process.env.ATHLETE_HOUZE_REPORT_CANARY_EXTERNAL_ID = "vanta-canary-0001";
    process.env.ATHLETE_HOUZE_REPORT_CANARY_SOURCE_ATHLETE_ID =
      assessment.sourceAthleteId;
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const { externalAthleteId: _externalAthleteId, ...sourceAssessment } =
        assessment;
      const result = await reportVantaAssessmentToAthleteHouze(
        { ...sourceAssessment, sourceAthleteId: "00000000-0000-4000-8000-000000000556" },
        { isLinked: async () => true },
      );
      expect(result).toEqual({ ok: false, skipped: true, reason: "not_synthetic_canary" });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
      process.env = prior;
    }
  });

  it("loads linked mode without canary ids", () => {
    expect(
      loadAthleteHouzeReporterConfig({
        ATHLETE_HOUZE_REPORT_URL: "https://example.test/api/app-reports",
        ATHLETE_HOUZE_REPORT_HMAC_SECRET: "test-secret",
        ATHLETE_HOUZE_REPORTING_MODE: "linked",
      }),
    ).toMatchObject({ mode: "linked" });
    expect(
      loadAthleteHouzeReporterConfig({
        ATHLETE_HOUZE_REPORT_URL: "https://example.test/api/app-reports",
        ATHLETE_HOUZE_REPORT_HMAC_SECRET: "test-secret",
        ATHLETE_HOUZE_REPORTING_MODE: "production",
      }),
    ).toBeNull();
  });
});
