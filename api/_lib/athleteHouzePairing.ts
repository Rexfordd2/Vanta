import { createHmac } from "node:crypto";

/**
 * Preview/dev/test-only source ownership transport. No grants are issued here.
 * Vanta's authenticated Supabase user is the external identity; user-input
 * athlete IDs and emails are never accepted as identity proof.
 */
const CONNECT_CODE = /^AHVT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Production Vanta Supabase project — never use for preview pairing auth. */
export const VANTA_PRODUCTION_SUPABASE_HOST = "puwjpnmlfwaxtrjtxxsj.supabase.co";

export type PreviewPairingConfig = {
  endpoint: string;
  secret: string;
  vantaPreviewOrigin: string;
};

export function validateConnectCode(input: unknown): input is string {
  return typeof input === "string" && CONNECT_CODE.test(input);
}

export function loadPreviewPairingConfig(
  env: Record<string, string | undefined> = process.env,
): PreviewPairingConfig | null {
  if (
    env.VERCEL_ENV !== "preview" &&
    env.NODE_ENV !== "test" &&
    env.NODE_ENV !== "development"
  ) {
    return null;
  }
  const endpoint = env.ATHLETE_HOUZE_PAIRING_URL?.trim();
  const secret = env.ATHLETE_HOUZE_PAIRING_HMAC_SECRET?.trim();
  const vantaPreviewOrigin = env.VANTA_PREVIEW_ORIGIN?.trim();
  const authUrl = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (env.VANTA_PREVIEW_DATABASE_ASSERTION !== "confirmed_non_production") {
    return null;
  }
  if (!endpoint || !secret || secret.length < 32 || !vantaPreviewOrigin || !authUrl) {
    return null;
  }
  try {
    const destination = new URL(endpoint);
    const source = new URL(vantaPreviewOrigin);
    const authSource = new URL(authUrl);
    const authHost = authSource.hostname.toLowerCase();
    const isLocalAuth = ["localhost", "127.0.0.1"].includes(authHost);
    if (authHost === VANTA_PRODUCTION_SUPABASE_HOST) return null;
    if (
      !isLocalAuth &&
      !(authHost.endsWith(".supabase.co") && authSource.protocol === "https:")
    ) {
      return null;
    }
    if (isLocalAuth && authSource.protocol !== "http:") return null;
    if (
      authSource.username ||
      authSource.password ||
      authSource.search ||
      authSource.hash
    ) {
      return null;
    }
    if (
      destination.username ||
      destination.password ||
      destination.hash ||
      destination.search
    ) {
      return null;
    }
    if (destination.pathname !== "/api/integrations/vanta/complete-link") {
      return null;
    }
    if (
      /(^|\.)athletehouze\.com$/i.test(destination.hostname) ||
      destination.hostname.endsWith(".workers.dev")
    ) {
      return null;
    }
    const local = ["localhost", "127.0.0.1"].includes(destination.hostname);
    const localSource = ["localhost", "127.0.0.1"].includes(source.hostname);
    if (
      destination.protocol !== "https:" &&
      !(local && destination.protocol === "http:")
    ) {
      return null;
    }
    if (
      source.protocol !== "https:" &&
      !(localSource && source.protocol === "http:")
    ) {
      return null;
    }
    if (
      source.origin !== vantaPreviewOrigin ||
      source.pathname !== "/" ||
      source.search ||
      source.hash
    ) {
      return null;
    }
    return { endpoint: destination.href, secret, vantaPreviewOrigin };
  } catch {
    return null;
  }
}

export type SourceOwnedPairingRequest = {
  connectCode: string;
  externalAthleteId: string;
  athleteConsent: true;
  backfillConsented: false;
};

export function buildOwnedPairingPayload(
  authenticatedSupabaseUserId: string,
  connectCode: string,
): SourceOwnedPairingRequest | null {
  if (!UUID.test(authenticatedSupabaseUserId) || !validateConnectCode(connectCode)) {
    return null;
  }
  return {
    connectCode,
    externalAthleteId: authenticatedSupabaseUserId,
    athleteConsent: true,
    backfillConsented: false,
  };
}

export type PreviewPairingAck = {
  athleteId: string;
  identityId: string;
};

