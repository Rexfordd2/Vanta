"use server";

import type { Route } from "next";
import { redirect } from "next/navigation";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { UserRole } from "@/lib/supabase/database.types";
import { logInviteDebug } from "@/lib/auth/invite-debug";
import { readSupabaseUser } from "@/lib/auth/request-user";
import {
  buildCanonicalAbsoluteUrl,
  shouldUseCanonicalAbsoluteRedirects,
} from "@/lib/server/canonical-app-origin";
import {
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

// ─── Login ───────────────────────────────────────────────────────────────────

export async function loginAction(formData: FormData): Promise<void> {
  const next = String(formData.get("next") ?? "").trim();
  loginErrorRedirect("password-login-retired", next);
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
  const clerkConfigured =
    process.env.VITEST !== "true" &&
    Boolean(process.env.CLERK_SECRET_KEY && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
  if (clerkConfigured) {
    try {
      const { auth, clerkClient } = await import("@clerk/nextjs/server");
      const session = await auth();
      if (session.sessionId) {
        const client = await clerkClient();
        await client.sessions.revokeSession(session.sessionId);
      }
    } catch {
      // The redirect still drops the visitor on a public page.
    }
  } else {
    const supabase = await createSupabaseServerComponentClient();
    await supabase.auth.signOut();
  }
  redirect("/");
}

// ─── Accept Invite ───────────────────────────────────────────────────────────

/**
 * Completes enrollment for the verified Clerk profile.
 * The invitation row supplies the role. The browser cannot choose it.
 */
export async function acceptInviteAction(formData: FormData): Promise<void> {
  const fullName = String(formData.get("fullName") ?? "").trim();
  const next = String(formData.get("next") ?? "").trim();
  function inviteFail(code: string): never {
    redirect(withSafeReturnQuery(`/invite?error=${code}`, next) as Route);
  }
  function finishEnrolled(role: UserRole): never {
    authRedirect(sanitizeReturnPath(next, roleHome(role)) as Route);
  }

  if (!fullName) {
    inviteFail("fields-required");
  }

  const {
    checkDurableRateLimit,
    DURABLE_AUTH_LIMITS,
  } = await import("@/lib/server/durable-rate-limit");

  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
    error: sessionError,
  } = await readSupabaseUser(supabase);

  if (sessionError || !user?.email) {
    inviteFail("session-expired");
  }

  const acceptLimit = await checkDurableRateLimit(
    `accept:${user.id}`,
    DURABLE_AUTH_LIMITS.inviteAccept
  );
  if (!acceptLimit.allowed) {
    inviteFail("rate-limited");
  }

  const admin = getSupabaseAdminClient();
  const {
    findPendingInvitationForVerifiedEmail,
    finalizeEnrollmentInvitationAcceptance,
  } = await import("@/lib/auth/enrollment-invitations");

  const pendingInvite = await findPendingInvitationForVerifiedEmail(admin, user.email);
  if (!pendingInvite || (pendingInvite.role !== "athlete" && pendingInvite.role !== "coach")) {
    const sessionRole = user.app_metadata?.role;
    if (sessionRole === "athlete" || sessionRole === "coach" || sessionRole === "admin") {
      const { data: existingProfile } = await admin
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();
      if (existingProfile?.role === sessionRole) {
        finishEnrolled(sessionRole);
      }
    }
    inviteFail("invitation-invalid");
  }

  const inviteRole = pendingInvite.role;
  const finalized = await finalizeEnrollmentInvitationAcceptance(supabase, fullName);

  if (!finalized.ok) {
    logInviteDebug("accept_invite_action_finalize_failed", {
      userId: user.id,
      status: finalized.status,
    });
    if (finalized.status === "expired") inviteFail("invitation-expired");
    if (finalized.status === "revoked") inviteFail("invitation-revoked");
    if (finalized.status === "no_team") inviteFail("no-team-for-coach");
    if (finalized.status === "invalid") inviteFail("invitation-invalid");
    inviteFail("enrollment-retry");
  }

  logInviteDebug("accept_invite_action_success", {
    userId: user.id,
    inviteRole,
    finalizeStatus: finalized.status,
  });
  finishEnrolled(inviteRole);
}

// ─── Password Reset Request ───────────────────────────────────────────────────

export async function requestPasswordResetAction(formData: FormData): Promise<void> {
  void formData;
  redirect("/login?error=password-login-retired");
}

// ─── Password Update (reset-password page after callback) ────────────────────

/**
 * Called from /login/reset-password after the user arrives via the password-
 * reset email link. By this point auth/callback has already exchanged the OTP
 * and established a session — we just update the password and redirect home.
 */
export async function updatePasswordAction(formData: FormData): Promise<void> {
  void formData;
  redirect("/login?error=password-login-retired");
}

// ─── Internal helper ─────────────────────────────────────────────────────────

function roleHome(role: UserRole | null): Route {
  if (role === "coach") return "/coach";
  if (role === "athlete") return "/app";
  if (role === "admin") return "/internal/dashboard";
  return "/";
}
