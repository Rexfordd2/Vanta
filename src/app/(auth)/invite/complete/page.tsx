"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { logInviteDebug } from "@/lib/auth/invite-debug";
import { parseSafeReturnPath } from "@/lib/trust/safe-redirect";

function buildInvitePath(
  coachId: string | null,
  error?: string,
  next?: string | null
): string {
  const url = new URL("/invite", window.location.origin);
  if (coachId) {
    url.searchParams.set("coach", coachId);
  }
  if (error) {
    url.searchParams.set("error", error);
  }
  if (next) {
    const safeNext = parseSafeReturnPath(next);
    if (safeNext) url.searchParams.set("next", safeNext);
  }
  return `${url.pathname}${url.search}`;
}

export default function InviteCompletePage() {
  const [message, setMessage] = useState("Finishing invite sign-in. One moment...");

  useEffect(() => {
    let cancelled = false;
    const currentUrl = new URL(window.location.href);
    const coach = currentUrl.searchParams.get("coach");
    const next = currentUrl.searchParams.get("next");

    const redirectToInvite = (params?: {
      error?: string;
      inviteUserId?: string | null;
    }) => {
      const { error, inviteUserId } = params ?? {};
      const destination = buildInvitePath(coach, error, next);
      const destinationUrl = new URL(destination, window.location.origin);
      if (inviteUserId) {
        destinationUrl.searchParams.set("invite_uid", inviteUserId);
      }
      logInviteDebug("invite_complete_redirect", {
        destination: destinationUrl.pathname,
        hasError: Boolean(error),
        hasInviteUserId: Boolean(inviteUserId),
        hasReturnPath: destinationUrl.searchParams.has("next"),
      });
      window.location.replace(`${destinationUrl.pathname}${destinationUrl.search}`);
    };

    const completeInviteSession = async () => {
      const hashValue = window.location.hash.startsWith("#")
        ? window.location.hash.slice(1)
        : window.location.hash;
      const hashParams = new URLSearchParams(hashValue);

      const accessToken = hashParams.get("access_token");
      const refreshToken = hashParams.get("refresh_token");
      const errorCode = hashParams.get("error_code");

      logInviteDebug("invite_complete_initial_url", {
        path: currentUrl.pathname,
        hasCodeQueryParam: currentUrl.searchParams.has("code"),
        hasTokenHashQueryParam: currentUrl.searchParams.has("token_hash"),
        hasAccessTokenHashParam: Boolean(accessToken),
        hasRefreshTokenHashParam: Boolean(refreshToken),
        hasErrorCodeHashParam: Boolean(errorCode),
      });

      if (!accessToken || !refreshToken) {
        setMessage("Invite session could not be established.");
        redirectToInvite({ error: "session-expired" });
        return;
      }

      const supabase = getSupabaseBrowserClient();
      const {
        data: { session: existingSession },
        error: existingSessionError,
      } = await supabase.auth.getSession();
      logInviteDebug("invite_complete_existing_session", {
        hasSessionReadError: Boolean(existingSessionError),
        existingSessionHasUser: Boolean(existingSession?.user),
        existingSessionUserId: existingSession?.user?.id ?? null,
        existingSessionUserEmail: existingSession?.user?.email ?? null,
      });

      const { error: signOutError } = await supabase.auth.signOut({
        scope: "local",
      });
      logInviteDebug("invite_complete_local_signout", {
        signOutSucceeded: !signOutError,
      });

      const { error: setSessionError } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });

      logInviteDebug("invite_complete_set_session", {
        setSessionSucceeded: !setSessionError,
      });

      if (setSessionError) {
        setMessage("Invite session has expired.");
        redirectToInvite({ error: "session-expired" });
        return;
      }

      const {
        data: { session },
        error: getSessionError,
      } = await supabase.auth.getSession();

      const cookieNames = document.cookie
        .split(";")
        .map((entry) => entry.trim().split("=")[0] ?? "")
        .filter(Boolean);
      const hasSupabaseCookie = cookieNames.some((cookieName) =>
        cookieName.includes("sb-")
      );

      logInviteDebug("invite_complete_get_session", {
        getSessionSucceeded: !getSessionError,
        getSessionHasUser: Boolean(session?.user),
        hasSupabaseCookie,
        inviteSessionUserId: session?.user?.id ?? null,
        inviteSessionUserEmail: session?.user?.email ?? null,
        inviteSessionHasAthleteRoleMetadata: session?.user?.app_metadata?.role === "athlete",
        inviteSessionHasInvitedByCoachMetadata: Boolean(
          session?.user?.app_metadata?.invited_by_coach_id
        ),
      });

      if (getSessionError || !session?.user) {
        setMessage("Invite session has expired.");
        redirectToInvite({ error: "session-expired" });
        return;
      }

      if (!cancelled) {
        redirectToInvite({ inviteUserId: session.user.id });
      }
    };

    void completeInviteSession();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <Badge variant="success" className="mb-6">
        Invitation
      </Badge>
      <div className="mb-4">
        <h1 className="text-2xl font-bold text-vanta-white">Finishing your invite</h1>
      </div>
      <div className="border border-vanta-steel rounded-sm p-6 bg-vanta-obsidian/60">
        <p className="text-vanta-ash text-sm" aria-live="polite">
          {message}
        </p>
      </div>
    </>
  );
}

