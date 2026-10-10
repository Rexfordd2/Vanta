import { createHmac, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createUserClient } from "../../_lib/athleteHouzeEnrollment";
import {
  buildOwnedPairingPayload,
  completePreviewOwnedPairing,
  houzeServerDisconnectUrl,
  loadPartnerAckConfig,
  loadPreviewPairingConfig,
  postOptionalPartnerAcknowledgment,
  validateConnectCode,
} from "../../_lib/athleteHouzePairing";

/**
 * Authenticated pairing proof (preview / development / test only).
 *
 * After Athlete Houze returns a complete production-kind acknowledgment, the
 * Vanta-side durable enrollment row is written. If that write fails, Houze is
 * asked to disconnect so the handshake does not leave a one-sided link.
 *
 * Premium / 60-day entitlement is never activated here. Optional partner
 * acknowledgment failures must not flip pairing success.
 */
export async function POST(req: Request) {
  const headers = { "Cache-Control": "private, no-store" };

  const config = loadPreviewPairingConfig();
  if (!config) {
    return NextResponse.json(
      { error: "Pairing unavailable" },
      { status: 503, headers },
    );
  }

  const origin = req.headers.get("origin");
  if (!origin || origin !== config.vantaPreviewOrigin) {
    return NextResponse.json(
      { error: "Origin not allowed" },
      { status: 403, headers },
    );
  }

  const contentType = req.headers.get("content-type");
  if (
    typeof contentType !== "string" ||
    !/^application\/json(?:\s*;|$)/i.test(contentType)
  ) {
    return NextResponse.json(
      { error: "JSON required" },
      { status: 415, headers },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request" },
      { status: 400, headers },
    );
  }

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body as object).sort().join(",") !==
      "athleteConsent,connectCode" ||
    (body as { athleteConsent?: unknown }).athleteConsent !== true ||
    !validateConnectCode((body as { connectCode?: unknown }).connectCode)
  ) {
    return NextResponse.json(
      { error: "Invalid request" },
      { status: 400, headers },
    );
  }

  const connectCode = (body as { connectCode: string }).connectCode;
  const accessToken = (() => {
    const authorization = req.headers.get("authorization");
    const bearer =
      typeof authorization === "string"
        ? /^Bearer\s+(.+)$/i.exec(authorization)
        : null;
    return bearer?.[1]?.trim() ?? null;
  })();
  if (!accessToken) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers },
    );
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.json(
      { error: "Pairing unavailable" },
      { status: 503, headers },
    );
  }

  const source = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: "Bearer " + accessToken } },
  });

  let verifiedUserId: string | undefined;
  try {
    const { data, error } = await source.auth.getUser(accessToken);
    if (error || !data.user) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401, headers },
      );
    }
    verifiedUserId = data.user.id;
  } catch {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers },
    );
  }

  const payload = buildOwnedPairingPayload(verifiedUserId, connectCode);
  if (!payload) {
    return NextResponse.json(
      { error: "Ownership not verified" },
      { status: 403, headers },
    );
  }

  const paired = await completePreviewOwnedPairing({ config, payload });
  if (!paired.ok) {
    return NextResponse.json(
      { error: "Pairing was not completed" },
      { status: paired.code === "unavailable" ? 503 : 409, headers },
    );
  }

  const userClient = createUserClient(accessToken);
  if (!userClient) {
    return NextResponse.json(
      { error: "Pairing unavailable" },
      { status: 503, headers },
    );
  }

  const connectedAt = new Date().toISOString();
  const { error: enrollmentError } = await userClient
    .from("athlete_houze_enrollments")
    .upsert(
      {
        user_id: verifiedUserId,
        houze_athlete_id: paired.ack.athleteId,
        consent_scope: "restricted",
        status: "linked",
        connected_at: connectedAt,
        disconnected_at: null,
        last_error: null,
      },
      { onConflict: "user_id" },
    );

  if (enrollmentError) {
    const disconnectBody = JSON.stringify({
      externalAthleteId: verifiedUserId,
    });
    const disconnectEndpoint = houzeServerDisconnectUrl(config.endpoint);
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac("sha256", config.secret)
      .update(String(timestamp) + ".")
      .update(disconnectBody)
      .digest("hex");
    await fetch(disconnectEndpoint, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "x-ah-source": "vanta",
        "x-ah-timestamp": String(timestamp),
        "x-ah-signature": "sha256=" + signature,
      },
      body: disconnectBody,
      signal: AbortSignal.timeout(8000),
      redirect: "error",
    }).catch(() => null);
    return NextResponse.json(
      { error: "enrollment_write_failed" },
      { status: 500, headers },
    );
  }

  // Optional partner acknowledgment — failures never flip pairing success.
  const partnerAck = loadPartnerAckConfig();
  if (partnerAck) {
    await postOptionalPartnerAcknowledgment({
      config: partnerAck,
      athleteId: paired.ack.athleteId,
      externalAccountId: verifiedUserId,
      acknowledgmentId: `vanta-pair-${paired.ack.identityId}-${randomUUID()}`,
    }).catch(() => null);
  }

  return NextResponse.json(
    {
      status: "linked",
      premiumAccessActive: false,
      enrollmentKind: "production",
      athleteId: paired.ack.athleteId,
      identityId: paired.ack.identityId,
    },
    { status: 200, headers },
  );
}
