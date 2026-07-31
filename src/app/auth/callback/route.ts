import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { logInviteDebug } from "@/lib/auth/invite-debug";
import { resolveRequestOrigin } from "@/lib/server/canonical-app-origin";
import { sanitizeInternalRedirect } from "@/lib/trust/safe-redirect";

function callbackErrorRedirectPath(
  safeNext: string,
  type: string | null
): string {
  if (safeNext.startsWith("/invite") || type === "invite") {
    return "/invite?error=session-expired";
  }
  if (
    safeNext.startsWith("/login/reset-password") ||
    type === "recovery"
  ) {
    return "/login/reset-password?error=session-expired";
  }
  return "/login?error=auth-callback-failed";
}

function canUseClientHashSessionFallback(
  safeNext: string,
  type: string | null
): boolean {
  if (safeNext.startsWith("/invite")) {
    return true;
  }
  if (safeNext.startsWith("/login/reset-password")) {
    return true;
  }
  return type === "invite" || type === "recovery";
}

function inviteCompletionPath(nextPath: string): string {
  if (!nextPath.startsWith("/invite")) {
    return nextPath;
  }

  try {
    const parsed = new URL(nextPath, "http://local.test");
    parsed.pathname = "/invite/complete";
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return "/invite/complete";
  }
}

/**
 * Auth callback route.
 *
 * Supabase redirects to this URL after:
 *   - Email confirmation (sign-up flow)
 *   - Magic link login
 *   - Invite acceptance (coach → athlete invite)
 *   - Password reset
 *
 * The URL contains a one-time `code` (PKCE) or `token_hash` (email OTP).
 * We exchange it for a session and then redirect the user to their destination.
 *
 * Example incoming URLs:
 *   /auth/callback?code=<pkce-code>&next=/app
 *   /auth/callback?token_hash=<hash>&type=invite&next=/invite?coach=<id>
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  // Preview stays on the Preview deployment; Production uses canonical origin.
  const origin = resolveRequestOrigin(request);

  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");

  // The `next` param carries the final destination after auth.
  // Default to home; it will be resolved to the role-appropriate page by middleware.
  const next = searchParams.get("next") ?? "/";

  // Safety: only allow sanitized relative paths to avoid open-redirect attacks.
  const safeNext = sanitizeInternalRedirect(next, "/");
  const safeDestination = inviteCompletionPath(safeNext);

  const supabase = await createSupabaseServerComponentClient();

  const errorRedirect = callbackErrorRedirectPath(safeNext, type);
  logInviteDebug("auth_callback_initial_request", {
    path: "/auth/callback",
    hasCode: Boolean(code),
    hasTokenHash: Boolean(tokenHash),
    type: type ?? null,
    safeNext,
    safeDestination,
  });

  if (code) {
    // PKCE flow (sign-up confirmation, OAuth, magic link)
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      console.error("[auth/callback] exchangeCodeForSession error:", error.message);
      return NextResponse.redirect(new URL(errorRedirect, origin));
    }
  } else if (tokenHash && type) {
    // OTP / invite flow
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: type as EmailOtpType,
    });
    if (error) {
      console.error("[auth/callback] verifyOtp error:", error.message);
      return NextResponse.redirect(new URL(errorRedirect, origin));
    }
  } else {
    /**
     * Neither code nor token in query params.
     *
     * Supabase email links may deliver access tokens in URL fragments
     * (`#access_token=...`). Fragments are browser-only and never reach this
     * server route, so we cannot exchange them here.
     *
     * For invite and recovery flows, pass through to the intended page so a
     * client-side session hydrator can process hash tokens.
     */
    if (canUseClientHashSessionFallback(safeNext, type)) {
      return NextResponse.redirect(new URL(safeDestination, origin));
    }
    return NextResponse.redirect(new URL(errorRedirect, origin));
  }

  return NextResponse.redirect(new URL(safeDestination, origin));
}
