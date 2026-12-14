"use client";

import { useEffect, useState, useTransition } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { ScoreChip } from "@/components/ui/score-chip";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import {
  finalizeJustLiftArenaAttemptAction,
  issueJustLiftChallengeInviteAction,
  startJustLiftArenaAttemptAction,
  type JustLiftArenaResultView,
} from "@/app/app/arena-just-lift-actions";
import { ArenaChallengeSharePanel } from "@/components/arena/arena-challenge-join-screen";
import { ArenaFailedAttemptCard } from "@/components/arena/arena-failed-attempt-card";
import type { ArenaFailedAttemptView } from "@/lib/arena/party-ui";
import { track } from "@/lib/analytics";
import { FLAGS } from "@/config/feature-flags";
import { GameResultPanel } from "@/components/game-results/game-result-panel";
import { getAthleteRepVisionAction, listAthleteGhostCandidatesAction } from "@/app/app/actions";

function prCopy(status: JustLiftArenaResultView["prStatus"]): string {
  switch (status) {
    case "new_pr":
      return "NEW PERSONAL BEST";
    case "tied_pr":
      return "TIED PERSONAL BEST";
    case "first":
      return "FIRST SCORE";
    case "below_pr":
      return "PERSONAL BEST STILL STANDS";
    default:
      return "NO SCORE";
  }
}

async function shareResult(text: string): Promise<string> {
  try {
    if (typeof navigator !== "undefined" && navigator.share) {
      await navigator.share({ title: "Just Lift", text });
      return "Shared.";
    }
    await navigator.clipboard.writeText(text);
    return "Copied score card.";
  } catch {
    return "Share canceled.";
  }
}

