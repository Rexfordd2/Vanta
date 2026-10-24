import { NextRequest } from "next/server";
import { z } from "zod";
import {
  completeAthleteHouzeLink,
  loadAthleteHouzeLinkConfig,
} from "@/lib/athlete-houze-reporter";
import {
  recordLinkedEnrollment,
  type EnrollmentWriter,
} from "@/lib/athlete-houze-enrollment";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSessionRole } from "@/lib/auth/session-role";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { jsonApiError, jsonApiOk } from "@/lib/api/next-json-envelope";

export const dynamic = "force-dynamic";

const bodySchema = z
  .object({
    connectCode: z.string().min(8).max(40),
    athleteConsent: z.literal(true),
    backfillConsented: z.boolean().optional().default(false),
  })
  .strict();

/**
 * The signed-in athlete redeems an Athlete Houze pairing code. The Houze
 * athlete is chosen by the code, not by a client-supplied athlete id.
 * Connected is returned only after Houze accepts the link and Vanta stores it.
 */
export async function POST(request: NextRequest) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return jsonApiError("UNAUTHORIZED", "Sign in as the athlete before sharing.", 401);
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return jsonApiError("VALIDATION_ERROR", "Invalid request body", 400);
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return jsonApiError(
      "VALIDATION_ERROR",
      "Confirm sharing and paste the Athlete Houze code.",
      400,
    );
  }

  const supabase = createSupabaseServerClient(token);
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    return jsonApiError("UNAUTHORIZED", "Sign in as the athlete before sharing.", 401);
  }
  if (getSessionRole(data.user) !== "athlete") {
    return jsonApiError(
      "FORBIDDEN",
      "Only the athlete account can confirm this share.",
      403,
    );
  }

  const config = loadAthleteHouzeLinkConfig();
  if (!config) {
    return jsonApiError(
      "NOT_CONFIGURED",
      "Athlete Houze sharing is not configured on this deployment.",
      503,
    );
  }

  // Resolve trusted storage before consuming a single-use pairing code.
  let enrollmentWriter: EnrollmentWriter;
  try {
    enrollmentWriter = getSupabaseAdminClient() as unknown as EnrollmentWriter;
  } catch {
    return jsonApiError("NOT_CONFIGURED", "Secure sharing storage is not configured.", 503);
  }

  const linked = await completeAthleteHouzeLink(
    {
      connectCode: parsed.data.connectCode,
      vantaAthleteId: data.user.id,
      athleteConsent: true,
      backfillConsented: parsed.data.backfillConsented,
    },
    config,
  );
  if (!linked.ok) {
    return jsonApiError(
      "LINK_REFUSED",
      "Athlete Houze did not accept this code.",
      linked.status ?? 502,
    );
  }

  const enrollment = await recordLinkedEnrollment(enrollmentWriter, {
    vantaUserId: data.user.id,
    identityId: null,
  });
  if (!enrollment.stored) {
    return jsonApiError(
      "ENROLLMENT_UNSTORED",
      "Athlete Houze accepted the link, but Vanta could not store it. Retry before treating sharing as connected.",
      502,
    );
  }

  return jsonApiOk({
    linked: true,
    enrollmentStored: true,
    reattachedCount: linked.reattachedCount,
  });
}

