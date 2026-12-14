"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import {
  AttemptStartCard,
  RivalChallengePreview,
  ErrorState,
  GameLowConfidenceResultCard,
  GameCaptureLauncher,
  GameAttemptHistory,
  JointMapEvidencePanel,
  GameResultSummary,
  GameScoreBreakdown,
  LoadingState,
  PersonalBestCard,
} from "@/components/game-modes/game-mode-components";
import {
  ChallengeCard,
  ChallengeDetailPanel,
  GameModeHero,
  GameModesHub,
} from "@/components/game-modes/arcade-mode-surfaces";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import {
  createTrainingGameAttemptAction,
  finalizeTrainingGameAttemptAction,
  getTrainingGameAttemptAction,
  listTrainingGameHistoryAction,
} from "@/app/app/game-mode-actions";
import {
  getTrainingGameChallenge,
  getTrainingGameMode,
  listChallengesForMode,
  listTrainingGameModes,
} from "@/lib/game/training-game-config";
import type {
  TrainingGameAttempt,
  TrainingGameHistoryEntry,
  TrainingGameMode,
  TrainingGameResultViewModel,
} from "@/types/training-games";
import { Button } from "@/components/ui/button";
import { FLAGS } from "@/config/feature-flags";
import { GameResultPanel } from "@/components/game-results/game-result-panel";
import { getAthleteRepVisionAction, listAthleteGhostCandidatesAction } from "@/app/app/actions";
import type { PublicSponsoredArcadeEvent } from "@/lib/game/arcade-sponsored-event-public";

export function GameModesHubScreen({
  sponsoredEvents,
}: {
  sponsoredEvents: readonly PublicSponsoredArcadeEvent[];
}) {
  const modes = listTrainingGameModes();
  const challengeCounts = modes.reduce<Record<string, number>>((acc, mode) => {
    acc[mode.id] = listChallengesForMode(mode.id).length;
    return acc;
  }, {});

  return (
    <>
      <AthleteHeader title="Arcade" back={{ href: "/app" as Route, label: "Today" }} />
      <main className={athleteMainStack()}>
        <GameModesHub
          modes={modes}
          challengeCounts={challengeCounts}
          sponsoredEvents={sponsoredEvents}
        />
      </main>
    </>
  );
}

export function GameModeDetailScreen({ mode }: { mode: TrainingGameMode }) {
  const challenges = listChallengesForMode(mode.id);
  return (
    <>
      <AthleteHeader title={mode.name} back={{ href: "/app/game-modes" as Route, label: "Arcade" }} />
      <main className={athleteMainStack()}>
        <GameModeHero mode={mode} />
        <section className="grid grid-cols-1 gap-3">
          {challenges.map((challenge) => (
            <ChallengeCard key={challenge.id} challenge={challenge} />
          ))}
        </section>
      </main>
    </>
  );
}

export function ChallengeStartScreen({
  modeId,
  challengeId,
}: {
  modeId: string;
  challengeId: string;
}) {
  const mode = getTrainingGameMode(modeId);
  const challenge = getTrainingGameChallenge(modeId, challengeId);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (!mode || !challenge) {
    return (
      <>
        <AthleteHeader title="Challenge" back={{ href: "/app/game-modes" as Route }} />
        <main className={athleteMainStack()}>
          <ErrorState
            title="Challenge not found"
            detail="This challenge no longer exists."
            actionHref={"/app/game-modes" as Route}
            actionLabel="Back to Arcade"
          />
        </main>
      </>
    );
  }

  return (
    <>
      <AthleteHeader title={mode.name} back={{ href: `/app/game-modes/${mode.id}` as Route, label: mode.name }} />
      <main className={athleteMainStack()}>
        <ChallengeDetailPanel challenge={challenge} />
        <AttemptStartCard
          pending={pending}
          onStart={() =>
            startTransition(async () => {
              setError(null);
              const created = await createTrainingGameAttemptAction({
                modeId: mode.id,
                challengeId: challenge.id,
              });
              if (!created.ok) {
                setError(created.error);
                return;
              }
              router.push(`/app/game-modes/attempt/${created.attemptId}` as Route);
            })
          }
        />
        {error ? (
          <ErrorState title="Could not start attempt" detail={error} />
        ) : null}
      </main>
    </>
  );
}

