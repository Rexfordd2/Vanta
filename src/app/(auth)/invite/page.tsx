import Link from "next/link";
import { BRAND, COPY } from "@/config/brand";
import { linkButtonClasses } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge } from "@/components/ui/badge";
import { acceptInviteAction } from "../actions";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { logInviteDebug } from "@/lib/auth/invite-debug";

export const metadata = { title: "You're Invited" };

interface Props {
  searchParams: Promise<{ coach?: string; error?: string; invite_uid?: string }>;
}

export default async function InvitePage({ searchParams }: Props) {
  const { coach, error, invite_uid: inviteUserIdFromComplete } = await searchParams;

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
    } = await supabase.auth.getUser();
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
              ? "Your invite link has expired. Ask your coach to resend it."
              : error === "fields-required"
                ? "Name and password are required."
                : error === "password-too-short"
                  ? "Password must be at least 8 characters."
                  : "Something went wrong. Please try again."}
          </p>
        </div>
      )}

      {hasSession ? (
        <form action={acceptInviteAction} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="fullName" className="label">
              Your name
            </label>
            <input
              id="fullName"
              name="fullName"
              type="text"
              autoComplete="name"
              required
              placeholder="First Last"
              className="w-full px-4 py-3 bg-vanta-obsidian border border-vanta-steel rounded-sm text-vanta-white placeholder:text-vanta-smoke text-sm focus:border-vanta-ash focus:outline-none transition-colors"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="password" className="label">
              Set a password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              placeholder="Min. 8 characters"
              className="w-full px-4 py-3 bg-vanta-obsidian border border-vanta-steel rounded-sm text-vanta-white placeholder:text-vanta-smoke text-sm focus:border-vanta-ash focus:outline-none transition-colors"
            />
          </div>

          <SubmitButton pendingLabel="Setting up…" className="mt-2">
            Accept Invite
          </SubmitButton>
        </form>
      ) : (
        <div className="border border-vanta-steel rounded-sm p-6 text-center">
          <p className="text-vanta-ash text-sm mb-4">
            No valid invite session found. Ask your coach to resend the invite
            link, or sign in if you already have an account.
          </p>
          <Link
            href="/login"
            className={linkButtonClasses({ variant: "secondary", size: "sm" })}
          >
            Sign In Instead
          </Link>
        </div>
      )}
    </>
  );
}
