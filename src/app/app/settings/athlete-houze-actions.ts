"use server";

/**
 * Athlete Houze sharing: pair this Vanta account with an Athlete Houze athlete
 * by redeeming a one-time code, see the current state, or stop sharing.
 *
 * The Vanta server redeems the code with a signed request. Only the signed-in
 * user's own id is sent; Athlete Houze decides which of its athletes the code
 * belongs to. Writes to athlete_houze_links go through the service role only
 * after Athlete Houze has answered.
 */

import { z } from "zod";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { hasSupabaseServiceRoleEnv } from "@/lib/supabase/env-server";
import { checkRateLimit, RATE_LIMITS } from "@/lib/server/rate-limit";
import {
  completeAthleteHouzeLink,
  disconnectAthleteHouzeLink,
  loadAthleteHouzeLinkConfig,
  normalizePairingCode,
} from "@/lib/athlete-houze-link";
import { athleteHouzeSharingEligibility } from "@/lib/athlete-houze-eligibility";
import { FLAGS } from "@/config/feature-flags";

export type AthleteHouzeSharingState = {
  available: boolean;
  status: "linked" | "not_linked" | "disconnected";
  linkedAt: string | null;
  eligible: boolean;
  ineligibleReason: string | null;
};

export type AthleteHouzeActionResult =
  | { ok: true; message: string }
  | { ok: false; error: string };

const LinkSchema = z.object({
  code: z.string(),
  consent: z.literal(true),
});

const DisconnectSchema = z.object({ confirm: z.literal(true) });

async function requireUser() {
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return null;
  return { supabase, user };
}

async function loadEligibility(
  supabase: Awaited<ReturnType<typeof createSupabaseServerComponentClient>>,
  userId: string
) {
  const { data } = await supabase
    .from("athlete_profiles")
    .select("settings")
    .eq("id", userId)
    .maybeSingle();
  return athleteHouzeSharingEligibility(data?.settings ?? null);
}

function sharingAvailable(): boolean {
  return (
    !FLAGS.demoMode &&
    hasSupabaseServiceRoleEnv() &&
    loadAthleteHouzeLinkConfig() !== null
  );
}

export async function getAthleteHouzeSharingAction(): Promise<AthleteHouzeSharingState | null> {
  const auth = await requireUser();
  if (!auth) return null;
  const { data: link } = await auth.supabase
    .from("athlete_houze_links")
    .select("status, linked_at")
    .eq("athlete_id", auth.user.id)
    .maybeSingle();
  const eligibility = await loadEligibility(auth.supabase, auth.user.id);
  return {
    available: sharingAvailable(),
    status: link?.status === "linked"
      ? "linked"
      : link?.status === "disconnected"
        ? "disconnected"
        : "not_linked",
    linkedAt: link?.status === "linked" ? link.linked_at : null,
    eligible: eligibility.ok,
    ineligibleReason: eligibility.ok ? null : eligibility.message,
  };
}

const LINK_ERRORS: Record<string, string> = {
  invalid_input: "That code doesn't look right. It should look like AHVA-XXXX-XXXX.",
  code_invalid: "Athlete Houze didn't accept that code. Ask for a new one and try again.",
  code_expired: "That code has expired. Codes last 15 minutes; ask for a new one.",
  identity_conflict:
    "This Vanta account is already linked to a different Athlete Houze athlete. Contact support.",
  rejected: "Athlete Houze didn't confirm the link. Ask for a new code and try again.",
  unavailable: "Athlete Houze couldn't be reached. Try again in a few minutes.",
};

