"use client";

import { useState, useTransition } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { resolveArenaRoomTurnAction } from "@/app/app/arena-party-actions";
import type { ArenaFailedAttemptView } from "@/lib/arena/party-ui";

export function ArenaFailedAttemptCard({ failed }: { failed: ArenaFailedAttemptView }) {
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <Card flush className="border-signal-amber/25">
      <div className="space-y-3 p-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-signal-amber">
          Not scored
        </p>
        <p className="text-sm text-fg-muted">{failed.message}</p>
        <Link
          href={failed.retryHref as Route}
          className={linkButtonClasses({
            variant: "primary",
            fullWidth: true,
            className: "justify-center min-h-12",
          })}
        >
          {failed.roomId ? "Retry from the room" : "Try again"}
        </Link>
        {failed.canTakeNoScore && failed.roomId ? (
          <Button
            type="button"
            variant="ghost"
            className="w-full min-h-12"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const roomId = failed.roomId;
                if (!roomId) return;
                const closed = await resolveArenaRoomTurnAction(roomId, "take_no_score");
                if (!closed.ok) {
                  setNote(closed.error);
                  return;
                }
                router.push(`/app/arena/room/${roomId}` as Route);
              })
            }
          >
            {pending ? "Closing…" : "Take No Score"}
          </Button>
        ) : null}
        {note ? <p className="text-xs text-fg-subtle">{note}</p> : null}
      </div>
    </Card>
  );
}
