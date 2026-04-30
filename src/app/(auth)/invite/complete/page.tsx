"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { logInviteDebug } from "@/lib/auth/invite-debug";

function buildInvitePath(coachId: string | null, error?: string): string {
  const url = new URL("/invite", window.location.origin);
  if (coachId) {
    url.searchParams.set("coach", coachId);
  }
  if (error) {
    url.searchParams.set("error", error);
  }
  return `${url.pathname}${url.search}`;
}

export default function InviteCompletePage() {
  const searchParams = useSearchParams();
  const coach = useMemo(() => searchParams.get("coach"), [searchParams]);
  const [message, setMessage] = useState("Finishing invite sign-in. One moment...");

  useEffect(() => {
    let cancelled = false;

    const redirectToInvite = (error?: string) => {
      const destination = buildInvitePath(coach, error);
      logInviteDebug("invite_complete_redirect", {
        destination,
        hasError: Boolean(error),
      });
      window.location.replace(destination);
    };

    const completeInviteSession = async () => {
      const currentUrl = new URL(window.location.href);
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
        redirectToInvite("session-expired");
        return;
      }

      const supabase = getSupabaseBrowserClient();
      const { error: setSessionError } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });

      logInviteDebug("invite_complete_set_session", {
        setSessionSucceeded: !setSessionError,
      });

      if (setSessionError) {
        setMessage("Invite session has expired.");
        redirectToInvite("session-expired");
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
        userId: session?.user?.id ?? null,
        userEmail: session?.user?.email ?? null,
      });

      if (getSessionError || !session?.user) {
        setMessage("Invite session has expired.");
        redirectToInvite("session-expired");
        return;
      }

      if (!cancelled) {
        redirectToInvite();
      }
    };

    void completeInviteSession();

    return () => {
      cancelled = true;
    };
  }, [coach]);

  return (
    <>
      <Badge variant="success" className="mb-6">
        Invitation
      </Badge>
      <div className="border border-vanta-steel rounded-sm p-6 bg-vanta-obsidian/60">
        <p className="text-vanta-ash text-sm">{message}</p>
      </div>
    </>
  );
}

