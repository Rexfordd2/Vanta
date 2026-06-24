"use client";

import { useState } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { attachTrainingGameAttemptToRepAction } from "@/app/app/game-mode-actions";
import { Button } from "@/components/ui/button";
import { FeedbackBanner } from "@/components/ui/feedback-banner";

export interface GameAttemptRecoveryBannerProps {
  repId: string;
  attemptId: string;
  gameModeId?: string | null;
  challengeId?: string | null;
  movementId: string;
}

export function GameAttemptRecoveryBanner({
  repId,
  attemptId,
  gameModeId,
  challengeId,
  movementId,
}: GameAttemptRecoveryBannerProps) {
  const router = useRouter();
  const [status, setStatus] = useState<"idle" | "attaching" | "attached" | "error">("idle");

  const challengeHref =
    gameModeId && challengeId
      ? (`/app/game-modes/${gameModeId}/${challengeId}` as Route)
      : (`/app/game-modes/attempt/${attemptId}` as Route);

  async function handleAttach() {
    setStatus("attaching");
    const linked = await attachTrainingGameAttemptToRepAction({ attemptId, repCaptureId: repId });
    if (!linked.ok) {
      setStatus("error");
      return;
    }
    setStatus("attached");
    router.push(`/app/game-modes/result/${attemptId}` as Route);
  }

  if (status === "attached") return null;

  return (
    <FeedbackBanner tone="warning" role="status">
      <p className="font-medium">Clip graded, but game attempt was not linked.</p>
      <p className="mt-1 text-sm text-fg-subtle">
        Re-attach this rep to your challenge attempt or return to the challenge.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={status === "attaching"}
          onClick={() => void handleAttach()}
        >
          {status === "attaching" ? "Attaching…" : "Attach to attempt"}
        </Button>
        <Link href={challengeHref}>
          <Button type="button" variant="secondary" size="sm">
            Return to challenge
          </Button>
        </Link>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() =>
            router.push(
              `/app/grade?movement=${encodeURIComponent(movementId)}&gameModeId=${encodeURIComponent(gameModeId ?? "")}&challengeId=${encodeURIComponent(challengeId ?? "")}&attemptId=${encodeURIComponent(attemptId)}` as Route
            )
          }
        >
          Re-capture for attempt
        </Button>
      </div>
      {status === "error" ? (
        <p className="mt-2 text-xs text-signal-red">Could not attach rep to attempt. Try again.</p>
      ) : null}
    </FeedbackBanner>
  );
}
