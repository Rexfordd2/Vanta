import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import {
  bearerToken,
  createUserClient,
  supabaseAnonCredentials,
} from "../../../../../../api/_lib/athleteHouzeEnrollment";
import {
  houzeServerDisconnectUrl,
  loadPreviewPairingConfig,
} from "../../../../../../api/_lib/athleteHouzePairing";

export const runtime = "nodejs";

/**
 * POST /api/integrations/athlete-houze/disconnect
 *
 * Marks the local enrollment disconnected and best-effort notifies Houze.
 */
export async function POST(req: Request) {
  const headers = { "Cache-Control": "no-store" };

  const accessToken = bearerToken(req.headers.get("authorization"));
  if (!accessToken) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers },
    );
  }

  const creds = supabaseAnonCredentials();
  if (!creds) {
    return NextResponse.json(
      { error: "Integration unavailable" },
      { status: 503, headers },
    );
  }

  const supabase = createClient(creds.url, creds.key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
  const { data: authData, error: authError } =
    await supabase.auth.getUser(accessToken);
  if (authError || !authData.user) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers },
    );
  }

  const userClient = createUserClient(accessToken);
  if (!userClient) {
    return NextResponse.json(
      { error: "Integration unavailable" },
      { status: 503, headers },
    );
  }

  const { data: enrollment } = await userClient
    .from("athlete_houze_enrollments")
    .select("user_id, status")
    .eq("user_id", authData.user.id)
    .maybeSingle();

  const config = loadPreviewPairingConfig();
  if (enrollment?.status === "linked" && config) {
    const disconnectBody = JSON.stringify({
      externalAthleteId: authData.user.id,
    });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac("sha256", config.secret)
      .update(String(timestamp) + ".")
      .update(disconnectBody)
      .digest("hex");
    await fetch(houzeServerDisconnectUrl(config.endpoint), {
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
  }

  await userClient
    .from("athlete_houze_enrollments")
    .update({
      status: "disconnected",
      disconnected_at: new Date().toISOString(),
      last_error: null,
    })
    .eq("user_id", authData.user.id);

  return NextResponse.json(
    { ok: true, deliveryDisconnected: true, premiumAccessActive: false },
    { status: 200, headers },
  );
}
