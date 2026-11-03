import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import {
  bearerToken,
  createUserClient,
  supabaseAnonCredentials,
} from "../../../../../../api/_lib/athleteHouzeEnrollment";
import { loadPreviewPairingConfig } from "../../../../../../api/_lib/athleteHouzePairing";

export const runtime = "nodejs";

/**
 * GET /api/integrations/athlete-houze/status
 *
 * Reports durable enrollment state for the authenticated Vanta user.
 * Does not enable non-canary reporting or premium access.
 */
export async function GET(req: Request) {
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
      {
        status: "disabled",
        enrollmentKind: "none",
        reason: "Athlete Houze enrollment is unavailable on this deployment.",
      },
      { status: 200, headers },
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

  const pairingAvailable = Boolean(loadPreviewPairingConfig());
  const userClient = createUserClient(accessToken);
  if (!userClient) {
    return NextResponse.json(
      {
        status: "disabled",
        enrollmentKind: "none",
        reason: "Athlete Houze enrollment is unavailable on this deployment.",
      },
      { status: 200, headers },
    );
  }

  const { data: enrollment } = await userClient
    .from("athlete_houze_enrollments")
    .select(
      "houze_athlete_id, status, connected_at, disconnected_at, last_sync_at, last_error",
    )
    .eq("user_id", authData.user.id)
    .maybeSingle();

  if (!enrollment || enrollment.status !== "linked" || enrollment.disconnected_at) {
    return NextResponse.json(
      {
        status:
          enrollment?.status === "disconnected" ? "disconnected" : "not_connected",
        enrollmentKind: "none",
        pairingAvailable,
        lastSyncAt: enrollment?.last_sync_at ?? null,
        premiumAccessActive: false,
        reason:
          "No consented Athlete Houze production account is linked. A pairing code from Athlete Houze is required.",
      },
      { status: 200, headers },
    );
  }

  return NextResponse.json(
    {
      status: enrollment.last_sync_at ? "linked" : "pending_delivery",
      enrollmentKind: "production",
      houzeAthleteId: enrollment.houze_athlete_id,
      connectedAt: enrollment.connected_at,
      lastSyncAt: enrollment.last_sync_at,
      lastError: enrollment.last_error,
      pairingAvailable,
      premiumAccessActive: false,
      reason: enrollment.last_sync_at
        ? "Consented account is linked."
        : "Accounts are linked with consent. Delivery remains separate from pairing.",
    },
    { status: 200, headers },
  );
}
