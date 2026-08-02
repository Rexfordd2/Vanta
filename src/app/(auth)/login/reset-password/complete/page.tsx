"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

function buildResetPasswordPath(error?: string): string {
  const url = new URL("/login/reset-password", window.location.origin);
  if (error) {
    url.searchParams.set("error", error);
  }
  return `${url.pathname}${url.search}`;
}

export default function ResetPasswordCompletePage() {
  const [message, setMessage] = useState(
    "Finishing password reset. One moment..."
  );

  useEffect(() => {
    let cancelled = false;

    const redirectToReset = (error?: string) => {
      window.location.replace(buildResetPasswordPath(error));
    };

    const completeRecoverySession = async () => {
      const hashValue = window.location.hash.startsWith("#")
        ? window.location.hash.slice(1)
        : window.location.hash;
      const hashParams = new URLSearchParams(hashValue);

      const accessToken = hashParams.get("access_token");
      const refreshToken = hashParams.get("refresh_token");
      const errorCode = hashParams.get("error_code");

      if (errorCode) {
        setMessage("Password reset link has expired.");
        redirectToReset("session-expired");
        return;
      }

      const supabase = getSupabaseBrowserClient();

      if (accessToken && refreshToken) {
        await supabase.auth.signOut({ scope: "local" });
        const { error: setSessionError } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });

        if (setSessionError) {
          setMessage("Password reset link has expired.");
          redirectToReset("session-expired");
          return;
        }
      }

      const {
        data: { session },
        error: getSessionError,
      } = await supabase.auth.getSession();

      if (getSessionError || !session?.user) {
        setMessage("Password reset session could not be established.");
        redirectToReset("session-expired");
        return;
      }

      if (!cancelled) {
        redirectToReset();
      }
    };

    void completeRecoverySession();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <div className="mb-4">
        <h1 className="text-2xl font-bold text-vanta-white">
          Finishing password reset
        </h1>
      </div>
      <div className="border border-vanta-steel rounded-sm p-6 bg-vanta-obsidian/60">
        <p className="text-vanta-ash text-sm" aria-live="polite">
          {message}
        </p>
      </div>
    </>
  );
}
