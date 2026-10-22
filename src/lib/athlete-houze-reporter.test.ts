import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  buildVantaAssessmentReport,
  completeAthleteHouzeLink,
  loadAthleteHouzeLinkConfig,
  loadAthleteHouzeReporterConfig,
  reportConsentedVantaAssessment,
  reportPersistedVantaAssessment,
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
    expect(first.evidencePayload.attributes.synthetic_test_data).toBe(true);
    expect(JSON.stringify(first)).not.toContain("email");
    expect(JSON.stringify(first)).not.toContain("phone");
    expect(JSON.stringify(first)).not.toContain("school");
  });

  it("labels a report local when the caller omits the environment", () => {
    const { environment: _environment, ...unlabeled } = assessment;
    expect(buildVantaAssessmentReport(unlabeled).sourceEnvironment).toBe("local");
    expect(buildVantaAssessmentReport(assessment).sourceEnvironment).toBe(
      "production",
    );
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
    expect(request.signal).toBeInstanceOf(AbortSignal);
    expect(request.redirect).toBe("error");
  });

  it("redeems a pairing code once, signed, at the link route beside the report route", async () => {
    const secret = "test-secret-do-not-use-in-production";
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        new Response('{"status":"linked","reattachedCount":0}', { status: 200 }),
      );
    const result = await completeAthleteHouzeLink(
      {
        connectCode: " ahva-abcd-efgh ",
        vantaAthleteId: assessment.sourceAthleteId,
        athleteConsent: true,
      },
      { endpoint: "https://example.test/api/app-reports?x=1", hmacSecret: secret, fetchImpl },
    );

    expect(result).toEqual({ ok: true, status: 200, reattachedCount: 0 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, request] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://example.test/api/integrations/vanta/complete-link");
    expect(JSON.parse(request.body)).toEqual({
      connectCode: "AHVA-ABCD-EFGH",
      externalAthleteId: assessment.sourceAthleteId,
      athleteConsent: true,
      backfillConsented: false,
    });
    const expected = createHmac("sha256", secret)
      .update(`${request.headers["x-ah-timestamp"]}.`)
      .update(request.body)
      .digest("hex");
    expect(request.headers["x-ah-signature"]).toBe(`sha256=${expected}`);
    expect(request.signal).toBeInstanceOf(AbortSignal);
    expect(request.redirect).toBe("error");
    expect(request.headers["x-ah-source"]).toBe("vanta");
  });

  it("builds a consented assessment without the synthetic canary flag", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 201 }));
    const prior = { ...process.env };
    process.env.ATHLETE_HOUZE_REPORT_URL = "https://example.test/api/app-reports";
    process.env.ATHLETE_HOUZE_REPORT_HMAC_SECRET = "test-secret";
    delete process.env.ATHLETE_HOUZE_REPORTING_MODE;
    try {
      expect(loadAthleteHouzeLinkConfig()).toEqual({
        endpoint: "https://example.test/api/app-reports",
        hmacSecret: "test-secret",
      });
      const { externalAthleteId: _ignored, ...source } = assessment;
      const result = await reportConsentedVantaAssessment(
        {
          ...source,
          athleteConsent: true,
          environment: "production",
        },
        { fetchImpl },
      );
      expect(result).toMatchObject({ ok: true, status: 201 });
      const calls = fetchImpl.mock.calls as unknown as Array<
        [string, { body: string; headers: Record<string, string> }]
      >;
      const request = calls[0]![1];
      const body = JSON.parse(request.body);
      expect(body.evidencePayload.attributes.synthetic_test_data).toBe(false);
      expect(body.externalAthleteId).toBe(assessment.sourceAthleteId);
      expect(request.headers["x-ah-source"]).toBe("vanta");
    } finally {
      process.env = prior;
    }
  });

  it("does not send a real assessment until the athlete enrollment is linked", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 201 }));
    const prior = { ...process.env };
    process.env.ATHLETE_HOUZE_REPORT_URL = "https://example.test/api/app-reports";
    process.env.ATHLETE_HOUZE_REPORT_HMAC_SECRET = "test-secret";
    delete process.env.ATHLETE_HOUZE_REPORTING_MODE;
    const { externalAthleteId: _ignored, ...source } = assessment;
    try {
      const skipped = await reportPersistedVantaAssessment(
        { ...source, environment: "production" },
        { enrollment: "missing", fetchImpl },
      );
      expect(skipped).toEqual({ ok: false, skipped: true, reason: "not_linked", audience: "consented" });
      expect(fetchImpl).not.toHaveBeenCalled();

      const sent = await reportPersistedVantaAssessment(
        { ...source, environment: "production" },
        { enrollment: "linked", fetchImpl },
      );
      expect(sent).toMatchObject({ ok: true, status: 201 });
      const calls = fetchImpl.mock.calls as unknown as Array<[string, { body: string }]>;
      const body = JSON.parse(calls[0]![1].body);
      expect(body.evidencePayload.attributes.synthetic_test_data).toBe(false);
    } finally {
      process.env = prior;
    }
  });

  it("reports a refused pairing without retrying", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        new Response('{"code":"CONNECT_CODE_EXPIRED"}', { status: 410 }),
      );
    const result = await completeAthleteHouzeLink(
      {
        connectCode: "AHVA-ABCD-EFGH",
        vantaAthleteId: assessment.sourceAthleteId,
        athleteConsent: true,
      },
      { endpoint: "https://example.test/api/app-reports", hmacSecret: "s", fetchImpl },
    );
    expect(result).toEqual({ ok: false, status: 410, error: "CONNECT_CODE_EXPIRED" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

