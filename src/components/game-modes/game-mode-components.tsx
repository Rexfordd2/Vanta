"use client";

import { LOW_CONFIDENCE_MESSAGES } from "@/types/analysis-result";
import type { Route } from "next";
import Link from "next/link";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type {
  TrainingGameChallenge,
  TrainingGameLeaderboardEntry,
  TrainingGameMode,
  TrainingGameResultViewModel,
} from "@/types/training-games";
import { cn } from "@/lib/utils";

export function LoadingState({ title, detail }: { title: string; detail?: string }) {
  return (
    <Card flush>
      <div className="p-5">
        <p className="text-fg text-base font-semibold">{title}</p>
        <p className="mt-1 text-sm text-fg-subtle">{detail ?? "Loading..."}</p>
      </div>
    </Card>
  );
}

export function ErrorState({
  title,
  detail,
  actionHref,
  actionLabel,
}: {
  title: string;
  detail: string;
  actionHref?: Route;
  actionLabel?: string;
}) {
  return (
    <Card flush className="border border-signal-red/30">
      <div className="p-5">
        <p className="text-fg text-base font-semibold">{title}</p>
        <p className="mt-2 text-sm text-fg-subtle">{detail}</p>
        {actionHref && actionLabel ? (
          <Link href={actionHref} className={cn(linkButtonClasses({ variant: "secondary", size: "sm" }), "mt-4 inline-flex")}>
            {actionLabel}
          </Link>
        ) : null}
      </div>
    </Card>
  );
}

export function GameModeHero({ mode }: { mode: TrainingGameMode }) {
  return (
    <Card accent="blue" flush>
      <div className="p-5">
        <p className="label mb-1">Game Mode</p>
        <h2 className="text-xl font-semibold text-fg">{mode.heroTitle}</h2>
        <p className="mt-2 text-sm text-fg-subtle">{mode.heroSubtitle}</p>
      </div>
    </Card>
  );
}

export function GameModeCard({
  mode,
  challengeCount,
}: {
  mode: TrainingGameMode;
  challengeCount: number;
}) {
  return (
    <Link href={`/app/game-modes/${mode.id}` as Route} className="block">
      <Card flush className="h-full transition-colors hover:border-edge-strong">
        <div className="p-4">
          <p className="text-fg text-lg font-semibold">{mode.name}</p>
          <p className="mt-1 text-sm text-fg-subtle">{mode.shortDescription}</p>
          <p className="mt-3 font-mono text-xs uppercase tracking-[0.12em] text-fg-muted">
            {challengeCount} active challenges
          </p>
        </div>
      </Card>
    </Link>
  );
}

export function ChallengeCard({
  challenge,
  modeId,
}: {
  challenge: TrainingGameChallenge;
  modeId: string;
}) {
  return (
    <Link href={`/app/game-modes/${modeId}/${challenge.id}` as Route} className="block">
      <Card flush className="h-full transition-colors hover:border-edge-strong">
        <div className="p-4">
          <p className="text-fg text-base font-semibold">{challenge.name}</p>
          <p className="mt-1 text-sm text-fg-subtle">{challenge.summary}</p>
          <div className="mt-3 flex items-center justify-between text-xs text-fg-muted">
            <span className="uppercase">{challenge.difficulty}</span>
            {challenge.targetBpm ? <span>{challenge.targetBpm} BPM</span> : null}
          </div>
        </div>
      </Card>
    </Link>
  );
}

export function ChallengeDetailPanel({
  challenge,
  modeName,
}: {
  challenge: TrainingGameChallenge;
  modeName: string;
}) {
  return (
    <Card flush>
      <div className="p-5 space-y-3">
        <p className="label">{modeName}</p>
        <h3 className="text-lg font-semibold text-fg">{challenge.name}</h3>
        <p className="text-sm text-fg-subtle">{challenge.summary}</p>
        <div className="grid grid-cols-2 gap-3 text-xs text-fg-muted">
          <p>Difficulty: {challenge.difficulty}</p>
          <p>Movement: {challenge.movementId}</p>
          {challenge.targetBpm ? <p>Target BPM: {challenge.targetBpm}</p> : null}
          {challenge.timeCapSec ? <p>Time cap: {challenge.timeCapSec}s</p> : null}
        </div>
      </div>
    </Card>
  );
}

export function AttemptStartCard({
  onStart,
  pending,
}: {
  onStart: () => void;
  pending: boolean;
}) {
  return (
    <Card flush>
      <div className="p-5">
        <p className="text-sm text-fg-subtle">
          Start an attempt, capture your movement, process, then see your game score.
        </p>
        <Button type="button" variant="primary" className="mt-4 w-full" onClick={onStart} disabled={pending}>
          {pending ? "Starting..." : "Start Attempt"}
        </Button>
      </div>
    </Card>
  );
}

