import { createHash, createHmac } from "node:crypto";

export type DeliveryResult =
  | { ok: true; status: number; body: unknown; attempts: number }
  | {
      ok: false;
      status: number | null;
      error: string;
      permanent: boolean;
      attempts: number;
    };

export type ReporterConfig = {
  endpoint: string;
  hmacSecret: string;
  mode: "canary";
  canaryExternalAthleteId: string;
  canarySourceAthleteId: string;
  maxAttempts?: number;
  fetchImpl?: typeof fetch;
};

type ReporterEnvironment = Readonly<Record<string, string | undefined>>;

export type VantaAssessmentReport = {
  sourceRecordId: string;
  repCaptureId: string;
  sourceAthleteId: string;
  externalAthleteId: string;
  occurredAt: string;
  movementId: string;
  totalScore: number;
  confidenceScore: number;
  analysisStatus: string;
  manualReviewRequired: boolean;
  environment?: "local" | "test" | "staging" | "preview" | "production";
  /** Canary and unlabeled reports stay synthetic. A consented delivery sets this false. */
  syntheticTestData?: boolean;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isPermanentStatus(status: number): boolean {
  return status === 400 || status === 401 || status === 403 || status === 413;
}

/** URL and HMAC are enough to redeem a pairing code. Canary mode is not required. */
export function loadAthleteHouzeLinkConfig(
  env: ReporterEnvironment = process.env,
): { endpoint: string; hmacSecret: string } | null {
  const endpoint = env.ATHLETE_HOUZE_REPORT_URL?.trim();
  const hmacSecret = env.ATHLETE_HOUZE_REPORT_HMAC_SECRET?.trim();
  if (!endpoint || !hmacSecret) return null;
  return { endpoint, hmacSecret };
}

export function loadAthleteHouzeReporterConfig(
  env: ReporterEnvironment = process.env,
): ReporterConfig | null {
  const endpoint = env.ATHLETE_HOUZE_REPORT_URL?.trim();
  const hmacSecret = env.ATHLETE_HOUZE_REPORT_HMAC_SECRET?.trim();
  const mode = env.ATHLETE_HOUZE_REPORTING_MODE?.trim().toLowerCase();
  if (!endpoint || !hmacSecret || mode !== "canary") return null;
  const canaryExternalAthleteId =
    env.ATHLETE_HOUZE_REPORT_CANARY_EXTERNAL_ID?.trim();
  const canarySourceAthleteId =
    env.ATHLETE_HOUZE_REPORT_CANARY_SOURCE_ATHLETE_ID?.trim();
  if (!canaryExternalAthleteId || !canarySourceAthleteId) return null;
  return {
    endpoint,
    hmacSecret,
    mode: "canary",
    canaryExternalAthleteId,
    canarySourceAthleteId,
  };
}

export function signAthleteHouzeBody(
  rawBody: string,
  timestampSeconds: number,
  secret: string,
): string {
  return createHmac("sha256", secret)
    .update(`${timestampSeconds}.`)
    .update(rawBody)
    .digest("hex");
}

export async function sendAthleteHouzeReport(
  report: Record<string, unknown>,
  config: Pick<ReporterConfig, "endpoint" | "hmacSecret" | "fetchImpl"> & {
    maxAttempts?: number;
    sourceHeader?: string;
    mode?: ReporterConfig["mode"];
    canaryExternalAthleteId?: string;
    canarySourceAthleteId?: string;
  },
): Promise<DeliveryResult> {
  const rawBody = JSON.stringify(report);
  const fetchImpl = config.fetchImpl ?? fetch;
  const maxAttempts = config.maxAttempts ?? 4;
  let attempts = 0;

  while (attempts < maxAttempts) {
    attempts += 1;
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signAthleteHouzeBody(
      rawBody,
      timestamp,
      config.hmacSecret,
    );

    try {
      const response = await fetchImpl(config.endpoint, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "x-ah-timestamp": String(timestamp),
          "x-ah-signature": `sha256=${signature}`,
          ...(config.sourceHeader ? { "x-ah-source": config.sourceHeader } : {}),
        },
        body: rawBody,
        signal: AbortSignal.timeout(8_000),
        redirect: "error",
      });
      const responseText = await response.text();
      let body: unknown = null;
      try {
        body = responseText ? JSON.parse(responseText) : null;
      } catch {
        body = null;
      }

      if (response.ok) {
        return { ok: true, status: response.status, body, attempts };
      }
      if (isPermanentStatus(response.status)) {
        return {
          ok: false,
          status: response.status,
          error: `permanent_${response.status}`,
          permanent: true,
          attempts,
        };
      }
      if (attempts >= maxAttempts) {
        return {
          ok: false,
          status: response.status,
          error: `temporary_${response.status}`,
          permanent: false,
          attempts,
        };
      }
    } catch (error) {
      if (attempts >= maxAttempts) {
        return {
          ok: false,
          status: null,
          error: error instanceof Error ? error.name : "network_error",
          permanent: false,
          attempts,
        };
      }
    }

    await sleep(Math.min(8_000, 250 * 2 ** (attempts - 1)));
  }

  return {
    ok: false,
    status: null,
    error: "exhausted",
    permanent: false,
    attempts,
  };
}