export function signAthleteHouzePairingBody(
  rawBody: string,
  timestampSeconds: number,
  secret: string,
): string {
  return createHmac("sha256", secret)
    .update(`${timestampSeconds}.`)
    .update(rawBody)
    .digest("hex");
}

export async function completePreviewOwnedPairing(input: {
  config: PreviewPairingConfig;
  payload: SourceOwnedPairingRequest;
  fetchImpl?: typeof fetch;
  timestampSeconds?: number;
}): Promise<
  | { ok: true; ack: PreviewPairingAck }
  | { ok: false; code: "rejected" | "unavailable" }
> {
  const now = input.timestampSeconds ?? Math.floor(Date.now() / 1000);
  const body = JSON.stringify(input.payload);
  const signature = signAthleteHouzePairingBody(body, now, input.config.secret);
  try {
    const result = await (input.fetchImpl ?? fetch)(input.config.endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "x-ah-source": "vanta",
        "x-ah-timestamp": String(now),
        "x-ah-signature": "sha256=" + signature,
      },
      body,
      signal: AbortSignal.timeout(8000),
      redirect: "error",
    });
    if (result.ok) {
      const json: unknown = await result.json().catch(() => null);
      if (
        json &&
        typeof json === "object" &&
        "status" in json &&
        json.status === "linked" &&
        "enrollmentKind" in json &&
        json.enrollmentKind === "production" &&
        "athleteId" in json &&
        typeof json.athleteId === "string" &&
        UUID.test(json.athleteId) &&
        "identityId" in json &&
        typeof json.identityId === "string" &&
        UUID.test(json.identityId) &&
        "backfillConsented" in json &&
        json.backfillConsented === false
      ) {
        return {
          ok: true,
          ack: {
            athleteId: json.athleteId,
            identityId: json.identityId,
          },
        };
      }
    }
    return { ok: false, code: "rejected" };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}

export function houzeServerDisconnectUrl(pairingEndpoint: string): string {
  return new URL(
    "/api/integrations/vanta/server-disconnect",
    pairingEndpoint,
  ).toString();
}

export type PartnerAckConfig = {
  endpoint: string;
  secret: string;
};

/** Optional Proof Sprint partner acknowledgment — never gates pairing success. */
export function loadPartnerAckConfig(
  env: Record<string, string | undefined> = process.env,
): PartnerAckConfig | null {
  const endpoint = env.ATHLETE_HOUZE_PARTNER_ACK_URL?.trim();
  const secret = env.ATHLETE_HOUZE_PARTNER_ACK_HMAC_SECRET?.trim();
  if (!endpoint || !secret || secret.length < 32) return null;
  try {
    const url = new URL(endpoint);
    if (url.pathname !== "/api/integrations/proof-sprint/partner-acknowledgment") {
      return null;
    }
    if (
      /(^|\.)athletehouze\.com$/i.test(url.hostname) ||
      url.hostname.endsWith(".workers.dev")
    ) {
      return null;
    }
    const local = ["localhost", "127.0.0.1"].includes(url.hostname);
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
      return null;
    }
    return { endpoint: url.href, secret };
  } catch {
    return null;
  }
}

export async function postOptionalPartnerAcknowledgment(input: {
  config: PartnerAckConfig;
  athleteId: string;
  externalAccountId: string;
  acknowledgmentId: string;
  fetchImpl?: typeof fetch;
  timestampSeconds?: number;
}): Promise<{ ok: boolean }> {
  const now = input.timestampSeconds ?? Math.floor(Date.now() / 1000);
  const body = JSON.stringify({
    partner: "vanta",
    athleteId: input.athleteId,
    externalAccountId: input.externalAccountId,
    acknowledgmentId: input.acknowledgmentId,
  });
  const signature = signAthleteHouzePairingBody(body, now, input.config.secret);
  try {
    const result = await (input.fetchImpl ?? fetch)(input.config.endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "x-ah-source": "vanta",
        "x-ah-timestamp": String(now),
        "x-ah-signature": "sha256=" + signature,
      },
      body,
      signal: AbortSignal.timeout(8000),
      redirect: "error",
    });
    return { ok: result.ok };
  } catch {
    return { ok: false };
  }
}
