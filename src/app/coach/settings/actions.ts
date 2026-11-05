"use server";

import { readSupabaseUser } from "@/lib/auth/request-user";

/**
 * Coach Settings — Server Actions
 *
 * Handles profile updates for authenticated coaches.
 * Sign-in is Clerk. This module does not change passwords.
 * Profile data lives in public.profiles and public.coach_profiles.
 */

import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getProfileById, upsertProfile } from "@/lib/supabase/repositories/profiles";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface CoachProfileData {
  email: string;
  fullName: string;
  organizationName: string | null;
  title: string | null;
}

export type SettingsActionResult =
  | { ok: true; message: string }
  | { ok: false; error: string };

// ─── Load profile ─────────────────────────────────────────────────────────────

export async function getCoachProfileAction(): Promise<CoachProfileData | null> {
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
    error,
  } = await readSupabaseUser(supabase);

  if (error || !user) return null;

  const profile = await getProfileById(supabase, user.id);
  if (!profile) return null;

  const { data: coachRow } = await supabase
    .from("coach_profiles")
    .select("organization_name, title")
    .eq("id", user.id)
    .maybeSingle();

  return {
    email: profile.email,
    fullName: profile.full_name,
    organizationName: coachRow?.organization_name ?? null,
    title: coachRow?.title ?? null,
  };
}

// ─── Update profile ───────────────────────────────────────────────────────────

export async function updateCoachProfileAction(
  formData: FormData
): Promise<SettingsActionResult> {
  const fullName = String(formData.get("fullName") ?? "").trim();
  const organizationName = String(formData.get("organizationName") ?? "").trim() || null;
  const title = String(formData.get("title") ?? "").trim() || null;

  if (!fullName) {
    return { ok: false, error: "Full name is required." };
  }
  if (fullName.length > 100) {
    return { ok: false, error: "Full name must be 100 characters or fewer." };
  }

  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
    error: authError,
  } = await readSupabaseUser(supabase);

  if (authError || !user) {
    return { ok: false, error: "Session expired. Please sign in again." };
  }

  const profile = await getProfileById(supabase, user.id);
  if (!profile) {
    return { ok: false, error: "Profile not found. Contact support." };
  }

  try {
    await upsertProfile(supabase, { ...profile, full_name: fullName });
  } catch {
    return { ok: false, error: "Failed to save name. Please try again." };
  }

  // Upsert coach_profiles so coaches created via manual seeding (without a
  // pre-existing coach_profiles row) also get their org/title saved.
  const { error: cpError } = await supabase
    .from("coach_profiles")
    .upsert(
      {
        id: user.id,
        organization_name: organizationName,
        title,
      },
      { onConflict: "id" }
    );

  if (cpError) {
    return { ok: false, error: "Name saved but org/title update failed." };
  }

  return { ok: true, message: "Profile updated." };
}

// ─── Change password ──────────────────────────────────────────────────────────

export async function changeCoachPasswordAction(
  formData: FormData
): Promise<SettingsActionResult> {
  void formData;
  return {
    ok: false,
    error: "Password sign-in is retired. Account access is managed by Clerk.",
  };
}