export function GameCaptureLauncher({
  captureHref,
  repCaptureId,
}: {
  captureHref: string;
  repCaptureId?: string;
}) {
  return (
    <Card flush>
      <div className="p-5 flex flex-col gap-3">
        <p className="text-sm text-fg-subtle">
          Launch capture/upload for this attempt. You’ll return to game results after processing.
        </p>
        <Link
          href={`${captureHref}${captureHref.includes("?") ? "&" : "?"}capture=open` as Route}
          className={linkButtonClasses({ variant: "primary", size: "lg", className: "w-full justify-center" })}
        >
          Launch Capture
        </Link>
        {repCaptureId ? (
          <Link href={`/app/processing/${repCaptureId}` as Route} className={linkButtonClasses({ variant: "secondary", size: "sm", className: "w-full justify-center" })}>
            Resume Processing
          </Link>
        ) : null}
      </div>
    </Card>
  );
}

export function GameLowConfidenceResultCard({
  challengeName,
  message,
  captureHref,
  gameModeId,
}: {
  challengeName: string;
  message: string;
  captureHref: string;
  gameModeId?: string | null;
}) {
  const title =
    gameModeId && gameModeId in LOW_CONFIDENCE_MESSAGES
      ? LOW_CONFIDENCE_MESSAGES[gameModeId as keyof typeof LOW_CONFIDENCE_MESSAGES]
      : "Could not confidently grade this clip";

  return (
    <Card flush className="border border-signal-amber/25">
      <div className="space-y-4 p-5">
        <div>
          <p className="label mb-1 text-signal-amber">{title}</p>
          <h3 className="text-lg font-semibold text-fg">{challengeName}</h3>
          <p className="mt-2 text-sm text-fg-subtle">{message}</p>
          <p className="mt-2 text-xs text-fg-subtle">
            Fix setup — full body in frame, side angle, good lighting — then re-record.
          </p>
        </div>
        <Link
          href={captureHref as Route}
          className={linkButtonClasses({ variant: "primary", size: "lg", className: "w-full justify-center" })}
        >
          Re-record with setup guide
        </Link>
        <Link
          href={"/app/grade" as Route}
          className={linkButtonClasses({ variant: "secondary", size: "sm", className: "w-full justify-center" })}
        >
          Upload another clip
        </Link>
      </div>
    </Card>
  );
}

export function GameResultSummary({ result }: { result: TrainingGameResultViewModel }) {
  return (
    <Card flush>
      <div className="p-5">
        <p className="label mb-1">Result</p>
        <h3 className="text-xl font-semibold text-fg">{result.challenge.name}</h3>
        <p className="mt-2 text-sm text-fg-subtle">{result.summary}</p>
        <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
          <p className="text-fg">Attempt Score: {result.attempt.totalScore ?? "—"}</p>
          <p className="text-fg">Previous Best: {result.personalBest ?? "—"}</p>
          <p className="text-fg">Rank: {result.currentRank ?? "—"}</p>
          <p className="text-fg">Percentile (beta estimate): {result.percentilePlaceholder ?? "—"}</p>
        </div>
      </div>
    </Card>
  );
}

export function GameScoreBreakdown({ result }: { result: TrainingGameResultViewModel }) {
  return (
    <Card flush>
      <div className="p-5">
        <p className="label mb-3">Score Breakdown</p>
        <div className="space-y-2">
          {result.categoryBreakdown.map((row) => (
            <div key={row.id} className="flex items-center justify-between text-sm">
              <span className="text-fg-subtle">{row.label}</span>
              <span className="font-mono text-fg">
                {row.value != null ? row.value : row.note ?? "Not enough data"}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

export function PersonalBestCard({
  score,
  delta,
}: {
  score: number | null;
  delta: number | null;
}) {
  return (
    <Card flush>
      <div className="p-5">
        <p className="label mb-1">Personal Best</p>
        <p className="text-xl font-semibold text-fg">{score ?? "—"}</p>
        <p className="mt-1 text-sm text-fg-subtle">
          {delta == null ? "First tracked attempt for this challenge." : `Delta vs best: ${delta >= 0 ? "+" : ""}${delta}`}
        </p>
      </div>
    </Card>
  );
}

export function GameLeaderboard({
  entries,
}: {
  entries: TrainingGameLeaderboardEntry[];
}) {
  if (entries.length === 0) {
    return (
      <Card flush>
        <div className="p-5">
          <EmptyState
            title="No leaderboard entries yet."
            description="Complete an attempt to seed your personal leaderboard."
            compact
          />
        </div>
      </Card>
    );
  }
  return (
    <Card flush>
      <div className="p-5">
        <p className="label mb-3">Leaderboard Preview</p>
        <div className="space-y-2">
          {entries.map((entry) => (
            <div key={entry.attemptId} className="flex items-center justify-between text-sm">
              <span className="text-fg-subtle">#{entry.rank}</span>
              <span className="font-mono text-fg">{entry.totalScore}</span>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

export function ChallengeFriendCTA({ challengeName }: { challengeName: string }) {
  return (
    <Card flush>
      <div className="p-5">
        <p className="text-sm text-fg-subtle">
          Finished {challengeName}. Challenge a friend by sharing your score screenshot in beta.
        </p>
      </div>
    </Card>
  );
}

export function GameModesHub({
  modes,
  challengeCounts,
}: {
  modes: TrainingGameMode[];
  challengeCounts: Record<string, number>;
}) {
  return (
    <section className="grid grid-cols-1 gap-3">
      {modes.map((mode) => (
        <GameModeCard
          key={mode.id}
          mode={mode}
          challengeCount={challengeCounts[mode.id] ?? 0}
        />
      ))}
    </section>
  );
}
