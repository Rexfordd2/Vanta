import { createHmac } from "node:crypto";
import {
  loadAthleteHouzeReporterConfig,
  type ReporterConfig,
} from "./athlete-houze-reporter";

/**
 * Pairing a Vanta athlete with an Athlete Houze athlete.
 *
 * Athlete Houze issues a one-time code (AHVA-XXXX-XXXX) to an owner of a Houze
 * athlete. The athlete pastes it into Vanta Settings and confirms sharing. The
 * Vanta server, never the browser, redeems the code with a signed request that
 * carries only the signed-in Vanta user's id. Athlete Houze decides which of its
 * athletes the code belongs to.
 */

export const ATHLETE_HOUZE_PAIRING_CODE_RE = /^AHVA-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizePairingCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const compact = input.trim().toUpperCase().replace(/\s+/g, "");
  return ATHLETE_HOUZE_PAIRING_CODE_RE.test(compact) ? compact : null;
}

export type AthleteHouzeLinkConfig = {
  completeLinkEndpoint: string;
  serverDisconnectEndpoint: string;
  hmacSecret: string;
  fetchImpl?: typeof fetch;
};

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Pairing is available only in "linked" reporting mode, on the same Athlete
 * Houze origin and secret that reports go to.
 */
export function loadAthleteHouzeLinkConfig(
  env: Env = process.env,
  reporter: ReporterConfig | null = loadAthleteHouzeReporterConfig(env),
): AthleteHouzeLinkConfig | null {
  if (!reporter || reporter.mode !== "linked") return null;
  try {
    const reportUrl = new URL(reporter.endpoint);
    const local = ["localhost", "127.0.0.1"].includes(reportUrl.hostname);
    if (reportUrl.protocol !== "https:" && !(local && reportUrl.protocol === "http:")) {
      return null;
    }
    if (reportUrl.username || reportUrl.password) return null;
    return {
      completeLinkEndpoint: new URL(
        "/api/integrations/vanta/complete-link",
        reportUrl.origin,
      ).toString(),
      serverDisconnectEndpoint: new URL(
        "/api/integrations/vanta/server-disconnect",
        reportUrl.origin,
      ).toString(),
      hmacSecret: reporter.hmacSecret,
    };
  } catch {
    return null;
  }
}

function signedHeaders(body: string, secret: string, nowSeconds: number) {
  const signature = createHmac("sha256", secret)
    .update(`${nowSeconds}.`)
    .update(body)
    .digest("hex");
  return {
    accept: "application/json",
    "content-type": "application/json",
    "x-ah-source": "vanta",
    "x-ah-timestamp": String(nowSeconds),
    "x-ah-signature": `sha256=${signature}`,
  };
}

export type CompleteLinkResult =
  | { ok: true; identityId: string }
  | {
      ok: false;
      reason:
        | "invalid_input"
        | "code_invalid"
        | "code_expired"
        | "identity_conflict"
        | "rejected"
        | "unavailable";
    };

export async function completeAthleteHouzeLink(input: {
  config: AthleteHouzeLinkConfig;
  connectCode: string;
  vantaAthleteId: string;
  nowSeconds?: number;
}): Promise<CompleteLinkResult> {
  const code = normalizePairingCode(input.connectCode);
  if (!code || !UUID_RE.test(input.vantaAthleteId)) {
    return { ok: false, reason: "invalid_input" };
  }
  const body = JSON.stringify({
    connectCode: code,
    externalAthleteId: input.vantaAthleteId,
    athleteConsent: true,
    // Only reports sent after pairing are shared; nothing older is attached.
    backfillConsented: false,
  });
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  try {
    const response = await (input.config.fetchImpl ?? fetch)(
      input.config.completeLinkEndpoint,
      {
        method: "POST",
        headers: signedHeaders(body, input.config.hmacSecret, now),
        body,
        signal: AbortSignal.timeout(8000),
        redirect: "error",
      },
    );
    const json: unknown = await response.json().catch(() => null);
    const record =
      json && typeof json === "object" ? (json as Record<string, unknown>) : {};
    if (response.ok) {
      if (
        record.status === "linked" &&
        typeof record.identityId === "string" &&
        UUID_RE.test(record.identityId) &&
        record.backfillConsented === false
      ) {
        return { ok: true, identityId: record.identityId };
      }
      return { ok: false, reason: "rejected" };
    }
    if (response.status === 410) return { ok: false, reason: "code_expired" };
    if (response.status === 409) return { ok: false, reason: "identity_conflict" };
    if (response.status === 400 && record.code === "CONNECT_CODE_INVALID") {
      return { ok: false, reason: "code_invalid" };
    }
    if (response.status >= 500) return { ok: false, reason: "unavailable" };
    return { ok: false, reason: "rejected" };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

export async function disconnectAthleteHouzeLink(input: {
  config: AthleteHouzeLinkConfig;
  vantaAthleteId: string;
  nowSeconds?: number;
}): Promise<{ ok: boolean }> {
  if (!UUID_RE.test(input.vantaAthleteId)) return { ok: false };
  const body = JSON.stringify({ externalAthleteId: input.vantaAthleteId });
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  try {
    const response = await (input.config.fetchImpl ?? fetch)(
      input.config.serverDisconnectEndpoint,
      {
        method: "POST",
        headers: signedHeaders(body, input.config.hmacSecret, now),
        body,
        signal: AbortSignal.timeout(8000),
        redirect: "error",
      },
    );
    return { ok: response.ok };
  } catch {
    return { ok: false };
  }
}
