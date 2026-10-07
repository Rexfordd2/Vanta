"use client";

import { useState, useTransition } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import type { ArenaCrewPreviewView } from "@/app/app/arena-crew-actions";
import { joinArenaCrewAction } from "@/app/app/arena-crew-actions";
import { ARENA_CREW_MAX_MEMBERS } from "@/lib/arena/crew-ui";

function loginHref(code: string): Route {
  return `/login?next=${encodeURIComponent(`/crew/${code}`)}` as Route;
}

export function ArenaCrewJoinScreen({
  code,
  preview,
  error,
  loggedIn,
  showHeader = true,
}: {
  code: string;
  preview: ArenaCrewPreviewView | null;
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
        <AthleteHeader title="Crew" back={{ href: "/" as Route, label: "Vanta" }} />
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
              <div className="space-y-3 p-5">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
                  Crew
                </p>
                <h1 className="font-mono text-2xl font-bold uppercase tracking-[0.12em] text-fg">
                  {preview.name}
                </h1>
                <p className="text-sm text-fg-muted">{preview.hostLabel} opened this crew</p>
                <p className="text-xs text-fg-subtle">
                  {preview.memberCount}/{preview.capacity || ARENA_CREW_MAX_MEMBERS} joined
                </p>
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
                    const joined = await joinArenaCrewAction(code);
                    if (!joined.ok) {
                      setNote(joined.error);
                      return;
                    }
                    router.push(`/app/arena/crew/${joined.crewId}` as Route);
                  })
                }
              >
                {pending ? "Joining…" : preview.canJoin ? "Join crew" : "Crew closed"}
              </Button>
            ) : (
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
            )}
            {note ? <p className="text-sm text-signal-red">{note}</p> : null}
          </>
        ) : null}
      </main>
    </>
  );
}
