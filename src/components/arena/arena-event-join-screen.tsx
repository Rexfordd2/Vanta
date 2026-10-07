"use client";

import { useState, useTransition } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { COPY } from "@/config/brand";
import type { ArenaEventPreviewView } from "@/app/app/arena-event-actions";
import { joinArenaEventAction } from "@/app/app/arena-event-actions";

function loginHref(code: string): Route {
  return `/login?next=${encodeURIComponent(`/event/${code}`)}` as Route;
}

function signupHref(code: string): Route {
  return `/signup?next=${encodeURIComponent(`/event/${code}`)}` as Route;
}

export function ArenaEventJoinScreen({
  code,
  preview,
  error,
  loggedIn,
  showHeader = true,
}: {
  code: string;
  preview: ArenaEventPreviewView | null;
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
        <AthleteHeader title="Event" back={{ href: "/" as Route, label: "Vanta" }} />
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
                  {preview.gamesLabel}
                </p>
                <h2 className="font-mono text-2xl font-bold uppercase tracking-[0.12em] text-fg">
                  {preview.name}
                </h2>
                <p className="text-sm text-fg-muted">{preview.locationLabel}</p>
                <p className="text-sm text-fg-subtle">
                  {preview.formatLabel} · {preview.hostLabel}
                </p>
                <p className="text-sm text-fg-subtle">{preview.formatDetail}</p>
                <p className="text-xs text-fg-subtle">
                  {preview.memberCount}/{preview.capacity} joined
                </p>
                <p className="text-xs text-fg-subtle">{COPY.arena.event.noPrize}</p>
              </div>
            </Card>
            {loggedIn ? (
              <Button
                type="button"
                variant="primary"
                className="w-full"
                disabled={pending || !preview.canJoin}
                onClick={() =>
                  startTransition(async () => {
                    const joined = await joinArenaEventAction(code);
                    if (!joined.ok) {
                      setNote(joined.error);
                      return;
                    }
                    router.push(`/app/arena/event/${joined.eventId}` as Route);
                  })
                }
              >
                {pending ? "Joining…" : preview.canJoin ? "Join event" : "Event closed"}
              </Button>
            ) : (
              <div className="grid grid-cols-1 gap-2">
                <Link
                  href={loginHref(code)}
                  className={linkButtonClasses({
                    variant: "primary",
                    fullWidth: true,
                    className: "justify-center",
                  })}
                >
                  Sign in to join
                </Link>
                <Link
                  href={signupHref(code)}
                  className={linkButtonClasses({
                    variant: "secondary",
                    fullWidth: true,
                    className: "justify-center",
                  })}
                >
                  Create account
                </Link>
              </div>
            )}
            {note ? <p className="text-sm text-signal-red">{note}</p> : null}
          </>
        ) : null}
      </main>
    </>
  );
}
