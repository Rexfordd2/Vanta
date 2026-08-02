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
  resolveAuthEmailOrigin,
  shouldUseCanonicalAbsoluteRedirects,
} from "@/lib/server/canonical-app-origin";
import { sanitizeInternalRedirect } from "@/lib/trust/safe-redirect";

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
      ? (sanitizeInternalRedirect(next, roleHome(role)) as Route)
      : roleHome(role);

  authRedirect(destination);
}

// ─── Sign Up (invite-only — public self-service closed) ──────────────────────

/**
 * Public self-service signup is disabled for controlled invite-only beta.
 * Athletes enroll via coach invitation; coaches enroll via admin invitation.
 * Direct posts to this action are always denied server-side.
 */
export async function signupAction(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const ipHint = String(formData.get("clientHint") ?? "signup").trim() || "signup";

  const {
    checkDurableRateLimit,
    DURABLE_AUTH_LIMITS,
  } = await import("@/lib/server/durable-rate-limit");
  const signupLimit = await checkDurableRateLimit(
    `signup:${email || ipHint}`,
    DURABLE_AUTH_LIMITS.signupAttempt
  );
  if (!signupLimit.allowed) {
    redirect("/signup?error=rate-limited");
  }

  console.info("[auth/signup] public signup denied (invite-only enrollment)");
  redirect("/signup?error=invite-required");
}

// ─── Logout ──────────────────────────────────────────────────────────────────

export async function logoutAction(): Promise<void> {
  const supabase = await createSupabaseServerComponentClient();
  await supabase.auth.signOut();
  redirect("/");
}

// ─── Accept Invite ───────────────────────────────────────────────────────────

