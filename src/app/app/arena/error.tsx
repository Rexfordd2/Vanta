"use client";

import { useEffect } from "react";
import type { Route } from "next";
import Link from "next/link";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { COPY } from "@/config/brand";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";

export default function ArenaError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (process.env.NODE_ENV === "development") {
      console.error("[ArenaError]", error);
    }
  }, [error]);

  return (
    <>
      <AthleteHeader title="Arena" />
      <main className={athleteMainStack()}>
        <Card flush className="border-signal-red/30">
          <div className="space-y-4 p-5">
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-signal-red">
              Error
            </p>
            <h1 className="text-lg font-semibold text-fg">Arena could not load.</h1>
            <p className="text-sm text-fg-muted">
              {process.env.NODE_ENV === "development"
                ? error.message
                : "Try again, or play a game to start the board."}
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="button" variant="secondary" onClick={reset}>
                Try again
              </Button>
              <Link
                href={"/app/arena/play" as Route}
                className={linkButtonClasses({ variant: "primary" })}
              >
                {COPY.arena.playCta}
              </Link>
            </div>
          </div>
        </Card>
      </main>
    </>
  );
}
