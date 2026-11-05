"use server";

import { readSupabaseUser } from "@/lib/auth/request-user";

/**
 * Settings — Server Actions
 *
 * Handles profile field updates for authenticated athletes.
 * Sign-in is Clerk. This module does not change passwords.
 * Profile data lives in public.profiles and public.athlete_profiles.
 */

import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getProfileById, upsertProfile } from "@/lib/supabase/repositories/profiles";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ProfileData {
  email: string;
  fullName: string;
  displayName: string;
  firstName: string | null;
  lastName: string | null;
}

export type SettingsActionResult =
  | { ok: true; message: string }
  | { ok: false; error: string };

// ─── Load profile ─────────────────────────────────────────────────────────────

/**
 * Loads the current authenticated user's editable profile fields.
 * Returns null if the user is not authenticated or has no profile row.
 */
export async function getProfileAction(): Promise<ProfileData | null> {
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
    error,
  } = await readSupabaseUser(supabase);

  if (error || !user) return null;

  const profile = await getProfileById(supabase, user.id);
  if (!profile) return null;

  const { data: athleteRow } = await supabase
    .from("athlete_profiles")
    .select("display_name, first_name, last_name")
    .eq("id", user.id)
    .maybeSingle();

  return {
    email: profile.email,
    fullName: profile.full_name,
    displayName: athleteRow?.display_name ?? profile.full_name,
    firstName: athleteRow?.first_name ?? null,
    lastName: athleteRow?.last_name ?? null,
  };
}

// ─── Update profile ───────────────────────────────────────────────────────────

/**
 * Updates display name and full name for the authenticated athlete.
 * Writes to both profiles and athlete_profiles tables.
 */
export async function updateProfileAction(
  formData: FormData
): Promise<SettingsActionResult> {
  const fullName = String(formData.get("fullName") ?? "").trim();
  const displayName = String(formData.get("displayName") ?? "").trim();
  const firstName = String(formData.get("firstName") ?? "").trim() || null;
  const lastName = String(formData.get("lastName") ?? "").trim() || null;

  if (!fullName) {
    return { ok: false, error: "Full name is required." };
  }
  if (!displayName) {
    return { ok: false, error: "Display name is required." };
  }
  if (fullName.length > 100) {
    return { ok: false, error: "Full name must be 100 characters or fewer." };
  }
  if (displayName.length > 60) {
    return { ok: false, error: "Display name must be 60 characters or fewer." };
  }

  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
    error: authError,
  } = await readSupabaseUser(supabase);

  if (authError || !user) {
    return { ok: false, error: "Session expired. Please sign in again." };
  }

  // Update public.profiles
  const profile = await getProfileById(supabase, user.id);
  if (!profile) {
    return { ok: false, error: "Profile not found. Contact support." };
  }

  try {
    await upsertProfile(supabase, {
      ...profile,
      full_name: fullName,
    });
  } catch {
    return { ok: false, error: "Failed to update profile. Please try again." };
  }

  // Upsert athlete_profiles so new accounts created via invite (which may not
  // have a pre-existing athlete_profiles row) also get their display name saved.
  const { error: apError } = await supabase
    .from("athlete_profiles")
    .upsert(
      {
        id: user.id,
        display_name: displayName,
        first_name: firstName,
        last_name: lastName,
      },
      { onConflict: "id" }
    );

  if (apError) {
    return { ok: false, error: "Profile saved but display name update failed." };
  }

  return { ok: true, message: "Profile updated." };
}

export async function changePasswordAction(
  formData: FormData
): Promise<SettingsActionResult> {
  void formData;
  return {
    ok: false,
    error: "Password sign-in is retired. Account access is managed by Clerk.",
  };
}