export function JustLiftResultScreen({ attemptId }: { attemptId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{
    message: string;
    repCaptureId?: string | null;
  } | null>(null);
  const [failed, setFailed] = useState<ArenaFailedAttemptView | null>(null);
  const [result, setResult] = useState<JustLiftArenaResultView | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [starting, startTransition] = useTransition();
  const [issued, setIssued] = useState<{
    shareUrl: string;
    shortCode: string;
    shareText: string;
    qr: { size: number; modules: boolean[][] };
    matchId: string;
    canCancel?: boolean;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const finalized = await finalizeJustLiftArenaAttemptAction(attemptId);
      if (cancelled) return;
      if (!finalized.ok) {
        setError(finalized.error);
        setLoading(false);
        return;
      }
      if (finalized.status === "pending") {
        setPending({
          message: "Still processing. Finish the clip, then this score will land.",
          repCaptureId: finalized.repCaptureId,
        });
        setLoading(false);
        return;
      }
      if (finalized.status === "failed") {
        setFailed(finalized);
        setLoading(false);
        return;
      }
      setResult(finalized.result);
      setLoading(false);
      if (finalized.result.eventId) {
        router.replace(`/app/arena/event/${finalized.result.eventId}` as Route);
        return;
      }
      if (finalized.result.roomId) {
        router.replace(`/app/arena/room/${finalized.result.roomId}` as Route);
        return;
      }
      if (finalized.result.matchId) {
        router.replace(`/app/arena/match/${finalized.result.matchId}` as Route);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attemptId, router]);

  return (
    <>
      <AthleteHeader
        title="Just Lift"
        back={{ href: "/app/arena/games/just-lift" as Route, label: "Just Lift" }}
      />
      <main className={athleteMainStack()}>
        {loading ? (
          <Card flush>
            <p className="p-5 text-sm text-fg-muted">Building your score…</p>
          </Card>
        ) : null}
        {error ? (
          <Card flush className="border-signal-red/30">
            <p className="p-5 text-sm text-signal-red">{error}</p>
          </Card>
        ) : null}
        {pending ? (
          <Card flush className="border-signal-amber/25">
            <div className="space-y-3 p-5">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-signal-amber">
                Not scored
              </p>
              <p className="text-sm text-fg-muted">{pending.message}</p>
              {pending.repCaptureId ? (
                <Link
                  href={`/app/processing/${pending.repCaptureId}` as Route}
                  className={linkButtonClasses({
                    variant: "secondary",
                    fullWidth: true,
                    className: "justify-center",
                  })}
                >
                  Open processing
                </Link>
              ) : null}
            </div>
          </Card>
        ) : null}
        {failed ? <ArenaFailedAttemptCard failed={failed} /> : null}
        {result ? (
          <>
            <Card flush accent="red">
              <div className="space-y-4 p-5 sm:p-6">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
                  {result.challengeName}
                </p>
                <div className="flex items-end justify-between gap-4">
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
                      Score
                    </p>
                    {result.score != null ? (
                      <div className="mt-2">
                        <ScoreChip score={result.score} size="lg" />
                      </div>
                    ) : (
                      <p className="mt-2 font-mono text-3xl text-fg-subtle">—</p>
                    )}
                  </div>
                  <p className="max-w-[10rem] text-right font-mono text-[11px] uppercase tracking-[0.14em] text-signal-red">
                    {prCopy(result.prStatus)}
                  </p>
                </div>
                <p className="text-xs text-fg-subtle">
                  {result.measurementLabel}
                  {" · "}
                  {result.objectiveLabel}
                  {" · "}
                  {result.loadLabel}
                </p>
              </div>
            </Card>

            <div className="grid grid-cols-2 gap-3">
              <Card flush>
                <div className="p-4">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                    Strongest
                  </p>
                  <p className="mt-2 text-sm font-semibold text-fg">
                    {result.strongest
                      ? `${result.strongest.label} ${result.strongest.value}`
                      : "—"}
                  </p>
                </div>
              </Card>
              <Card flush>
                <div className="p-4">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                    Improve
                  </p>
                  <p className="mt-2 text-sm font-semibold text-fg">
                    {result.improvement
                      ? `${result.improvement.label} ${result.improvement.value}`
                      : "—"}
                  </p>
                </div>
              </Card>
            </div>

            {FLAGS.v2MotionCapture && result.repCaptureId ? (
              <GameResultPanel
                repCaptureId={result.repCaptureId}
                game={{ arenaGame: "just-lift", challengeId: result.rematch.challengeId, objective: result.rematch.objective }}
                targetBpm={result.rematch.targetBpm}
                fetchVision={getAthleteRepVisionAction}
                listCandidates={listAthleteGhostCandidatesAction}
                report={{
                  movementLabel: `Just Lift: ${result.challengeName}`,
                  capturedAt: null,
                  objective: result.objectiveLabel,
                  review: { provenance: "automated", requiresReview: false },
                }}
              />
            ) : null}

            <Card flush>
              <div className="space-y-2 p-5">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">
                  Cue
                </p>
                <p className="text-sm text-fg">{result.primaryCue}</p>
                <p className="text-xs text-fg-subtle">{result.safetyCopy}</p>
              </div>
            </Card>

            <div className="grid grid-cols-1 gap-2">
              <Button
                type="button"
                variant="primary"
                className="w-full"
                disabled={starting}
                onClick={() =>
                  startTransition(async () => {
                    const created = await startJustLiftArenaAttemptAction(result.rematch);
                    if (!created.ok) {
                      setNote(created.error);
                      return;
                    }
                    router.push(
                      `/app/arena/games/just-lift/attempt/${created.attemptId}` as Route
                    );
                  })
                }
              >
                {starting ? "Starting…" : "Run it back"}
              </Button>
              {result.canChallenge ? (
              <Button
                type="button"
                variant="secondary"
                className="w-full min-h-12"
                disabled={starting || result.score == null}
                onClick={() =>
                  startTransition(async () => {
                    const created = await issueJustLiftChallengeInviteAction({
                      attemptId: result.attemptId,
                    });
                    if (!created.ok) {
                      setNote(created.error);
                      return;
                    }
                    setIssued({
                      shareUrl: created.shareUrl,
                      shortCode: created.shortCode,
                      shareText: created.shareText,
                      qr: created.qr,
                      matchId: created.matchId,
                      canCancel: true,
                    });
                    track("arena_challenge_created", {});
                  })
                }
              >
                Challenge someone
              </Button>
              ) : null}
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                onClick={() =>
                  void shareResult(result.shareText).then((message) => setNote(message))
                }
              >
                Share result
              </Button>
              {result.replayHref ? (
                <Link
                  href={result.replayHref as Route}
                  className={linkButtonClasses({
                    variant: "ghost",
                    fullWidth: true,
                    className: "justify-center",
                  })}
                >
                  Replay
                </Link>
              ) : null}
            </div>
            {issued ? <ArenaChallengeSharePanel {...issued} /> : null}
            {note ? <p className="text-center text-xs text-fg-subtle">{note}</p> : null}
          </>
        ) : null}
      </main>
    </>
  );
}
