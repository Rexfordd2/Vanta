import { readSupabaseUser } from "@/lib/auth/request-user";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { sessionHasAdminRole } from "@/lib/auth/session-role";
import { validateInviteEmail } from "@/lib/coach/invite-validation";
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
  revokeEnrollmentInvitation,
  type EnrollmentInvitationRole,
} from "@/lib/auth/enrollment-invitations";

/**
 * POST /api/internal/enrollment-invite
 *
 * Admin-only operator workflow:
 * - invite coaches (role=coach)
 * - invite athletes (role=athlete) with optional coachId for roster binding
 *
 * Never returns raw invitation tokens. Never creates admin accounts.
 */
export async function POST(request: NextRequest) {
  try {
    if (!isTrustedMutatingOrigin(request)) {
      return untrustedOriginResponse();
    }

    const ip = getClientIp(request);
    const ipLimit = await checkDurableRateLimit(
      `admin-invite-ip:${ip}`,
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

    if (authError || !user || !sessionHasAdminRole(user)) {
      return NextResponse.json(
        { ok: false, error: "Admin authorization required." },
        { status: 403 }
      );
    }

    const adminLimit = await checkDurableRateLimit(
      `admin-invite:${user.id}`,
      DURABLE_AUTH_LIMITS.inviteCreate
    );
    if (!adminLimit.allowed) {
      return rateLimitResponse(adminLimit.retryAfterSec);
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      body = null;
    }

    const record =
      typeof body === "object" && body !== null
        ? (body as Record<string, unknown>)
        : {};

    const action = String(record.action ?? "create").trim();

    if (action === "revoke") {
      const invitationId = String(record.invitationId ?? "").trim();
      if (!invitationId) {
        return NextResponse.json(
          { ok: false, error: "invitationId required." },
          { status: 400 }
        );
      }
      const admin = getSupabaseAdminClient();
      const result = await revokeEnrollmentInvitation(admin, invitationId);
      if (!result.ok) {
        return NextResponse.json(
          { ok: false, error: "Invitation could not be revoked." },
          { status: 409 }
        );
      }
      return NextResponse.json({
        ok: true,
        revoked: true,
        invitationId,
      });
    }

    if (action === "list") {
      const admin = getSupabaseAdminClient();
      const { data, error } = await admin
        .from("enrollment_invitations")
        .select(
          "id, role, status, delivery_status, delivery_error_code, expires_at, created_at, accepted_at, revoked_at, invited_by, team_id"
        )
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) {
        return NextResponse.json(
          { ok: false, error: "Could not load invitations." },
          { status: 500 }
        );
      }
      // Emails intentionally omitted from list responses (operator UI shows role/status only).
      return NextResponse.json({ ok: true, invitations: data ?? [] });
    }

    const roleRaw = String(record.role ?? "").trim();
    if (roleRaw !== "athlete" && roleRaw !== "coach") {
      return NextResponse.json(
        { ok: false, error: "role must be athlete or coach." },
        { status: 400 }
      );
    }
    const role = roleRaw as EnrollmentInvitationRole;

    const validation = validateInviteEmail(record.email);
    if (!validation.ok) {
      return NextResponse.json(
        { ok: false, error: "Enter a valid email address." },
        { status: 400 }
      );
    }

    const appUrl = resolveAuthEmailOrigin(request);
    if (!appUrl) {
      return NextResponse.json(
        {
          ok: false,
          state: "provider_failure",
          error:
            "Invite configuration is incomplete: no trusted application origin is available.",
        },
        { status: 503 }
      );
    }

    const admin = getSupabaseAdminClient();
    let teamId: string | null = null;
    let invitedByCoachId: string | null = null;

    const { data: adminProfile } = await admin
      .from("profiles")
      .select("id")
      .eq("id", user.id)
      .maybeSingle();
    const invitedBy = adminProfile?.id ?? null;

    if (role === "athlete") {
      const coachId = String(record.coachId ?? "").trim();
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          coachId
        )
      ) {
        return NextResponse.json(
          { ok: false, error: "coachId is required for athlete invitations." },
          { status: 400 }
        );
      }
      invitedByCoachId = coachId;
      const { data: coachTeam } = await admin
        .from("team_coaches")
        .select("team_id")
        .eq("coach_id", coachId)
        .eq("is_active", true)
        .order("assigned_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (!coachTeam?.team_id) {
        return NextResponse.json(
          { ok: false, error: "Coach has no active team." },
          { status: 400 }
        );
      }
      teamId = coachTeam.team_id;
    }

    const invitation = await createEnrollmentInvitation(admin, {
      email: validation.email,
      role,
      invitedBy,
      teamId,
      metadata: {
        authority: "admin",
        resend: Boolean(record.resend),
      },
    });

    if (!invitation.ok) {
      return NextResponse.json(
        { ok: false, error: "Could not create invitation." },
        { status: 500 }
      );
    }

    void invitation.rawToken;

    const redirectTo =
      role === "athlete" && invitedByCoachId
        ? `${appUrl}/invite/complete?coach=${invitedByCoachId}`
        : `${appUrl}/invite/complete`;

    const { data: inviteData, error: inviteError } =
      await admin.auth.admin.inviteUserByEmail(validation.email, {
        redirectTo,
        data: {
          role,
          ...(invitedByCoachId
            ? { invited_by_coach_id: invitedByCoachId }
            : {}),
          enrollment_invitation_id: invitation.invitation.id,
        },
      });

    if (inviteError) {
      const lowerMessage = inviteError.message.toLowerCase();
      const errorCode = lowerMessage.includes("already")
        ? "already_registered"
        : lowerMessage.includes("rate")
          ? "rate_limited"
          : "provider_failure";

      await markInvitationDelivery(admin, invitation.invitation.id, {
        status: "provider_failure",
        errorCode,
      });

      console.error(
        "[api/internal/enrollment-invite] inviteUserByEmail error:",
        inviteError.message
      );

      return NextResponse.json(
        {
          ok: false,
          state: "provider_failure",
          invitationId: invitation.invitation.id,
          deliveryStatus: "provider_failure",
          error: "Invite email could not be delivered.",
        },
        { status: 502 }
      );
    }

    if (inviteData?.user?.id) {
      const { error: trustedRoleError } = await admin.auth.admin.updateUserById(inviteData.user.id, {
        app_metadata: {
          role,
          ...(invitedByCoachId
            ? { invited_by_coach_id: invitedByCoachId }
            : {}),
          enrollment_invitation_id: invitation.invitation.id,
        },
      });
      if (trustedRoleError) {
        console.error("[api/internal/enrollment-invite] trusted Auth role stamp failed");
        await markInvitationDelivery(admin, invitation.invitation.id, {
          status: "provider_failure",
          errorCode: "trusted_role_stamp_failed",
          authUserId: inviteData.user.id,
        });
        return NextResponse.json({
          ok: false,
          state: "provider_failure",
          invited: false,
          invitationId: invitation.invitation.id,
          error: "Invitation sent, but trusted enrollment is awaiting operator verification.",
        }, { status: 502 });
      }
      await markInvitationDelivery(admin, invitation.invitation.id, {
        status: "sent",
        authUserId: inviteData.user.id,
      });
    } else {
      await markInvitationDelivery(admin, invitation.invitation.id, {
        status: "provider_failure",
        errorCode: "auth_user_not_confirmed",
      });
      return NextResponse.json({
        ok: false,
        state: "provider_failure",
        invited: false,
        invitationId: invitation.invitation.id,
        error: "Auth enrollment could not be verified.",
      }, { status: 502 });
    }

    return NextResponse.json({
      ok: true,
      invited: true,
      role,
      invitationId: invitation.invitation.id,
      deliveryStatus: "sent",
      expiresAt: invitation.invitation.expires_at,
      message: "Invitation sent through the production Auth email path.",
    });
  } catch (error) {
    console.error("[api/internal/enrollment-invite] unexpected:", error);
    return NextResponse.json(
      { ok: false, error: "Unexpected failure." },
      { status: 500 }
    );
  }
}
