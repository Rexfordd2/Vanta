"use server";

import type { Route } from "next";
import { redirect } from "next/navigation";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { EmailOtpType } from "@supabase/supabase-js";
import type { UserRole } from "@/lib/supabase/database.types";
import { logInviteDebug } from "@/lib/auth/invite-debug";
import { ensureDefaultCoachTeam } from "@/lib/auth/coach-team-bootstrap";
import { getSessionRole } from "@/lib/auth/session-role";
import {
  buildCanonicalAbsoluteUrl,
  shouldUseCanonicalAbsoluteRedirects,
} from "@/lib/server/canonical-app-origin";

function authRedirect(destination: Route): never {
  if (shouldUseCanonicalAbsoluteRedirects()) {
    redirect(buildCanonicalAbsoluteUrl(destination) as Route);
  }
  redirect(destination);
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

function getConfiguredAppOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

// ─── Login ───────────────────────────────────────────────────────────────────

export async function loginAction(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "").trim();

  if (!email || !password) {
    redirect("/login?error=fields-required");
  }

  const { checkRateLimit, RATE_LIMITS } = await import("@/lib/server/rate-limit");
  const authLimit = checkRateLimit(`login:${email}`, RATE_LIMITS.auth);
  if (!authLimit.allowed) {
    redirect("/login?error=rate-limited");
  }

  const supabase = await createSupabaseServerComponentClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    redirect("/login?error=invalid-credentials");
  }
  // Use the auth response directly to avoid role reads depending on a follow-up
  // cookie round-trip in the same server action.
  const role = getSessionRole(data.user ?? null);

  const { isSafeRelativeRedirect } = await import("@/lib/trust/safe-redirect");
  const destination: Route =
    next && isSafeRelativeRedirect(next)
      ? (next as Route)
      : roleHome(role);

  authRedirect(destination);
}

// ─── Sign Up ─────────────────────────────────────────────────────────────────

