import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSessionRole } from "@/lib/auth/session-role";
import {
  validateInviteEmail,
  type InviteApiResponse,
} from "@/lib/coach/invite-validation";
import {
  checkRateLimit,
  getClientIp,
  RATE_LIMITS,
  rateLimitResponse,
} from "@/lib/server/rate-limit";
import {
  isTrustedMutatingOrigin,
  untrustedOriginResponse,
} from "@/lib/server/request-origin";

/**
 * POST /api/invite
 *
 * Allows an authenticated coach to invite an athlete by email.
 *
 * Body (JSON):
 *   { email: string }
 *
 * Invite does NOT create a public athlete profile or enable video/profile sharing.
 * Athletes remain private-by-default until they complete onboarding gates.
 *
 * Returns: { invited: true } or { error: string }
 */
export async function POST(request: NextRequest) {
  try {
    if (!isTrustedMutatingOrigin(request)) {
      return untrustedOriginResponse();
    }

    const ip = getClientIp(request);
    const limit = checkRateLimit(ip, RATE_LIMITS.invite);
    if (!limit.allowed) {
      return rateLimitResponse(limit.retryAfterSec);
    }

    // Verify the requester is an authenticated coach.
    const supabase = await createSupabaseServerComponentClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      const response: InviteApiResponse = {
        state: "auth_failure",
        invited: false,
        message: "You must be signed in as a coach to send invites.",
      };
      return NextResponse.json(response, { status: 401 });
    }

    const userLimit = checkRateLimit(`coach:${user.id}`, RATE_LIMITS.invite);
    if (!userLimit.allowed) {
      return rateLimitResponse(userLimit.retryAfterSec);
    }

    if (getSessionRole(user) !== "coach") {
      const response: InviteApiResponse = {
        state: "auth_failure",
        invited: false,
        message: "Only coaches can invite athletes.",
      };
      return NextResponse.json(response, { status: 403 });
    }

    // Parse body.
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      body = null;
    }

    const emailCandidate =
      typeof body === "object" &&
      body !== null &&
      "email" in body
        ? (body as Record<string, unknown>).email
        : null;
    const validation = validateInviteEmail(emailCandidate);

    if (!validation.ok) {
      const response: InviteApiResponse = {
        state: "invalid_email",
        invited: false,
        message: "Enter a valid athlete email address.",
      };
      return NextResponse.json(response, { status: 400 });
    }

    const athleteEmail = validation.email;
    const appUrlRaw = process.env.NEXT_PUBLIC_APP_URL?.trim();
    if (!appUrlRaw) {
      const response: InviteApiResponse = {
        state: "provider_failure",
        invited: false,
        message:
          "Invite configuration is incomplete: NEXT_PUBLIC_APP_URL is missing.",
      };
      return NextResponse.json(response, { status: 503 });
    }
    let appUrl: string;
    try {
      const parsed = new URL(appUrlRaw);
      appUrl = `${parsed.protocol}//${parsed.host}`;
    } catch {
      const response: InviteApiResponse = {
        state: "provider_failure",
        invited: false,
        message:
          "Invite configuration is invalid: NEXT_PUBLIC_APP_URL must be a valid origin URL.",
      };
      return NextResponse.json(response, { status: 503 });
    }
    const admin = getSupabaseAdminClient();

    // Permission gate: coach needs at least one active team.
    const { data: coachTeams, error: coachTeamsError } = await supabase
      .from("team_coaches")
      .select("team_id")
      .eq("coach_id", user.id)
      .eq("is_active", true);

    if (coachTeamsError || !coachTeams || coachTeams.length === 0) {
      const response: InviteApiResponse = {
        state: "auth_failure",
        invited: false,
        message: "You need an active team before inviting athletes.",
      };
      return NextResponse.json(response, { status: 403 });
    }

    // If the athlete already has a profile and is on one of this coach's teams,
    // report an already-connected state before sending a new invite.
    const { data: existingProfile } = await admin
      .from("profiles")
      .select("id")
      .ilike("email", athleteEmail)
      .maybeSingle();

    if (existingProfile?.id) {
      const { data: existingMembership } = await admin
        .from("team_athletes")
        .select("id")
        .eq("athlete_id", existingProfile.id)
        .eq("is_active", true)
        .in(
          "team_id",
          coachTeams.map((team) => team.team_id)
        )
        .limit(1)
        .maybeSingle();

      if (existingMembership) {
        const response: InviteApiResponse = {
          state: "already_connected",
          invited: false,
          message: "This athlete is already on your roster.",
        };
        return NextResponse.json(response, { status: 409 });
      }
    }

    const { data: inviteData, error: inviteError } =
      await admin.auth.admin.inviteUserByEmail(athleteEmail, {
        redirectTo: `${appUrl}/invite/complete?coach=${user.id}`,
        data: {
          role: "athlete",
          invited_by_coach_id: user.id,
        },
      });

    if (inviteError) {
      const lowerMessage = inviteError.message.toLowerCase();

      if (lowerMessage.includes("already")) {
        const response: InviteApiResponse = {
          state: "already_invited",
          invited: false,
          message: "This athlete already has an invite or account.",
        };
        return NextResponse.json(response, { status: 409 });
      }

      const response: InviteApiResponse = {
        state: "provider_failure",
        invited: false,
        message: "Invite email could not be delivered. Try again in a moment.",
      };
      console.error("[api/invite] inviteUserByEmail error:", inviteError.message);
      return NextResponse.json(response, { status: 502 });
    }

    // Write role to app_metadata (admin-controlled, not user-editable) so the
    // invited athlete's JWT carries a tamper-proof authorization claim.
    if (inviteData?.user?.id) {
      const { error: metaError } = await admin.auth.admin.updateUserById(
        inviteData.user.id,
        {
          app_metadata: {
            role: "athlete",
            invited_by_coach_id: user.id,
          },
        }
      );
      if (metaError) {
        console.error("[api/invite] app_metadata update error:", metaError.message);
      }
    }

    const response: InviteApiResponse = {
      state: "success",
      invited: true,
      email: athleteEmail,
      message:
        "Invite sent. The athlete remains private-by-default (no public profile or video sharing).",
    };
    return NextResponse.json(response, { status: 200 });
  } catch (error) {
    console.error("[api/invite] unexpected error:", error);
    const response: InviteApiResponse = {
      state: "unknown_failure",
      invited: false,
      message: "Something unexpected happened. Please try again.",
    };
    return NextResponse.json(response, { status: 500 });
  }
}
