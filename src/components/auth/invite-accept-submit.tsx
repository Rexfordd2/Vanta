"use client";

import { useRef } from "react";
import { track } from "@/lib/analytics";
import { SubmitButton } from "@/components/ui/submit-button";

/** Tracks athlete_invite_accepted when the invite accept form is submitted. */
export function InviteAcceptSubmitButton() {
  const tracked = useRef(false);

  return (
    <SubmitButton
      pendingLabel="Setting up…"
      className="mt-2"
      onClick={() => {
        if (tracked.current) return;
        tracked.current = true;
        const params = new URLSearchParams(window.location.search);
        track("athlete_invite_accepted", {
          hasCoachParam: Boolean(params.get("coach")),
        });
      }}
    >
      Accept Invite
    </SubmitButton>
  );
}