export function AttemptScreen({ attemptId }: { attemptId: string }) {
  const [attempt, setAttempt] = useState<TrainingGameAttempt | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const data = await getTrainingGameAttemptAction(attemptId);
      if (cancelled) return;
      setAttempt(data);
      setLoading(false);
      if (!data) {
        setError("Attempt not found.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attemptId]);

  if (loading) {
    return (
      <>
        <AthleteHeader title="Attempt" back={{ href: "/app/game-modes" as Route }} />
        <main className={athleteMainStack()}>
          <LoadingState title="Loading attempt..." />
        </main>
      </>
    );
  }

  if (!attempt) {
    return (
      <>
        <AthleteHeader title="Attempt" back={{ href: "/app/game-modes" as Route }} />
        <main className={athleteMainStack()}>
          <ErrorState
            title="Attempt unavailable"
            detail={error ?? "This attempt could not be loaded."}
            actionHref={"/app/game-modes" as Route}
            actionLabel="Back to Arcade"
          />
        </main>
      </>
    );
  }

  const challenge = getTrainingGameChallenge(attempt.gameModeId, attempt.challengeId);
  const mode = getTrainingGameMode(attempt.gameModeId);
  const captureHref =
    `/app/grade?movement=${encodeURIComponent(challenge?.movementId ?? "first-step-acceleration")}&gameModeId=${encodeURIComponent(attempt.gameModeId)}&challengeId=${encodeURIComponent(attempt.challengeId)}&attemptId=${encodeURIComponent(attempt.attemptId)}`;

  return (
    <>
      <AthleteHeader title="Attempt" back={{ href: "/app/game-modes" as Route }} />
      <main className={athleteMainStack()}>
        {challenge && mode ? (
          <ChallengeDetailPanel challenge={challenge} />
        ) : null}
        <GameCaptureLauncher captureHref={captureHref} repCaptureId={attempt.repCaptureId} />
        {!attempt.repCaptureId ? (
          <p className="text-center text-xs text-fg-subtle">
            No clip is linked yet. If you leave now, this attempt stays pending until you return and capture.
          </p>
        ) : null}
        {attempt.repCaptureId ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              window.location.assign(`/app/game-modes/result/${attempt.attemptId}`)
            }
          >
            Open result
          </Button>
        ) : null}
      </main>
    </>
  );
}

