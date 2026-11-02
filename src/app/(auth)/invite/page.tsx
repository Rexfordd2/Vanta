import { readSupabaseUser } from "@/lib/auth/request-user";
import Link from "next/link";
import { BRAND, COPY } from "@/config/brand";
import { linkButtonClasses } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Badge } from "@/components/ui/badge";
import { InviteAcceptSubmitButton } from "@/components/auth/invite-accept-submit";
import { acceptInviteAction } from "../actions";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { logInviteDebug } from "@/lib/auth/invite-debug";

import { parseSafeReturnPath } from "@/lib/trust/safe-redirect";

export const metadata = { title: "You're Invited" };

interface Props {
  searchParams: Promise<{
    coach?: string;
    error?: string;
    invite_uid?: string;
    next?: string;
  }>;
}

export default async function InvitePage({ searchParams }: Props) {
  const { coach, error, invite_uid: inviteUserIdFromComplete, next } = await searchParams;
  const safeNext = parseSafeReturnPath(next);

  // Check whether the athlete arrived here with a valid session.
  // The auth/callback route exchanges the OTP token before redirecting here.
  let hasSession = false;
  let userId: string | null = null;
  let userEmail: string | null = null;
  let hasAthleteRoleMetadata = false;
  let hasInvitedByCoachMetadata = false;
  try {
    const supabase = await createSupabaseServerComponentClient();
    const {
      data: { user },
    } = await readSupabaseUser(supabase);
    hasSession = !!user;
    userId = user?.id ?? null;
    userEmail = user?.email ?? null;
    hasAthleteRoleMetadata = user?.app_metadata?.role === "athlete";
    hasInvitedByCoachMetadata = Boolean(user?.app_metadata?.invited_by_coach_id);
  } catch {
    // Supabase env not available (e.g., demo mode). Treat as no session.
  }

  logInviteDebug("invite_server_render", {
    path: "/invite",
    coachParamPresent: Boolean(coach),
    errorParamPresent: Boolean(error),
    hasSession,
    userId,
    userEmail,
    inviteUserIdFromComplete: inviteUserIdFromComplete ?? null,
    inviteServerUserMatchesInviteUser:
      Boolean(userId) &&
      Boolean(inviteUserIdFromComplete) &&
      userId === inviteUserIdFromComplete,
    hasAthleteRoleMetadata,
    hasInvitedByCoachMetadata,
  });

  return (
    <>
      <Badge variant="success" className="mb-6">
        Invitation
      </Badge>
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-vanta-white mb-2">
          {COPY.auth.inviteTitle}
        </h1>
        <p className="text-vanta-smoke text-sm">
          {coach ? (
            <>
              Your coach has invited you to {BRAND.name}.{" "}
              {COPY.auth.inviteSubtitle}
            </>
          ) : (
            COPY.auth.inviteSubtitle
          )}
        </p>
      </div>

      {error && (
        <div
          className="mb-4 p-3 border border-signal-red/40 rounded-sm bg-signal-red/10"
          role="alert"
          aria-live="assertive"
        >
          <p className="text-signal-red text-sm">
            {error === "session-expired"
              ? "Your invite link has expired. Ask your coach or operator to resend it."
              : error === "fields-required"
                ? "Name and password are required."
                : error === "password-too-short"
                  ? "Password must be at least 8 characters."
                  : error === "password-invalid"
                    ? "That password does not meet requirements. Choose a stronger password and try again."
                    : error === "password-update-failed"
                      ? "We could not save your password. Check your connection and try again."
                      : error === "invitation-expired"
                        ? "This invitation has expired. Ask your coach or operator to resend it."
                        : error === "invitation-revoked"
                          ? "This invitation is no longer valid. Ask your coach or operator for a new invite."
                          : error === "invitation-invalid"
                            ? "This invitation could not be verified. Ask for a new invite."
                            : error === "enrollment-retry"
                              ? "Enrollment did not finish. Your invitation is still available — try again."
                              : error === "update-failed"
                                ? "We could not finish setup. Try again, or ask for a new invite."
                                : error === "no-team-for-coach"
                                  ? "Your coach’s workspace is missing a team. Ask them to contact support."
                                  : error === "rate-limited"
                                    ? "Too many attempts. Wait a minute and try again."
                                    : "Something went wrong. Please try again."}
          </p>
        </div>
      )}

      {hasSession ? (
        <form action={acceptInviteAction} className="flex flex-col gap-4">
          {safeNext ? <input type="hidden" name="next" value={safeNext} /> : null}
          <FormField
            id="fullName"
            name="fullName"
            label="Your name"
            autoComplete="name"
            required
            placeholder="First Last"
          />

          <FormField
            id="password"
            name="password"
            label="Set a password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            placeholder="Min. 8 characters"
          />

          <InviteAcceptSubmitButton />
        </form>
      ) : (
        <div className="border border-vanta-steel rounded-sm p-6 text-center">
          <p className="text-vanta-ash text-sm mb-4">
            No valid invite session found. Ask your coach to resend the invite
            link, or sign in if you already have an account.
          </p>
          <Link
            href={safeNext ? `/login?next=${encodeURIComponent(safeNext)}` : "/login"}
            className={linkButtonClasses({ variant: "secondary", size: "sm" })}
          >
            Sign In Instead
          </Link>
        </div>
      )}
    </>
  );
}