export type LinkResult =
  | { ok: true; status: number; reattachedCount: number }
  | { ok: false; status: number | null; error: string };

/** The pairing route sits beside the report route on the same Athlete Houze host. */
export function athleteHouzeLinkEndpoint(reportEndpoint: string): string {
  const url = new URL(reportEndpoint);
  url.pathname = "/api/integrations/vanta/complete-link";
  url.search = "";
  return url.toString();
}

/**
 * Redeems an Athlete Houze pairing code for the signed-in Vanta user. The
 * caller must pass `athleteConsent: true` only after that user confirmed
 * sharing. One attempt: the code is single-use, so a retry cannot help.
 */
export async function completeAthleteHouzeLink(
  input: {
    connectCode: string;
    vantaAthleteId: string;
    athleteConsent: true;
    backfillConsented?: boolean;
  },
  config: Pick<ReporterConfig, "endpoint" | "hmacSecret" | "fetchImpl">,
): Promise<LinkResult> {
  const rawBody = JSON.stringify({
    connectCode: input.connectCode.trim().toUpperCase(),
    externalAthleteId: input.vantaAthleteId,
    athleteConsent: input.athleteConsent,
    backfillConsented: input.backfillConsented ?? false,
  });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signAthleteHouzeBody(rawBody, timestamp, config.hmacSecret);
  const fetchImpl = config.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(athleteHouzeLinkEndpoint(config.endpoint), {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "x-ah-timestamp": String(timestamp),
        "x-ah-signature": `sha256=${signature}`,
        "x-ah-source": "vanta",
      },
      body: rawBody,
      signal: AbortSignal.timeout(8_000),
      redirect: "error",
    });
    const body = (await response.json().catch(() => null)) as {
      code?: string;
      reattachedCount?: number;
    } | null;
    if (response.ok) {
      return { ok: true, status: response.status, reattachedCount: body?.reattachedCount ?? 0 };
    }
    return { ok: false, status: response.status, error: body?.code ?? `http_${response.status}` };
  } catch (error) {
    return { ok: false, status: null, error: error instanceof Error ? error.name : "network_error" };
  }
}

export function sourceEnvironment(
  env: ReporterEnvironment = process.env,
): VantaAssessmentReport["environment"] {
  if (env.VERCEL_ENV === "production") return "production";
  if (env.VERCEL_ENV === "preview") return "preview";
  if (env.NODE_ENV === "test") return "test";
  return "local";
}

