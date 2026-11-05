import { readSupabaseUser } from "@/lib/auth/request-user";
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
  checkDurableRateLimit,
  DURABLE_AUTH_LIMITS,
} from "@/lib/server/durable-rate-limit";
import { getClientIp, rateLimitResponse } from "@/lib/server/rate-limit";
import {
  isTrustedMutatingOrigin,
  untrustedOriginResponse,
} from "@/lib/server/request-origin";
import { resolveAuthEmailOrigin } from "@/lib/server/canonical-app-origin";
import {
  createEnrollmentInvitation,
  markInvitationDelivery,
} from "@/lib/auth/enrollment-invitations";
import { deliverClerkEnrollmentInvite } from "@/lib/auth/clerk-invite-delivery";

/**
 * POST /api/invite
 *
 * Allows an authenticated coach to invite an athlete by email.
 * Role is always athlete (server-determined). Creates an enrollment_invitations
 * row and delivers a Clerk invitation. Clerk metadata does not carry the role.
 */
export async function POST(request: NextRequest) {
  try {
    if (!isTrustedMutatingOrigin(request)) {
      return untrustedOriginResponse();
    }

    const ip = getClientIp(request);
    const ipLimit = await checkDurableRateLimit(
      `invite-ip:${ip}`,
      DURABLE_AUTH_LIMITS.inviteCreate
    );
    if (!ipLimit.allowed) {
      return rateLimitResponse(ipLimit.retryAfterSec);
    }

    const supabase = await createSupabaseServerComponentClient();
    const {
      data: { user },
      error: authError,
    } = await readSupabaseUser(supabase);

    if (authError || !user) {
      const response: InviteApiResponse = {
        state: "auth_failure",
        invited: false,
        message: "You must be signed in as a coach to send invites.",
      };
      return NextResponse.json(response, { status: 401 });
    }

    const userLimit = await checkDurableRateLimit(
      `invite-coach:${user.id}`,
      DURABLE_AUTH_LIMITS.inviteCreate
    );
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

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      body = null;
    }

    // Ignore any client-supplied role — athletes only on this route.
    const emailCandidate =
      typeof body === "object" && body !== null && "email" in body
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
    const appUrl = resolveAuthEmailOrigin(request);
    if (!appUrl) {
      const response: InviteApiResponse = {
        state: "provider_failure",
        invited: false,
        message:
          "Invite configuration is incomplete: no trusted application origin is available.",
      };
      return NextResponse.json(response, { status: 503 });
    }
    const admin = getSupabaseAdminClient();

    const { data: coachTeams, error: coachTeamsError } = await supabase
      .from("team_coaches")
      .select("team_id")
      .eq("coach_id", user.id)
      .eq("is_active", true)
      .order("assigned_at", { ascending: true });

    if (coachTeamsError || !coachTeams || coachTeams.length === 0) {
      const response: InviteApiResponse = {
        state: "auth_failure",
        invited: false,
        message: "You need an active team before inviting athletes.",
      };
      return NextResponse.json(response, { status: 403 });
    }

    const primaryTeamId = coachTeams[0]!.team_id;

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

    const invitation = await createEnrollmentInvitation(admin, {
      email: athleteEmail,
      role: "athlete",
      invitedBy: user.id,
      teamId: primaryTeamId,
      metadata: {
        authority: "coach",
        // Never store raw token. Correlation only.
      },
    });

    if (!invitation.ok) {
      const response: InviteApiResponse = {
        state: "unknown_failure",
        invited: false,
        message: "Something unexpected happened. Please try again.",
      };
      return NextResponse.json(response, { status: 500 });
    }

    void invitation.rawToken;

    const delivery = await deliverClerkEnrollmentInvite({
      email: athleteEmail,
      redirectUrl: `${appUrl}/auth/clerk/continue?next=${encodeURIComponent("/invite")}`,
    });

    if (!delivery.ok) {
      await markInvitationDelivery(admin, invitation.invitation.id, {
        status: "provider_failure",
        errorCode: delivery.code,
      });
      const response: InviteApiResponse = {
        state: "provider_failure",
        invited: false,
        message: "Invite email could not be delivered. Try again in a moment.",
      };
      console.error("[api/invite] Clerk invitation error:", delivery.code);
      return NextResponse.json(response, { status: 502 });
    }

    await markInvitationDelivery(admin, invitation.invitation.id, {
      status: "sent",
    });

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
