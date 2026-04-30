"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

interface InviteSessionHydratorProps {
  hasSession: boolean;
}

export function InviteSessionHydrator({
  hasSession,
}: InviteSessionHydratorProps) {
  const [isHydrating, setIsHydrating] = useState(false);

  useEffect(() => {
    if (hasSession || typeof window === "undefined") {
      return;
    }

    const hash = window.location.hash.startsWith("#")
      ? window.location.hash.slice(1)
      : window.location.hash;
    if (!hash) {
      return;
    }

    const hashParams = new URLSearchParams(hash);
    const accessToken = hashParams.get("access_token");
    const refreshToken = hashParams.get("refresh_token");

    if (!accessToken || !refreshToken) {
      return;
    }

    setIsHydrating(true);

    const redirectWithError = () => {
      const url = new URL(window.location.href);
      url.hash = "";
      url.searchParams.set("error", "session-expired");
      window.location.replace(url.toString());
    };

    const hydrate = async () => {
      try {
        const supabase = getSupabaseBrowserClient();
        const { error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });

        if (error) {
          redirectWithError();
          return;
        }

        const url = new URL(window.location.href);
        url.hash = "";
        url.searchParams.delete("error");
        window.location.replace(url.toString());
      } catch {
        redirectWithError();
      }
    };

    void hydrate();
  }, [hasSession]);

  if (!isHydrating) {
    return null;
  }

  return (
    <div
      className="mb-4 p-3 border border-vanta-steel rounded-sm bg-vanta-obsidian/60"
      role="status"
      aria-live="polite"
    >
      <p className="text-vanta-ash text-sm">
        Finishing invite sign-in. One moment...
      </p>
    </div>
  );
}