export async function linkAthleteHouzeAction(
  formData: FormData
): Promise<AthleteHouzeActionResult> {
  const parsed = LinkSchema.safeParse({
    code: String(formData.get("code") ?? ""),
    consent: formData.get("consent") === "on" || formData.get("consent") === "true",
  });
  if (!parsed.success) {
    return { ok: false, error: "Enter the code and confirm that you want to share." };
  }
  const code = normalizePairingCode(parsed.data.code);
  if (!code) return { ok: false, error: LINK_ERRORS.invalid_input };

  const auth = await requireUser();
  if (!auth) return { ok: false, error: "Session expired. Please sign in again." };

  const limit = checkRateLimit(auth.user.id, RATE_LIMITS.athleteHouzeLink);
  if (!limit.allowed) {
    return { ok: false, error: `Too many tries. Try again in ${limit.retryAfterSec}s.` };
  }

  const config = loadAthleteHouzeLinkConfig();
  if (!config || !sharingAvailable()) {
    return { ok: false, error: "Athlete Houze sharing isn't turned on yet." };
  }

  const eligibility = await loadEligibility(auth.supabase, auth.user.id);
  if (!eligibility.ok) return { ok: false, error: eligibility.message };

  const result = await completeAthleteHouzeLink({
    config,
    connectCode: code,
    vantaAthleteId: auth.user.id,
  });
  if (!result.ok) {
    return { ok: false, error: LINK_ERRORS[result.reason] ?? LINK_ERRORS.rejected };
  }

  const now = new Date().toISOString();
  const admin = getSupabaseAdminClient();
  const { error: writeError } = await admin.from("athlete_houze_links").upsert(
    {
      athlete_id: auth.user.id,
      status: "linked",
      houze_identity_id: result.identityId,
      linked_at: now,
      disconnected_at: null,
    },
    { onConflict: "athlete_id" }
  );
  if (writeError) {
    // Don't leave a link on the Athlete Houze side that Vanta doesn't know about.
    await disconnectAthleteHouzeLink({ config, vantaAthleteId: auth.user.id });
    console.error("[athlete-houze] link write failed:", writeError.message);
    return {
      ok: false,
      error: "The link couldn't be saved, so it was undone. Try again with a new code.",
    };
  }

  return {
    ok: true,
    message:
      "Linked. Your new Vanta assessment results will be shared with Athlete Houze.",
  };
}

export async function disconnectAthleteHouzeAction(
  formData: FormData
): Promise<AthleteHouzeActionResult> {
  const parsed = DisconnectSchema.safeParse({
    confirm: formData.get("confirm") === "on" || formData.get("confirm") === "true",
  });
  if (!parsed.success) {
    return { ok: false, error: "Confirm that you want to stop sharing." };
  }
  const auth = await requireUser();
  if (!auth) return { ok: false, error: "Session expired. Please sign in again." };

  const limit = checkRateLimit(auth.user.id, RATE_LIMITS.athleteHouzeLink);
  if (!limit.allowed) {
    return { ok: false, error: `Too many tries. Try again in ${limit.retryAfterSec}s.` };
  }
  if (!hasSupabaseServiceRoleEnv()) {
    return { ok: false, error: "Sharing settings can't be changed right now." };
  }

  // Stop sending first, so nothing more leaves Vanta even if Athlete Houze
  // can't be reached.
  const admin = getSupabaseAdminClient();
  const { error: writeError } = await admin
    .from("athlete_houze_links")
    .update({ status: "disconnected", disconnected_at: new Date().toISOString() })
    .eq("athlete_id", auth.user.id);
  if (writeError) {
    console.error("[athlete-houze] disconnect write failed:", writeError.message);
    return { ok: false, error: "Sharing couldn't be stopped. Try again." };
  }

  const config = loadAthleteHouzeLinkConfig();
  const remote = config
    ? await disconnectAthleteHouzeLink({ config, vantaAthleteId: auth.user.id })
    : { ok: false };
  return {
    ok: true,
    message: remote.ok
      ? "Sharing stopped. Vanta won't send new results to Athlete Houze."
      : "Sharing stopped on Vanta. Athlete Houze didn't confirm yet; it will stop receiving new results either way.",
  };
}
