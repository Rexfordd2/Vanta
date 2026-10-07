"use client";

import { useEffect, useState, useTransition } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { formControlInputClasses } from "@/components/ui/form-field";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { COPY } from "@/config/brand";
import {
  listRecentArenaMatchesAction,
  redeemArenaChallengeAction,
  type ArenaRecentMatchItem,
} from "@/app/app/arena-challenge-actions";
import { arenaRecentChallengeLine } from "@/lib/arena/challenge-copy";

export function ArenaChallengeHubScreen() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [matches, setMatches] = useState<ArenaRecentMatchItem[]>([]);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    void listRecentArenaMatchesAction().then(setMatches);
  }, []);

  return (
    <>
      <AthleteHeader
        title={COPY.arena.challenge.title}
        back={{ href: "/app/arena" as Route, label: "Arena" }}
      />
      <main className={athleteMainStack()}>
        <header className="space-y-2">
          <h1 className="font-mono text-3xl font-bold uppercase tracking-[0.14em] text-fg">
            Challenge
          </h1>
          <p className="text-sm text-fg-muted">
            Post a score, then tap Challenge someone. One link. One opponent.
          </p>
        </header>
        <Card flush>
          <form
            className="space-y-3 p-5"
            onSubmit={(event) => {
              event.preventDefault();
              startTransition(async () => {
                setError(null);
                const redeemed = await redeemArenaChallengeAction(code);
                if (!redeemed.ok) {
                  setError(redeemed.error);
                  return;
                }
                router.push(`/app/arena/match/${redeemed.matchId}` as Route);
              });
            }}
          >
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
              Join code
            </p>
            <input
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              className={formControlInputClasses()}
              placeholder="ABCD2345"
              autoCapitalize="characters"
              autoComplete="off"
              maxLength={64}
            />
            <Button
              type="submit"
              variant="primary"
              className="w-full min-h-12"
              disabled={pending}
            >
              {pending ? "Joining…" : "Accept challenge"}
            </Button>
            {error ? <p className="text-sm text-signal-red">{error}</p> : null}
          </form>
        </Card>
        <Link
          href={"/app/arena/room/new" as Route}
          className={linkButtonClasses({
            variant: "primary",
            fullWidth: true,
            className: "justify-center min-h-12",
          })}
        >
          {COPY.arena.playTogether.title}
        </Link>
        {matches.length > 0 ? (
          <Card flush>
            <ul className="divide-y divide-edge/50">
              {matches.map((match) => {
                const line = arenaRecentChallengeLine(match);
                return (
                  <li key={match.matchId}>
                    <Link
                      href={`/app/arena/match/${match.matchId}` as Route}
                      className="block px-5 py-4"
                    >
                      <p className="font-mono text-sm uppercase tracking-[0.1em] text-fg">
                        {line.title}
                      </p>
                      <p className="mt-1 text-xs text-fg-subtle">{line.detail}</p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>
        ) : (
          <p className="text-sm text-fg-subtle">
            Finish a game, then challenge someone from the result screen.
          </p>
        )}
        <Link
          href={"/app/arena/play" as Route}
          className={linkButtonClasses({
            variant: "secondary",
            fullWidth: true,
            className: "justify-center min-h-12",
          })}
        >
          Play
        </Link>
      </main>
    </>
  );
}
