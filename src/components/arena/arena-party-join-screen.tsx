"use client";

import { useState, useTransition } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import type { ArenaPartyPreviewView } from "@/app/app/arena-party-actions";
import { joinArenaPartyAction } from "@/app/app/arena-party-actions";
import { track } from "@/lib/analytics";

function loginHref(code: string): Route {
  return `/login?next=${encodeURIComponent(`/party/${code}`)}` as Route;
}

export function ArenaPartyJoinScreen({
  code,
  preview,
  error,
  loggedIn,
  showHeader = true,
}: {
  code: string;
  preview: ArenaPartyPreviewView | null;
  error: string | null;
  loggedIn: boolean;
  showHeader?: boolean;
}) {
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <>
      {showHeader ? (
        <AthleteHeader title="Play together" back={{ href: "/" as Route, label: "Vanta" }} />
      ) : null}
      <main className={athleteMainStack()}>
        {error ? (
          <Card flush className="border-signal-red/30">
            <p className="p-5 text-sm text-signal-red">{error}</p>
          </Card>
        ) : null}
        {preview ? (
          <>
            <Card flush accent="red">
              <div className="space-y-3 p-5 sm:p-6">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
                  {preview.gameLabel}
                </p>
                <h1 className="font-mono text-2xl font-bold uppercase tracking-[0.12em] text-fg">
                  {preview.hostLabel} opened a room
                </h1>
                <p className="text-sm text-fg-muted">{preview.formatLabel}</p>
                <p className="text-sm text-fg-subtle">{preview.formatDetail}</p>
                <p className="text-xs text-fg-subtle">
                  {preview.memberCount}/{preview.capacity} joined
                </p>
              </div>
            </Card>
            <Card flush>
              <div className="space-y-2 p-5">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                  Rules
                </p>
                <p className="text-sm text-fg">{preview.rulesLabel}</p>
              </div>
            </Card>
            {loggedIn ? (
              <Button
                type="button"
                variant="primary"
                className="w-full min-h-12"
                disabled={pending || !preview.canJoin}
                onClick={() =>
                  startTransition(async () => {
                    const joined = await joinArenaPartyAction(code);
                    if (!joined.ok) {
                      setNote(joined.error);
                      return;
                    }
                    track("arena_party_joined", {});
                    router.push(`/app/arena/room/${joined.roomId}` as Route);
                  })
                }
              >
                {pending ? "Joining…" : preview.canJoin ? "Join" : "Room closed"}
              </Button>
            ) : (
              <Link
                href={loginHref(code)}
                className={linkButtonClasses({
                  variant: "primary",
                  fullWidth: true,
                  className: "justify-center min-h-12",
                })}
              >
                Join
              </Link>
            )}
            {note ? <p className="text-sm text-signal-red">{note}</p> : null}
          </>
        ) : null}
      </main>
    </>
  );
}
