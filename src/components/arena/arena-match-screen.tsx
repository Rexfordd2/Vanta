"use client";

import { useEffect, useState, useTransition } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { ArenaScoreChip } from "@/components/arena/arena-score-chip";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { startArenaAttemptFromRulesAction } from "@/app/app/arena-pack-actions";
import {
  cancelArenaChallengeAction,
  getArenaMatchViewAction,
  rematchArenaMatchAction,
  type ArenaMatchView,
} from "@/app/app/arena-challenge-actions";
import { ArenaChallengeSharePanel } from "@/components/arena/arena-challenge-join-screen";
import {
  arenaChallengeOutcomeCopy,
  arenaChallengeStatusCopy,
} from "@/lib/arena/challenge-copy";
import { track } from "@/lib/analytics";

function headline(view: ArenaMatchView): string {
  if (view.isComplete) return arenaChallengeOutcomeCopy(view.outcome);
  return arenaChallengeStatusCopy(view.uiStatus);
}

export function ArenaMatchScreen({ matchId }: { matchId: string }) {
  const router = useRouter();
  const [view, setView] = useState<ArenaMatchView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [share, setShare] = useState<{
    shareUrl: string;
    shortCode: string;
    shareText: string;
    qr: { size: number; modules: boolean[][] };
    matchId: string;
    canCancel?: boolean;
  } | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const loaded = await getArenaMatchViewAction(matchId);
      if (cancelled) return;
      if (!loaded.ok) {
        setError(loaded.error);
        return;
      }
      setView(loaded.view);
      if (loaded.view.isComplete && loaded.view.outcome) {
        track("arena_challenge_completed", { outcome: loaded.view.outcome });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [matchId]);

  return (
    <>
      <AthleteHeader
        title="Challenge"
        back={{ href: "/app/arena" as Route, label: "Arena" }}
      />
      <main className={athleteMainStack()}>
        {error ? (
          <Card flush className="border-signal-red/30">
            <p className="p-5 text-sm text-signal-red">{error}</p>
          </Card>
        ) : null}
        {view ? (
          <>
            <Card flush accent="red">
              <div className="space-y-4 p-5 sm:p-6">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
                  {view.gameLabel}
                </p>
                <h1 className="font-mono text-4xl font-bold uppercase tracking-[0.14em] text-fg">
                  {headline(view)}
                </h1>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                      You
                    </p>
                    {view.myScore != null ? (
                      <div className="mt-2">
                        <ArenaScoreChip
                          score={view.myScore}
                          gameSlug={view.gameSlug}
                          size="lg"
                        />
                      </div>
                    ) : (
                      <p className="mt-2 font-mono text-2xl text-fg-subtle">—</p>
                    )}
                  </div>
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                      {view.opponentLabel}
                    </p>
                    {view.opponentScore != null ? (
                      <div className="mt-2">
                        <ArenaScoreChip
                          score={view.opponentScore}
                          gameSlug={view.gameSlug}
                          size="lg"
                        />
                      </div>
                    ) : (
                      <p className="mt-2 font-mono text-2xl text-fg-subtle">—</p>
                    )}
                  </div>
                </div>
                <p className="text-xs text-fg-subtle">
                  {view.rulesLabel}
                  {view.measurementLabel ? ` · ${view.measurementLabel}` : ""}
                </p>
                <p className="text-xs text-fg-muted">
                  Challenge rules are locked. Same movement. Same scoring.
                </p>
              </div>
            </Card>

            {view.canPlay && view.play ? (
              <Button
                type="button"
                variant="primary"
                className="w-full min-h-12"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const created = await startArenaAttemptFromRulesAction({
                      gameSlug: view.play!.gameSlug,
                      path: view.play!.path,
                      optionId: view.play!.optionId,
                      exerciseType: view.play!.exerciseType,
                      objective: view.play!.objective,
                      loadClass: view.play!.loadClass,
                      challengeId: view.play!.challengeId,
                      targetBpm: view.play!.targetBpm,
                      matchId: view.play!.matchId,
                    });
                    if (!created.ok) {
                      setNote(created.error);
                      return;
                    }
                    track("arena_challenge_attempt_started", { gameSlug: view.play!.gameSlug });
                    router.push(created.playHref as Route);
                  })
                }
              >
                {pending ? "Starting…" : "Play now"}
              </Button>
            ) : null}

            {view.isComplete ? (
              <div className="grid grid-cols-1 gap-2">
                <Button
                  type="button"
                  variant="primary"
                  className="w-full min-h-12"
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      const rematch = await rematchArenaMatchAction({ matchId: view.matchId });
                      if (!rematch.ok) {
                        setNote(rematch.error);
                        return;
                      }
                      track("arena_challenge_rematch_created", {});
                      setShare({ ...rematch.issued, canCancel: true });
                    })
                  }
                >
                  Run it back
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full min-h-12"
                  onClick={() =>
                    void (async () => {
                      try {
                        if (typeof navigator !== "undefined" && navigator.share) {
                          await navigator.share({ title: "Vanta Arena", text: view.shareText });
                          setNote("Shared.");
                          return;
                        }
                        await navigator.clipboard.writeText(view.shareText);
                        setNote("Copied result.");
                      } catch {
                        setNote("Share canceled.");
                      }
                    })()
                  }
                >
                  Share result
                </Button>
              </div>
            ) : null}

            {!view.isComplete && !view.canPlay ? (
              <p className="text-sm text-fg-muted">{arenaChallengeStatusCopy(view.uiStatus)}</p>
            ) : null}

            {view.canCancel ? (
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const cancelled = await cancelArenaChallengeAction({ matchId: view.matchId });
                    if (!cancelled.ok) {
                      setNote(cancelled.error);
                      return;
                    }
                    router.replace("/app/arena" as Route);
                  })
                }
              >
                Cancel challenge
              </Button>
            ) : null}

            {share ? <ArenaChallengeSharePanel {...share} /> : null}
            {note ? <p className="text-center text-xs text-fg-subtle">{note}</p> : null}
            <Link
              href={"/app/arena" as Route}
              className={linkButtonClasses({
                variant: "ghost",
                className: "justify-center min-h-12",
              })}
            >
              Back to Arena
            </Link>
          </>
        ) : null}
      </main>
    </>
  );
}