/**
 * Called from the /invite page after the invitee fills in their details.
 * By this point the auth/callback route has already exchanged the invite token
 * for a session. Role and email come from the server-side invitation record /
 * app_metadata — never from the browser form.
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

  const {
    checkDurableRateLimit,
    DURABLE_AUTH_LIMITS,
  } = await import("@/lib/server/durable-rate-limit");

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
    hasCoachRoleMetadata: user?.app_metadata?.role === "coach",
    hasInvitedByCoachMetadata: Boolean(user?.app_metadata?.invited_by_coach_id),
  });

  if (sessionError || !user || !user.email) {
    redirect("/invite?error=session-expired");
  }

  const acceptLimit = await checkDurableRateLimit(
    `accept:${user.id}`,
    DURABLE_AUTH_LIMITS.inviteAccept
  );
  if (!acceptLimit.allowed) {
    redirect("/invite?error=rate-limited");
  }

  const inviteRoleRaw = String(user.app_metadata?.role ?? "").trim();
  if (inviteRoleRaw !== "athlete" && inviteRoleRaw !== "coach") {
    logInviteDebug("accept_invite_action_invalid_metadata", {
      userId: user.id,
      inviteRole: inviteRoleRaw,
    });
    redirect("/invite?error=session-expired");
  }
  const inviteRole = inviteRoleRaw as "athlete" | "coach";

  const invitedByCoachIdCandidate = String(
    user.app_metadata?.invited_by_coach_id ?? ""
  ).trim();

  if (inviteRole === "athlete" && !isUuid(invitedByCoachIdCandidate)) {
    logInviteDebug("accept_invite_action_invalid_metadata", {
      userId: user.id,
      inviteRole,
      invitedByCoachIdLooksLikeUuid: false,
    });
    redirect("/invite?error=session-expired");
  }

  const admin = getSupabaseAdminClient();
  const {
    findPendingInvitationForEmail,
    consumeEnrollmentInvitation,
  } = await import("@/lib/auth/enrollment-invitations");

  const pendingInvite = await findPendingInvitationForEmail(
    admin,
    user.email,
    inviteRole
  );

  // When an enrollment_invitations row exists, it is authoritative for role/email.
  if (pendingInvite) {
    if (pendingInvite.role !== inviteRole) {
      redirect("/invite?error=session-expired");
    }
    if (pendingInvite.email !== user.email.trim().toLowerCase()) {
      redirect("/invite?error=session-expired");
    }
  }

  const { error: updateError } = await supabase.auth.updateUser({
    password,
    data: {
      role: inviteRole,
      full_name: fullName,
    },
  });

  if (updateError) {
    logInviteDebug("accept_invite_action_password_update_failed", {
      userId: user.id,
    });
    redirect("/invite?error=update-failed");
  }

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
    role: inviteRole,
    ...(inviteRole === "athlete" && isUuid(invitedByCoachIdCandidate)
      ? { invited_by_coach_id: invitedByCoachIdCandidate }
      : {}),
  };

  const { error: appMetadataError } = await admin.auth.admin.updateUserById(user.id, {
    app_metadata: mergedAppMetadata,
  });
  if (appMetadataError) {
    console.error(
      "[auth/invite] failed to enforce app_metadata:",
      appMetadataError.message
    );
    redirect("/invite?error=update-failed");
  }

  const nameParts = fullName.split(" ");
  const firstName = nameParts[0] ?? fullName;
  const lastName = nameParts.slice(1).join(" ") || null;

  const { error: profileUpsertError } = await admin.from("profiles").upsert(
    {
      id: user.id,
      role: inviteRole,
      email: user.email,
      full_name: fullName,
      onboarding_completed: false,
    },
    { onConflict: "id" }
  );
  if (profileUpsertError) {
    console.error("[auth/invite] profiles upsert failed:", profileUpsertError.message);
    redirect("/invite?error=update-failed");
  }

  if (inviteRole === "athlete") {
    let rosterTeamId: string | null = pendingInvite?.team_id ?? null;

    if (!rosterTeamId && isUuid(invitedByCoachIdCandidate)) {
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

    if (!rosterTeamId) {
      redirect("/invite?error=no-team-for-coach");
    }

    const { error: athleteProfileUpsertError } = await admin
      .from("athlete_profiles")
      .upsert(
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

    // Roster links are invitation-bound and written only here via service role.
    // Authenticated coaches have no INSERT policy on team_athletes (RLS).
    const { error: teamAthleteUpsertError } = await admin.from("team_athletes").upsert(
      {
        team_id: rosterTeamId,
        athlete_id: user.id,
        is_active: true,
        metadata: {
          source: "invite_accept",
          invited_by_coach_id: invitedByCoachIdCandidate || null,
          invitation_id: pendingInvite?.id ?? null,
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
  } else {
    const { error: coachProfileError } = await admin.from("coach_profiles").upsert(
      { id: user.id },
      { onConflict: "id" }
    );
    if (coachProfileError) {
      console.error(
        "[auth/invite] coach_profiles upsert failed:",
        coachProfileError.message
      );
      redirect("/invite?error=update-failed");
    }
    try {
      await ensureDefaultCoachTeam(admin, user.id, `${fullName}'s team`);
    } catch (e) {
      console.error("[auth/invite] default team bootstrap failed:", e);
      redirect("/invite?error=update-failed");
    }
  }

  // Consume invitation only after required profile/roster operations succeed.
  if (pendingInvite) {
    const consumed = await consumeEnrollmentInvitation(admin, {
      invitationId: pendingInvite.id,
      authUserId: user.id,
      email: user.email,
    });
    if (!consumed) {
      // Another concurrent accept may have won; verify final state.
      const { data: after } = await admin
        .from("enrollment_invitations")
        .select("status")
        .eq("id", pendingInvite.id)
        .maybeSingle();
      if (after?.status !== "accepted") {
        console.error("[auth/invite] invitation consume race unresolved");
        redirect("/invite?error=update-failed");
      }
    }
  }

  logInviteDebug("accept_invite_action_success", {
    userId: user.id,
    inviteRole,
    invitedByCoachId:
      inviteRole === "athlete" ? invitedByCoachIdCandidate : null,
  });
  redirect(roleHome(inviteRole));
}

// ─── Password Reset Request ───────────────────────────────────────────────────

export async function requestPasswordResetAction(
  formData: FormData
): Promise<void> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();

  if (!email) {
    redirect("/forgot-password?error=email-required");
  }

  const {
    checkDurableRateLimit,
    DURABLE_AUTH_LIMITS,
  } = await import("@/lib/server/durable-rate-limit");
  const resetLimit = await checkDurableRateLimit(
    `reset:${email}`,
    DURABLE_AUTH_LIMITS.passwordReset
  );
  if (!resetLimit.allowed) {
    // Anti-enumeration: same generic landing even when rate-limited.
    redirect("/login?message=check-email");
  }

  const appOrigin = resolveAuthEmailOrigin();
  if (!appOrigin) {
    console.error(
      "[auth] No trusted auth email origin. Password reset redirect cannot be built safely."
    );
    redirect("/forgot-password?error=app-url-invalid");
  }

  const supabase = await createSupabaseServerComponentClient();

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${appOrigin}/auth/callback?next=/login/reset-password`,
  });

  if (error) {
    // Log but do not reveal whether the email exists. Never log the address.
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
