"use server";

import type { Route } from "next";
import { redirect } from "next/navigation";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { EmailOtpType } from "@supabase/supabase-js";
import type { UserRole } from "@/lib/supabase/database.types";
import { logInviteDebug } from "@/lib/auth/invite-debug";
import { getSessionRole } from "@/lib/auth/session-role";
import {
  buildCanonicalAbsoluteUrl,
  resolveAuthEmailOrigin,
  shouldUseCanonicalAbsoluteRedirects,
} from "@/lib/server/canonical-app-origin";
import {
  parseSafeReturnPath,
  sanitizeReturnPath,
  withSafeReturnQuery,
} from "@/lib/trust/safe-redirect";

function loginErrorRedirect(code: string, next: string): never {
  redirect(withSafeReturnQuery(`/login?error=${code}`, next) as Route);
}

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
    loginErrorRedirect("fields-required", next);
  }

  const { checkRateLimit, RATE_LIMITS } = await import("@/lib/server/rate-limit");
  const authLimit = checkRateLimit(`login:${email}`, RATE_LIMITS.auth);
  if (!authLimit.allowed) {
    loginErrorRedirect("rate-limited", next);
  }

  const supabase = await createSupabaseServerComponentClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    loginErrorRedirect("invalid-credentials", next);
  }
  // Use the auth response directly to avoid role reads depending on a follow-up
  // cookie round-trip in the same server action.
  const role = getSessionRole(data.user ?? null);
  const userId = data.user?.id;

  if (userId && (role === "athlete" || role === "coach")) {
    const enrolledInJwt = data.user?.app_metadata?.enrollment_complete === true;
    if (!enrolledInJwt) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("id")
        .eq("id", userId)
        .maybeSingle();
      if (!profile?.id) {
        authRedirect(withSafeReturnQuery("/invite", next) as Route);
      }
    }
  }

  const destination = (parseSafeReturnPath(next) ?? roleHome(role)) as Route;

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
 *
 * Ordering:
 *   1) password setup (Auth API; no application enrollment writes on failure)
 *   2) atomic DB finalization RPC (profile/roster/team + invitation consume)
 *   3) app_metadata enrollment marker (Auth API; read-back recovers if lost)
 */
export async function acceptInviteAction(formData: FormData): Promise<void> {
  const fullName = String(formData.get("fullName") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "").trim();
  function inviteFail(code: string): never {
    redirect(withSafeReturnQuery(`/invite?error=${code}`, next) as Route);
  }
  function finishEnrolled(role: UserRole): never {
    authRedirect(sanitizeReturnPath(next, roleHome(role)) as Route);
  }
  logInviteDebug("accept_invite_action_start", {
    path: "/invite",
    fullNameProvided: Boolean(fullName),
    passwordLength: password.length,
    hasReturnPath: Boolean(parseSafeReturnPath(next)),
  });

  if (!fullName || !password) {
    inviteFail("fields-required");
  }
  if (password.length < 8) {
    inviteFail("password-too-short");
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
    inviteFail("session-expired");
  }

  const acceptLimit = await checkDurableRateLimit(
    `accept:${user.id}`,
    DURABLE_AUTH_LIMITS.inviteAccept
  );
  if (!acceptLimit.allowed) {
    inviteFail("rate-limited");
  }

  const inviteRoleRaw = String(user.app_metadata?.role ?? "").trim();
  if (inviteRoleRaw !== "athlete" && inviteRoleRaw !== "coach") {
    logInviteDebug("accept_invite_action_invalid_metadata", {
      userId: user.id,
      inviteRole: inviteRoleRaw,
    });
    inviteFail("session-expired");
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
    inviteFail("session-expired");
  }

  const admin = getSupabaseAdminClient();
  const {
    findPendingInvitationForEmail,
    finalizeEnrollmentInvitationAcceptance,
  } = await import("@/lib/auth/enrollment-invitations");

  const pendingInvite = await findPendingInvitationForEmail(
    admin,
    user.email,
    inviteRole
  );

  // When an enrollment_invitations row exists, it is authoritative for role/email.
  if (pendingInvite) {
    if (pendingInvite.role !== inviteRole) {
      inviteFail("session-expired");
    }
    if (pendingInvite.email !== user.email.trim().toLowerCase()) {
      inviteFail("session-expired");
    }
  } else {
    // Reload / lost-response recovery: enrollment may already be complete.
    const { data: existingProfile } = await admin
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();
    if (existingProfile?.role === inviteRole) {
      logInviteDebug("accept_invite_action_already_enrolled", {
        userId: user.id,
        inviteRole,
      });
      finishEnrolled(inviteRole);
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
    const message = (updateError.message ?? "").toLowerCase();
    const samePassword =
      message.includes("different from the old password") ||
      message.includes("same as the old password") ||
      message.includes("should be different");
    if (!samePassword) {
      logInviteDebug("accept_invite_action_password_update_failed", {
        userId: user.id,
      });
      if (
        message.includes("password") &&
        (message.includes("weak") ||
          message.includes("least") ||
          message.includes("characters") ||
          message.includes("pwned") ||
          message.includes("compromised"))
      ) {
        inviteFail("password-invalid");
      }
      inviteFail("password-update-failed");
    }
  }

  // Atomic enrollment: profile + role rows + roster/team + invitation consume.
  const finalized = await finalizeEnrollmentInvitationAcceptance(
    supabase,
    fullName
  );

  if (!finalized.ok) {
    logInviteDebug("accept_invite_action_finalize_failed", {
      userId: user.id,
      status: finalized.status,
    });
    if (finalized.status === "expired") {
      inviteFail("invitation-expired");
    }
    if (finalized.status === "revoked") {
      inviteFail("invitation-revoked");
    }
    if (finalized.status === "no_team") {
      inviteFail("no-team-for-coach");
    }
    if (finalized.status === "invalid") {
      inviteFail("invitation-invalid");
    }
    inviteFail("enrollment-retry");
  }

  const { data: authUserRow, error: authFetchError } =
    await admin.auth.admin.getUserById(user.id);
  if (authFetchError || !authUserRow.user) {
    console.error("[auth/invite] getUserById failed:", authFetchError?.message);
    // Enrollment already committed — send user to role home rather than false failure.
    finishEnrolled(inviteRole);
  }

  const priorAppMeta = authUserRow.user.app_metadata ?? {};
  const mergedAppMetadata = {
    ...priorAppMeta,
    role: inviteRole,
    enrollment_complete: true,
    ...(inviteRole === "athlete" && isUuid(invitedByCoachIdCandidate)
      ? { invited_by_coach_id: invitedByCoachIdCandidate }
      : {}),
  };

  const { error: appMetadataError } = await admin.auth.admin.updateUserById(
    user.id,
    {
      app_metadata: mergedAppMetadata,
    }
  );
  if (appMetadataError) {
    console.error(
      "[auth/invite] failed to stamp enrollment_complete metadata:",
      appMetadataError.message
    );
    // DB enrollment already succeeded; do not surface a false update-failed.
  }

  logInviteDebug("accept_invite_action_success", {
    userId: user.id,
    inviteRole,
    finalizeStatus: finalized.status,
    invitedByCoachId:
      inviteRole === "athlete" ? invitedByCoachIdCandidate : null,
  });
  finishEnrolled(inviteRole);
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
