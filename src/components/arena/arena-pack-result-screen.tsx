"use client";

import { useEffect, useState, useTransition } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArenaScoreChip } from "@/components/arena/arena-score-chip";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import {
  finalizeArenaPackAttemptAction,
  issueArenaPackChallengeAction,
  startArenaPackAttemptAction,
  type ArenaPackResultView,
} from "@/app/app/arena-pack-actions";
import { ArenaChallengeSharePanel } from "@/components/arena/arena-challenge-join-screen";
import { ArenaFailedAttemptCard } from "@/components/arena/arena-failed-attempt-card";
import type { ArenaFailedAttemptView } from "@/lib/arena/party-ui";
import { track } from "@/lib/analytics";
import { FLAGS } from "@/config/feature-flags";
import { ArenaReportButton } from "@/components/reports/arena-report-button";
import { GameResultPanel } from "@/components/game-results/game-result-panel";
import { ReactRoundComparison } from "@/components/game-results/react-round-comparison";
import { getAthleteRepVisionAction, listAthleteGhostCandidatesAction } from "@/app/app/actions";
import { getReactRoundComparisonAction } from "@/app/app/report-actions";

function prCopy(status: ArenaPackResultView["prStatus"]): string {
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
      await navigator.share({ title: "Vanta Arena", text });
      return "Shared.";
    }
    await navigator.clipboard.writeText(text);
    return "Copied score card.";
  } catch {
    return "Share canceled.";
  }
}

export function ArenaPackResultScreen({
  gameSlug,
  attemptId,
}: {
  gameSlug: string;
  attemptId: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ message: string } | null>(null);
  const [failed, setFailed] = useState<ArenaFailedAttemptView | null>(null);
  const [result, setResult] = useState<ArenaPackResultView | null>(null);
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
      const finalized = await finalizeArenaPackAttemptAction(attemptId);
      if (cancelled) return;
      if (!finalized.ok) {
        setError(finalized.error);
        setLoading(false);
        return;
      }
      if (finalized.status === "pending") {
        setPending({
          message: "Still processing. Finish the attempt, then this score will land.",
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
        title={result?.gameName ?? gameSlug}
        back={{ href: `/app/arena/games/${gameSlug}` as Route, label: "Game" }}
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
          <Card flush>
            <div className="space-y-3 p-5">
              <p className="text-sm text-fg-muted">{pending.message}</p>
            </div>
          </Card>
        ) : null}
        {failed ? <ArenaFailedAttemptCard failed={failed} /> : null}
        {result ? (
          <>
            <Card flush accent="red">
              <div className="space-y-3 p-5 sm:p-6">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
                  {prCopy(result.prStatus)}
                </p>
                <h2 className="font-mono text-4xl font-bold uppercase tracking-[0.12em] text-fg">
                  {result.gameName}
                </h2>
                {result.score != null ? (
                  <ArenaScoreChip
                    score={result.score}
                    gameSlug={result.gameSlug}
                    size="lg"
                  />
                ) : (
                  <p className="font-mono text-2xl text-fg-subtle">No score</p>
                )}
                {result.gameSlug === "react" && result.displayScore ? (
                  <p className="font-mono text-sm tabular-nums text-fg-subtle">
                    {result.displayScore}
                  </p>
                ) : null}
                <p className="text-sm text-fg-muted">{result.challengeName}</p>
                <p className="text-xs text-fg-subtle">
                  {result.measurementLabel}
                  {result.optionLabel ? ` · ${result.optionLabel}` : ""}
                </p>
                {result.gameSlug === "beat-drop" && result.techniqueScore != null ? (
                  <p className="text-xs text-fg-subtle">
                    Technique (when measured): {result.techniqueScore}
                  </p>
                ) : null}
              </div>
            </Card>
            {FLAGS.v2MotionCapture && result.gameSlug === "react" ? (
              <ReactRoundComparison attemptId={result.attemptId} fetchComparison={getReactRoundComparisonAction} />
            ) : null}
            {FLAGS.v2MotionCapture && result.repCaptureId ? (
              <GameResultPanel
                repCaptureId={result.repCaptureId}
                game={{ arenaGame: result.gameSlug, arenaOption: result.rematch.optionId }}
                targetBpm={result.rematch.targetBpm}
                fetchVision={getAthleteRepVisionAction}
                listCandidates={listAthleteGhostCandidatesAction}
                report={{
                  movementLabel: result.optionLabel ? `${result.gameName}: ${result.optionLabel}` : result.gameName,
                  capturedAt: null,
                  review: { provenance: "automated", requiresReview: false },
                }}
              />
            ) : null}
            <p className="text-sm text-fg-muted">{result.safetyCopy}</p>
            {result.limitations.map((line) => (
              <p key={line} className="text-xs text-fg-subtle">
                {line}
              </p>
            ))}
            <div className="grid grid-cols-1 gap-2">
              <Button
                type="button"
                variant="primary"
                className="w-full"
                disabled={starting}
                onClick={() =>
                  startTransition(async () => {
                    const created = await startArenaPackAttemptAction({
                      gameSlug: result.rematch.gameSlug,
                      optionId: result.rematch.optionId,
                      targetBpm: result.rematch.targetBpm,
                    });
                    if (!created.ok) {
                      setNote(created.error);
                      return;
                    }
                    router.push(created.playHref as Route);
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
                    const issuedChallenge = await issueArenaPackChallengeAction({
                      attemptId: result.attemptId,
                    });
                    if (!issuedChallenge.ok) {
                      setNote(issuedChallenge.error);
                      return;
                    }
                    setIssued({ ...issuedChallenge.issued, canCancel: true });
                    track("arena_challenge_created", {});
                  })
                }
              >
                Challenge someone
              </Button>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                onClick={() =>
                  void shareResult(result.shareText).then((message) => setNote(message))
                }
              >
                Share result
              </Button>
            </div>
            {FLAGS.v2MotionCapture ? <ArenaReportButton result={result} /> : null}
            {issued ? <ArenaChallengeSharePanel {...issued} /> : null}
            {note ? <p className="text-sm text-fg-muted">{note}</p> : null}
          </>
        ) : null}
      </main>
    </>
  );
}