export function buildVantaAssessmentReport(input: VantaAssessmentReport) {
  const idempotencyDigest = createHash("sha256")
    .update(
      [
        "performance.assessment.completed",
        input.externalAthleteId,
        input.sourceRecordId,
      ].join("|"),
    )
    .digest("hex")
    .slice(0, 40);
  const reportedAt = new Date().toISOString();

  return {
    schemaVersion: "1.0.0",
    eventId: `vanta-assessment-${input.sourceRecordId}`,
    eventType: "performance.assessment.completed",
    sourceSystem: "vanta",
    sourceEnvironment: input.environment ?? "local",
    externalAthleteId: input.externalAthleteId,
    occurredAt: input.occurredAt,
    receivedAt: reportedAt,
    sourceRecordId: input.sourceRecordId,
    evidenceCategory: "performance",
    verificationStatus: "source_attested",
    consentScope: "support_team",
    idempotencyKey: `vanta:${idempotencyDigest}`,
    evidencePayload: {
      title: "Movement assessment completed",
      metrics: {
        movementId: input.movementId,
        overallScore: input.totalScore,
        confidenceScore: input.confidenceScore,
        analysisStatus: input.analysisStatus,
        manualReviewRequired: input.manualReviewRequired,
      },
      measurements: [
        { name: "overallScore", value: input.totalScore, unit: "score" },
        {
          name: "confidenceScore",
          value: input.confidenceScore,
          unit: "score",
        },
      ],
      domainHints: ["physical_capacity", "movement_quality"],
      attributes: {
        synthetic_test_data: input.syntheticTestData !== false,
        ...(input.syntheticTestData === false
          ? { guidance_origin: "generated" }
          : {}),
      },
    },
    units: {
      overallScore: "score",
      confidenceScore: "score",
    },
    provenance: {
      sourceReferences: [
        { type: "vanta_rep_analysis", id: input.sourceRecordId },
        { type: "vanta_rep_capture", id: input.repCaptureId },
      ],
      deviceOrSystem: "vanta",
    },
    confidence: {
      dataQuality: input.manualReviewRequired ? "medium" : "high",
      score: Math.max(0, Math.min(1, input.confidenceScore / 100)),
    },
  };
}

export async function reportVantaAssessmentToAthleteHouze(
  input: Omit<VantaAssessmentReport, "externalAthleteId">,
): Promise<DeliveryResult | { ok: false; skipped: true; reason: string }> {
  const config = loadAthleteHouzeReporterConfig();
  if (!config) {
    return { ok: false, skipped: true, reason: "reporter_disabled" };
  }
  if (input.sourceAthleteId !== config.canarySourceAthleteId) {
    return { ok: false, skipped: true, reason: "not_synthetic_canary" };
  }
  return sendAthleteHouzeReport(
    buildVantaAssessmentReport({
      ...input,
      externalAthleteId: config.canaryExternalAthleteId,
    }),
    config,
  );
}

/**
 * Delivers one real assessment for the signed-in Vanta user after that user
 * consented. This does not use the canary athlete and does not mark the
 * evidence synthetic. The caller must already have a Houze link for this user.
 */
export async function reportConsentedVantaAssessment(
  input: Omit<VantaAssessmentReport, "externalAthleteId" | "syntheticTestData"> & {
    athleteConsent: true;
  },
  deps?: { fetchImpl?: typeof fetch },
): Promise<DeliveryResult | { ok: false; skipped: true; reason: string }> {
  const config = loadAthleteHouzeLinkConfig();
  if (!config) {
    return { ok: false, skipped: true, reason: "reporter_disabled" };
  }
  return sendAthleteHouzeReport(
    buildVantaAssessmentReport({
      ...input,
      externalAthleteId: input.sourceAthleteId,
      syntheticTestData: false,
      environment: input.environment ?? sourceEnvironment(),
    }),
    { ...config, sourceHeader: "vanta", fetchImpl: deps?.fetchImpl },
  );
}

/**
 * Canary delivery stays first. A real athlete is reported only after that
 * athlete's enrollment is already linked. An unlinked account is not sent.
 */
export type PersistedDeliveryResult =
  | (DeliveryResult & { audience: "canary" | "consented" })
  | { ok: false; skipped: true; reason: string; audience: "canary" | "consented" };

export async function reportPersistedVantaAssessment(
  input: Omit<VantaAssessmentReport, "externalAthleteId" | "syntheticTestData">,
  opts: { enrollment: "linked" | "missing"; fetchImpl?: typeof fetch },
): Promise<PersistedDeliveryResult> {
  const canary = await reportVantaAssessmentToAthleteHouze(input);
  if (!("skipped" in canary)) return { ...canary, audience: "canary" as const };
  if (canary.reason !== "not_synthetic_canary" && canary.reason !== "reporter_disabled") {
    return { ...canary, audience: "canary" as const };
  }
  if (opts.enrollment !== "linked") {
    return { ok: false, skipped: true, reason: "not_linked", audience: "consented" as const };
  }
  const consented = await reportConsentedVantaAssessment(
    { ...input, athleteConsent: true },
    { fetchImpl: opts.fetchImpl },
  );
  return { ...consented, audience: "consented" as const };
}