export async function signupAction(formData: FormData): Promise<void> {
  const firstName = String(formData.get("firstName") ?? "").trim();
  const lastName = String(formData.get("lastName") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const role = String(formData.get("role") ?? "") as UserRole;

  if (!firstName || !lastName || !email || !password) {
    redirect("/signup?error=fields-required");
  }
  if (password.length < 8) {
    redirect("/signup?error=password-too-short");
  }
  if (role !== "athlete" && role !== "coach") {
    redirect("/signup?error=invalid-role");
  }

  const { checkRateLimit, RATE_LIMITS } = await import("@/lib/server/rate-limit");
  const signupLimit = checkRateLimit(`signup:${email}`, RATE_LIMITS.auth);
  if (!signupLimit.allowed) {
    redirect("/signup?error=rate-limited");
  }

  const {
    YouthSignupSchema,
    buildAthleteTrustSettings,
    mergeAthleteSettingsJson,
  } = await import("@/lib/trust/age-band");

  const youthParsed = YouthSignupSchema.safeParse({
    ageBand: String(formData.get("ageBand") ?? ""),
    guardianEmail: String(formData.get("guardianEmail") ?? ""),
    guardianAttestation:
      formData.get("guardianAttestation") === "on" ||
      formData.get("guardianAttestation") === "true",
    videoDataConsent:
      formData.get("videoDataConsent") === "on" ||
      formData.get("videoDataConsent") === "true",
    termsAccepted:
      formData.get("termsAccepted") === "on" ||
      formData.get("termsAccepted") === "true",
  });

  // Coaches: terms + video/data acknowledgement only (no age band self-gate).
  if (role === "coach") {
    if (!youthParsed.success) {
      const issues = youthParsed.error.issues.map((i) => i.message);
      if (issues.includes("terms_required")) redirect("/signup?error=terms-required");
      if (issues.includes("video_consent_required")) {
        redirect("/signup?error=video-consent-required");
      }
      // Age-band issues are ignored for coaches — re-check terms/consent only.
      const termsOk =
        formData.get("termsAccepted") === "on" ||
        formData.get("termsAccepted") === "true";
      const videoOk =
        formData.get("videoDataConsent") === "on" ||
        formData.get("videoDataConsent") === "true";
      if (!termsOk) redirect("/signup?error=terms-required");
      if (!videoOk) redirect("/signup?error=video-consent-required");
    }
  } else {
    if (!youthParsed.success) {
      const issues = youthParsed.error.issues.map((i) => i.message);
      if (issues.includes("under_13_blocked")) redirect("/signup?error=under-13-blocked");
      if (issues.includes("guardian_email_required")) {
        redirect("/signup?error=guardian-required");
      }
      if (issues.includes("guardian_attestation_required")) {
        redirect("/signup?error=guardian-required");
      }
      if (issues.includes("terms_required")) redirect("/signup?error=terms-required");
      if (issues.includes("video_consent_required")) {
        redirect("/signup?error=video-consent-required");
      }
      redirect("/signup?error=age-band-required");
    }
  }

  const supabase = await createSupabaseServerComponentClient();

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        role,
        full_name: `${firstName} ${lastName}`.trim(),
        first_name: firstName,
        last_name: lastName,
      },
    },
  });

  if (error) {
    const message = (error.message ?? "").toLowerCase();
    const code = String((error as { code?: string | null }).code ?? "").toLowerCase();
    if (message.includes("already registered") || code === "user_already_exists") {
      redirect("/signup?error=already-registered");
    }
    if (
      code === "over_email_send_rate_limit" ||
      message.includes("email rate limit") ||
      message.includes("only request this after")
    ) {
      redirect("/signup?error=email-rate-limit");
    }
    if (code === "email_address_invalid" || message.includes("email_address is invalid")) {
      redirect("/signup?error=invalid-email");
    }
    redirect("/signup?error=signup-failed");
  }

  if (!data.user) {
    redirect("/signup?error=signup-failed");
  }

  // Persist role in app_metadata (admin-controlled, not user-editable) so that
  // middleware and server actions read from a tamper-proof JWT claim.
  const admin = getSupabaseAdminClient();
  await admin.auth.admin.updateUserById(data.user.id, {
    app_metadata: { role },
  });

  // Create profile record immediately so the role is available on first login.
  const fullName = `${firstName} ${lastName}`.trim();

  const { error: profileError } = await admin.from("profiles").upsert(
    {
      id: data.user.id,
      role,
      email,
      full_name: fullName,
      onboarding_completed: false,
    },
    { onConflict: "id" }
  );

  if (profileError) {
    console.error("[auth/signup] profiles upsert failed:", profileError.message);
    await admin.auth.admin.deleteUser(data.user.id);
    redirect("/signup?error=profile-setup-failed");
  }

  if (role === "athlete") {
    const trust = youthParsed.success
      ? buildAthleteTrustSettings(youthParsed.data)
      : null;
    const { error: athleteProfileError } = await admin.from("athlete_profiles").upsert(
      {
        id: data.user.id,
        display_name: fullName,
        first_name: firstName || null,
        last_name: lastName || null,
        settings: trust
          ? mergeAthleteSettingsJson({}, trust)
          : {
              profile_sharing_enabled: false,
              video_sharing_enabled: false,
            },
      },
      { onConflict: "id" }
    );
    if (athleteProfileError) {
      console.error(
        "[auth/signup] athlete_profiles upsert failed:",
        athleteProfileError.message
      );
      await admin.auth.admin.deleteUser(data.user.id);
      redirect("/signup?error=profile-setup-failed");
    }
  } else if (role === "coach") {
    const { error: coachProfileError } = await admin.from("coach_profiles").upsert(
      { id: data.user.id },
      { onConflict: "id" }
    );
    if (coachProfileError) {
      console.error(
        "[auth/signup] coach_profiles upsert failed:",
        coachProfileError.message
      );
      await admin.auth.admin.deleteUser(data.user.id);
      redirect("/signup?error=profile-setup-failed");
    }
    try {
      await ensureDefaultCoachTeam(admin, data.user.id, `${fullName}'s team`);
    } catch (e) {
      console.error("[auth/signup] default team bootstrap failed:", e);
      await admin.auth.admin.deleteUser(data.user.id);
      redirect("/signup?error=profile-setup-failed");
    }
  }

  // If email confirmation is disabled the session is already active.
  if (data.session) {
    redirect(roleHome(role));
  }

  redirect("/login?message=check-email");
}

