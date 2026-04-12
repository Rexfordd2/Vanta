import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/invite
 *
 * Allows an authenticated coach to invite an athlete by email.
 *
 * Body (JSON):
 *   { email: string }
 *
 * Flow:
 *   1. Verify the caller is an authenticated coach.
 *   2. Use the Supabase Admin API to generate a one-time invite link for the
 *      athlete's email, embedding the coach's ID in the redirect URL.
 *   3. Supabase sends an email with the invite link (if email provider is
 *      configured). The link points to:
 *        /auth/callback?token_hash=…&type=invite&next=/invite?coach=<coachId>
 *   4. After the callback exchanges the token, the athlete lands on /invite
 *      where they complete their profile (acceptInviteAction).
 *
 * Returns: { invited: true } or { error: string }
 */
export async function POST(request: NextRequest) {
  // Verify the requester is an authenticated coach.
  const supabase = await createSupabaseServerComponentClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const role = user.user_metadata?.role as string | undefined;
  if (role !== "coach") {
    return NextResponse.json(
      { error: "Only coaches can invite athletes." },
      { status: 403 }
    );
  }

  // Parse body.
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const athleteEmail =
    typeof body === "object" &&
    body !== null &&
    "email" in body &&
    typeof (body as Record<string, unknown>).email === "string"
      ? ((body as Record<string, string>).email.trim().toLowerCase())
      : null;

  if (!athleteEmail || !athleteEmail.includes("@")) {
    return NextResponse.json({ error: "A valid email address is required." }, { status: 400 });
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  // Use the admin client to generate an invite link.
  // The admin API sets the user as invited and emails them the link.
  const admin = getSupabaseAdminClient();
  const { error: inviteError } = await admin.auth.admin.inviteUserByEmail(
    athleteEmail,
    {
      redirectTo: `${appUrl}/auth/callback?next=/invite?coach=${user.id}`,
      data: {
        role: "athlete",
        invited_by_coach_id: user.id,
      },
    }
  );

  if (inviteError) {
    // "User already registered" is not necessarily an error — the coach may
    // have already been added to Supabase via seed. Surface a specific message.
    if (inviteError.message.toLowerCase().includes("already")) {
      return NextResponse.json(
        { error: "This email is already registered. The athlete can log in directly." },
        { status: 409 }
      );
    }
    console.error("[api/invite] inviteUserByEmail error:", inviteError.message);
    return NextResponse.json({ error: "Failed to send invite. Please try again." }, { status: 500 });
  }

  return NextResponse.json({ invited: true });
}
