import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";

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
  const { searchParams, origin } = new URL(request.url);

  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");

  // The `next` param carries the final destination after auth.
  // Default to home; it will be resolved to the role-appropriate page by middleware.
  const next = searchParams.get("next") ?? "/";

  // Safety: only allow relative paths to avoid open-redirect attacks.
  const safeNext =
    next.startsWith("/") && !next.startsWith("//") ? next : "/";

  const supabase = await createSupabaseServerComponentClient();

  if (code) {
    // PKCE flow (sign-up confirmation, OAuth, magic link)
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      console.error("[auth/callback] exchangeCodeForSession error:", error.message);
      return NextResponse.redirect(
        new URL("/login?error=auth-callback-failed", origin)
      );
    }
  } else if (tokenHash && type) {
    // OTP / invite flow
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: type as EmailOtpType,
    });
    if (error) {
      console.error("[auth/callback] verifyOtp error:", error.message);
      return NextResponse.redirect(
        new URL("/login?error=auth-callback-failed", origin)
      );
    }
  } else {
    // Neither code nor token — nothing to exchange.
    return NextResponse.redirect(new URL("/login", origin));
  }

  return NextResponse.redirect(new URL(safeNext, origin));
}