// ─── Logout ──────────────────────────────────────────────────────────────────

export async function logoutAction(): Promise<void> {
  const supabase = await createSupabaseServerComponentClient();
  await supabase.auth.signOut();
  redirect("/");
}

// ─── Accept Invite ───────────────────────────────────────────────────────────

/**
 * Called from the /invite page after the athlete fills in their details.
 * By this point the auth/callback route has already exchanged the invite token
 * for a session, so we just need to set the password and create the profile.
 */
export async function acceptInviteAction(formData: FormData): Promise<void> {
  const fullName = String(formData.get("fullName") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  logInviteDebug("accept_invite_action_start", {
    path: "/invite",
    fullNameProvided: Boolean(fullName),
    passwordLength: password.length,
  });

  if (!fullName || !password) {
    redirect("/invite?error=fields-required");
  }
  if (password.length < 8) {
    redirect("/invite?error=password-too-short");
  }

  const supabase = await createSupabaseServerComponentClient();

  const {
    data: { user },
    error: sessionError,
  } = await supabase.auth.getUser();
  logInviteDebug("accept_invite_action_get_user", {
    hasSessionError: Boolean(sessionError),
    hasUser: Boolean(user),
    userId: user?.id ?? null,
    userEmail: user?.email ?? null,
    hasAthleteRoleMetadata: user?.app_metadata?.role === "athlete",
    hasInvitedByCoachMetadata: Boolean(user?.app_metadata?.invited_by_coach_id),
  });

  if (sessionError || !user) {
    redirect("/invite?error=session-expired");
  }

  const invitedByCoachIdCandidate = String(
    user.app_metadata?.invited_by_coach_id ?? ""
  ).trim();
  const inviteRole = String(user.app_metadata?.role ?? "").trim();
  if (inviteRole !== "athlete" || !isUuid(invitedByCoachIdCandidate)) {
    logInviteDebug("accept_invite_action_invalid_metadata", {
      userId: user.id,
      inviteRole,
      invitedByCoachIdLooksLikeUuid: isUuid(invitedByCoachIdCandidate),
    });
    redirect("/invite?error=session-expired");
  }

  const { error: updateError } = await supabase.auth.updateUser({
    password,
    data: {
      role: "athlete",
      full_name: fullName,
    },
  });

  if (updateError) {
    logInviteDebug("accept_invite_action_password_update_failed", {
      userId: user.id,
    });
    redirect("/invite?error=update-failed");
  }

  const admin = getSupabaseAdminClient();

  const { data: authUserRow, error: authFetchError } = await admin.auth.admin.getUserById(
    user.id
  );
  if (authFetchError || !authUserRow.user) {
    console.error("[auth/invite] getUserById failed:", authFetchError?.message);
    redirect("/invite?error=update-failed");
  }

  const priorAppMeta = authUserRow.user.app_metadata ?? {};
  const mergedAppMetadata = {
    ...priorAppMeta,
    role: "athlete" as const,
    ...(isUuid(invitedByCoachIdCandidate)
      ? { invited_by_coach_id: invitedByCoachIdCandidate }
      : {}),
  };

  // Persist role in app_metadata (admin-controlled), preserving invite lineage.
  const { error: appMetadataError } = await admin.auth.admin.updateUserById(user.id, {
    app_metadata: mergedAppMetadata,
  });
  if (appMetadataError) {
    console.error(
      "[auth/invite] failed to enforce athlete app_metadata:",
      appMetadataError.message
    );
    redirect("/invite?error=update-failed");
  }

  let rosterTeamId: string | null = null;
  if (isUuid(invitedByCoachIdCandidate)) {
    const { data: coachTeam } = await admin
      .from("team_coaches")
      .select("team_id")
      .eq("coach_id", invitedByCoachIdCandidate)
      .eq("is_active", true)
      .order("assigned_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (!coachTeam?.team_id) {
      console.error(
        "[auth/invite] inviting coach has no active team:",
        invitedByCoachIdCandidate
      );
      redirect("/invite?error=no-team-for-coach");
    }
    rosterTeamId = coachTeam.team_id;
  }

  const nameParts = fullName.split(" ");
  const firstName = nameParts[0] ?? fullName;
  const lastName = nameParts.slice(1).join(" ") || null;

  const { error: profileUpsertError } = await admin.from("profiles").upsert(
    {
      id: user.id,
      role: "athlete",
      email: user.email!,
      full_name: fullName,
      onboarding_completed: false,
    },
    { onConflict: "id" }
  );
  if (profileUpsertError) {
    console.error("[auth/invite] profiles upsert failed:", profileUpsertError.message);
    redirect("/invite?error=update-failed");
  }

  const { error: athleteProfileUpsertError } = await admin.from("athlete_profiles").upsert(
    {
      id: user.id,
      display_name: fullName,
      first_name: firstName,
      last_name: lastName,
    },
    { onConflict: "id" }
  );
  if (athleteProfileUpsertError) {
    console.error(
      "[auth/invite] athlete_profiles upsert failed:",
      athleteProfileUpsertError.message
    );
    redirect("/invite?error=update-failed");
  }

  if (rosterTeamId && isUuid(invitedByCoachIdCandidate)) {
    const { error: teamAthleteUpsertError } = await admin.from("team_athletes").upsert(
      {
        team_id: rosterTeamId,
        athlete_id: user.id,
        is_active: true,
        metadata: {
          source: "invite_accept",
          invited_by_coach_id: invitedByCoachIdCandidate,
        },
      },
      { onConflict: "team_id,athlete_id" }
    );
    if (teamAthleteUpsertError) {
      console.error(
        "[auth/invite] team_athletes upsert failed:",
        teamAthleteUpsertError.message
      );
      redirect("/invite?error=update-failed");
    }
  }

  logInviteDebug("accept_invite_action_success", {
    userId: user.id,
    invitedByCoachId: invitedByCoachIdCandidate,
  });
  redirect("/app");
}

// ─── Password Reset Request ───────────────────────────────────────────────────

export async function requestPasswordResetAction(
  formData: FormData
): Promise<void> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();

  if (!email) {
    redirect("/forgot-password?error=email-required");
  }

  const appOrigin = getConfiguredAppOrigin();
  if (!appOrigin) {
    console.error(
      "[auth] NEXT_PUBLIC_APP_URL missing/malformed. Password reset redirect cannot be built safely."
    );
    redirect("/forgot-password?error=app-url-invalid");
  }

  const supabase = await createSupabaseServerComponentClient();

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${appOrigin}/auth/callback?next=/login/reset-password`,
  });

  if (error) {
    // Log but do not reveal whether the email exists.
    console.error("[auth] resetPasswordForEmail error:", error.message);
  }

  redirect("/login?message=check-email");
}

// ─── Password Update (reset-password page after callback) ────────────────────

/**
 * Called from /login/reset-password after the user arrives via the password-
 * reset email link. By this point auth/callback has already exchanged the OTP
 * and established a session — we just update the password and redirect home.
 */
export async function updatePasswordAction(
  formData: FormData
): Promise<void> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");

  if (!password || !confirm) {
    redirect("/login/reset-password?error=fields-required");
  }
  if (password.length < 8) {
    redirect("/login/reset-password?error=password-too-short");
  }
  if (password !== confirm) {
    redirect("/login/reset-password?error=passwords-mismatch");
  }

  const supabase = await createSupabaseServerComponentClient();

  const {
    data: { user },
    error: sessionError,
  } = await supabase.auth.getUser();

  if (sessionError || !user) {
    redirect("/login/reset-password?error=session-expired");
  }

  const { error: updateError } = await supabase.auth.updateUser({ password });

  if (updateError) {
    console.error("[auth] updateUser password error:", updateError.message);
    redirect("/login/reset-password?error=update-failed");
  }

  const role = getSessionRole(user);
  redirect(roleHome(role));
}

// ─── Internal helper ─────────────────────────────────────────────────────────

function roleHome(role: UserRole | null): Route {
  if (role === "coach") return "/coach";
  if (role === "athlete") return "/app";
  if (role === "admin") return "/internal/dashboard";
  return "/";
}

// Re-export the EmailOtpType so the callback route can use it without
// depending on @supabase/supabase-js directly.
export type { EmailOtpType };
