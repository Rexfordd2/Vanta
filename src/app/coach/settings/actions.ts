"use server";

import { readSupabaseUser } from "@/lib/auth/request-user";

/**
 * Coach Settings — Server Actions
 *
 * Handles profile + password updates for authenticated coaches.
 * Coach profile data spans two tables:
 *   - Supabase auth.users  → password (via supabase.auth.updateUser)
 *   - public.profiles      → full_name
 *   - public.coach_profiles → organization_name, title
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
  const current = String(formData.get("currentPassword") ?? "");
  const next = String(formData.get("newPassword") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");

  if (!current || !next || !confirm) {
    return { ok: false, error: "All three password fields are required." };
  }
  if (next.length < 8) {
    return { ok: false, error: "New password must be at least 8 characters." };
  }
  if (next !== confirm) {
    return { ok: false, error: "New passwords do not match." };
  }
  if (current === next) {
    return { ok: false, error: "New password must differ from the current one." };
  }

  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
    error: authError,
  } = await readSupabaseUser(supabase);

  if (authError || !user) {
    return { ok: false, error: "Session expired. Please sign in again." };
  }

  const { error: signInError } = await supabase.auth.signInWithPassword({
    email: user.email ?? "",
    password: current,
  });

  if (signInError) {
    return { ok: false, error: "Current password is incorrect." };
  }

  const { error: updateError } = await supabase.auth.updateUser({ password: next });
  if (updateError) {
    return { ok: false, error: "Failed to update password. Please try again." };
  }

  return { ok: true, message: "Password updated." };
}