export function GameResultScreen({ attemptId }: { attemptId: string }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingAttempt, setPendingAttempt] = useState<TrainingGameAttempt | null>(null);
  const [result, setResult] = useState<TrainingGameResultViewModel | null>(null);
  const [attemptHistory, setAttemptHistory] = useState<TrainingGameHistoryEntry[]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setError(null);
      const finalized = await finalizeTrainingGameAttemptAction(attemptId);
      if (cancelled) return;

      if (!finalized.ok) {
        setError(finalized.error);
        setLoading(false);
        return;
      }

      if (finalized.status === "pending") {
        setPendingAttempt(finalized.attempt);
        setLoading(false);
        return;
      }

      if (finalized.status === "failed") {
        setPendingAttempt(finalized.attempt);
        setError(finalized.message);
        setLoading(false);
        return;
      }

      setResult(finalized.result);
      const attemptHistoryRows = await listTrainingGameHistoryAction({
        modeId: finalized.result.mode.id,
        challengeId: finalized.result.challenge.id,
        limit: 10,
      });
      if (!cancelled) {
        setAttemptHistory(attemptHistoryRows);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attemptId]);

  if (loading) {
    return (
      <>
        <AthleteHeader title="Arcade Result" back={{ href: "/app/game-modes" as Route, label: "Arcade" }} />
        <main className={athleteMainStack()}>
          <LoadingState title="Building result..." detail="Checking evidence and preparing your personal result." />
        </main>
      </>
    );
  }

  if (result) {
    const delta =
      result.personalBest != null && result.attempt.totalScore != null
        ? result.attempt.totalScore - result.personalBest
        : null;
    return (
      <>
        <AthleteHeader title="Arcade Result" back={{ href: "/app/game-modes" as Route, label: "Arcade" }} />
        <main className={athleteMainStack()}>
          <GameResultSummary result={result} />
          <JointMapEvidencePanel result={result} />
          <GameScoreBreakdown result={result} />
          {FLAGS.v2MotionCapture && result.attempt.repCaptureId ? (
            <GameResultPanel
              repCaptureId={result.attempt.repCaptureId}
              game={{ challengeId: result.challenge.id, gameModeId: result.mode.id }}
              targetBpm={result.challenge.targetBpm ?? null}
              fetchVision={getAthleteRepVisionAction}
              listCandidates={listAthleteGhostCandidatesAction}
              report={{
                movementLabel: result.challenge.name,
                capturedAt: result.attempt.completedAt ?? result.attempt.startedAt,
                review: { provenance: "automated", requiresReview: Boolean(result.attempt.score?.confidence?.requiresReview) },
              }}
            />
          ) : null}
          <PersonalBestCard score={result.personalBest} delta={delta} />
          <GameAttemptHistory entries={attemptHistory} />
          <RivalChallengePreview challengeName={result.challenge.name} />
          <Button
            type="button"
            variant="primary"
            size="lg"
            fullWidth
            onClick={() =>
              window.location.assign(
                `/app/game-modes/${result.mode.id}/${result.challenge.id}`
              )
            }
          >
            Run it back
          </Button>
          <Button
            type="button"
            variant="secondary"
            fullWidth
            onClick={() => window.location.assign(`/app/game-modes/${result.mode.id}`)}
          >
            Back to {result.mode.name}
          </Button>
        </main>
      </>
    );
  }

  const failedAttempt = pendingAttempt;
  const failedCaptureHref =
    failedAttempt != null
      ? `/app/grade?movement=${encodeURIComponent(
          getTrainingGameChallenge(failedAttempt.gameModeId, failedAttempt.challengeId)?.movementId ??
            "first-step-acceleration"
        )}&gameModeId=${encodeURIComponent(failedAttempt.gameModeId)}&challengeId=${encodeURIComponent(failedAttempt.challengeId)}&attemptId=${encodeURIComponent(failedAttempt.attemptId)}`
      : "/app/grade";
  const failedChallengeName =
    failedAttempt != null
      ? getTrainingGameChallenge(failedAttempt.gameModeId, failedAttempt.challengeId)?.name ??
        "Game challenge"
      : "Game challenge";
  const isLowConfidenceFailure =
    Boolean(error) &&
    Boolean(failedAttempt?.score?.status === "failed") &&
    (error?.includes("Confidence") ||
      error?.includes("confident") ||
      failedAttempt?.score?.feedback.summary.includes("Confidence"));

  return (
    <>
      <AthleteHeader title="Arcade Result" back={{ href: "/app/game-modes" as Route, label: "Arcade" }} />
      <main className={athleteMainStack()}>
        {isLowConfidenceFailure ? (
          <GameLowConfidenceResultCard
            challengeName={failedChallengeName}
            message={error ?? failedAttempt?.score?.feedback.summary ?? "Setup quality was too weak to score this attempt."}
            captureHref={failedCaptureHref}
          />
        ) : error ? (
          <ErrorState title="Result unavailable" detail={error} />
        ) : (
          <LoadingState
            title="Attempt still processing"
            detail="Finish capture and wait for grading to complete."
          />
        )}
        {pendingAttempt?.repCaptureId ? (
          <Button
            type="button"
            variant="primary"
            onClick={() => window.location.assign(`/app/processing/${pendingAttempt.repCaptureId}`)}
          >
            Open Processing
          </Button>
        ) : null}
      </main>
    </>
  );
}
