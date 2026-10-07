"use client";

import { LOW_CONFIDENCE_MESSAGES } from "@/types/analysis-result";
import type { Route } from "next";
import Link from "next/link";
import { ArrowRight, Crosshair, Gauge, Radar, RotateCcw, ShieldCheck } from "lucide-react";
import { Button, linkButtonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  EvidenceRail,
  InstrumentPanel,
  MetricReadout,
  PrimaryReadout,
  SignalState,
  type VantaSignalTone,
} from "@/components/ui/performance-system";
import type {
  TrainingGameChallenge,
  TrainingGameLeaderboardEntry,
  TrainingGameMode,
  TrainingGameResultViewModel,
} from "@/types/training-games";
import { cn } from "@/lib/utils";

function movementProfileLabel(movementId: string): string {
  return movementId
    .split("-")
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(" ");
}

function difficultyTone(
  difficulty: TrainingGameChallenge["difficulty"]
): VantaSignalTone {
  if (difficulty === "monster") return "critical";
  if (difficulty === "survivor") return "warning";
  return "info";
}

function confidencePresentation(result: TrainingGameResultViewModel): {
  label: string;
  tone: VantaSignalTone;
  detail: string;
} {
  const confidence = result.attempt.score?.confidence;
  if (!confidence || !confidence.known) {
    return {
      label: "Evidence recorded",
      tone: "info",
      detail: "The attempt scored, but a numeric confidence value is not available in this result payload.",
    };
  }
  if (confidence.requiresReview || confidence.level === "medium") {
    return {
      label: "Review",
      tone: "warning",
      detail:
        confidence.reasons?.[0] ??
        "The result is usable as beta feedback, with evidence that still deserves review.",
    };
  }
  if (confidence.level === "low") {
    return {
      label: "Low confidence",
      tone: "critical",
      detail:
        confidence.reasons?.[0] ??
        "The capture does not support a strong automated scoring claim.",
    };
  }
  return {
    label:
      confidence.level === "high"
        ? "High confidence"
        : confidence.score != null
          ? `Confidence ${Math.round(confidence.score)}`
          : "Reliable evidence",
    tone: "verified",
    detail:
      confidence.reasons?.[0] ??
      "The capture met the current reliability gate used for Arcade scoring.",
  };
}

export function LoadingState({ title, detail }: { title: string; detail?: string }) {
  return (
    <InstrumentPanel
      eyebrow="Vanta / Arcade"
      title={title}
      description={detail ?? "Loading..."}
      tone="info"
      status={<SignalState tone="info">Working</SignalState>}
    >
      <div className="px-4 py-4 sm:px-5" aria-hidden>
        <div className="h-1 overflow-hidden rounded-full bg-depth">
          <div className="h-full w-2/3 animate-vanta-progress bg-signal-blue" />
        </div>
      </div>
    </InstrumentPanel>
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
    <InstrumentPanel
      eyebrow="Action required"
      title={title}
      description={detail}
      status={<SignalState tone="critical">Blocked</SignalState>}
    >
      {actionHref && actionLabel ? (
        <div className="px-4 py-4 sm:px-5">
          <Link
            href={actionHref}
            className={linkButtonClasses({
              variant: "secondary",
              size: "sm",
              className: "w-full justify-center",
            })}
          >
            {actionLabel}
          </Link>
        </div>
      ) : null}
    </InstrumentPanel>
  );
}

export function GameModeHero({ mode }: { mode: TrainingGameMode }) {
  return (
    <InstrumentPanel
      eyebrow="Arcade lane"
      title={mode.heroTitle}
      description={mode.heroSubtitle}
      tone="command"
      status={<SignalState tone="info">Beta</SignalState>}
    >
      <div className="grid grid-cols-2 gap-2 px-4 py-4 sm:px-5">
        <MetricReadout label="Purpose" value="Repeat" detail="Use feedback to improve the next rep." />
        <MetricReadout label="Truth rule" value="Evidence" detail="No universal athleticism score." />
      </div>
    </InstrumentPanel>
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
    <Link
      href={`/app/game-modes/${mode.id}` as Route}
      className={cn(
        "group block rounded-sm border border-edge/85 bg-raised shadow-vanta-sm ring-1 ring-inset ring-white/[0.04]",
        "transition-[border-color,background-color,transform,box-shadow] duration-vanta ease-vanta",
        "hover:-translate-y-px hover:border-edge-strong hover:bg-depth hover:shadow-vanta-md"
      )}
    >
      <div className="flex items-start justify-between gap-4 p-4">
        <div className="min-w-0">
          <p className="label mb-1">Arcade mode</p>
          <h2 className="text-lg font-semibold text-fg">{mode.name}</h2>
          <p className="mt-1 text-sm leading-relaxed text-fg-subtle">{mode.shortDescription}</p>
        </div>
        <ArrowRight
          className="mt-1 size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5"
          aria-hidden
        />
      </div>
      <div className="flex items-center justify-between border-t border-edge/55 px-4 py-3">
        <SignalState tone="neutral">{challengeCount} challenges</SignalState>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
          Open lane
        </span>
      </div>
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
    <Link
      href={`/app/game-modes/${modeId}/${challenge.id}` as Route}
      className={cn(
        "group block rounded-sm border border-edge/80 bg-raised shadow-vanta-sm",
        "transition-[border-color,background-color,transform] duration-vanta ease-vanta",
        "hover:-translate-y-px hover:border-edge-strong hover:bg-depth"
      )}
    >
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-base font-semibold text-fg">{challenge.name}</p>
            <p className="mt-1 text-sm leading-relaxed text-fg-subtle">{challenge.summary}</p>
          </div>
          <SignalState tone={difficultyTone(challenge.difficulty)}>
            {challenge.difficulty}
          </SignalState>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <MetricReadout
            label="Profile"
            value={movementProfileLabel(challenge.movementId)}
            detail="Current Vanta scoring profile"
          />
          <MetricReadout
            label={challenge.timeCapSec ? "Time cap" : "Target"}
            value={
              challenge.timeCapSec
                ? `${challenge.timeCapSec}s`
                : challenge.targetBpm
                  ? `${challenge.targetBpm}`
                  : "Open"
            }
            detail={challenge.timeCapSec ? "Mission window" : challenge.targetBpm ? "BPM" : "No time cap"}
          />
        </div>
      </div>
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
    <InstrumentPanel
      eyebrow={modeName}
      title={challenge.name}
      description={challenge.summary}
      tone="command"
      status={<SignalState tone={difficultyTone(challenge.difficulty)}>{challenge.difficulty}</SignalState>}
    >
      <div className="grid grid-cols-2 gap-2 px-4 py-4 sm:px-5">
        <MetricReadout
          label="Scoring profile"
          value={movementProfileLabel(challenge.movementId)}
          detail="Scores stay movement-specific."
          emphasis
        />
        <MetricReadout
          label="Cadence"
          value={challenge.targetBpm ? `${challenge.targetBpm}` : "Self"}
          detail={challenge.targetBpm ? "Target BPM" : "Athlete controlled"}
        />
        {challenge.timeCapSec ? (
          <MetricReadout label="Mission window" value={`${challenge.timeCapSec}s`} detail="Time cap" />
        ) : null}
        <MetricReadout
          label="Comparison"
          value="Personal"
          detail="No global percentile or cross-movement ranking."
        />
      </div>
      <div className="border-t border-edge/55 px-4 py-3 sm:px-5">
        <p className="text-xs leading-relaxed text-fg-subtle">
          Beta contract: this challenge uses Vanta&apos;s current {movementProfileLabel(challenge.movementId)} profile.
          The challenge name does not create a new biomechanics model.
        </p>
      </div>
    </InstrumentPanel>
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
    <InstrumentPanel
      eyebrow="Command"
      title="One clean attempt"
      description="Capture the movement, let Vanta check the evidence, then use one correction on the next rep."
      tone="command"
      status={<SignalState tone="verified">Evidence first</SignalState>}
    >
      <div className="px-4 py-4 sm:px-5">
        <Button
          type="button"
          variant="primary"
          size="lg"
          fullWidth
          onClick={onStart}
          disabled={pending}
        >
          {pending ? "Starting…" : "Start attempt"}
        </Button>
      </div>
    </InstrumentPanel>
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
    <InstrumentPanel
      eyebrow="Attempt pipeline"
      title={repCaptureId ? "Capture linked" : "Ready for capture"}
      description="Arcade uses the same Vanta evidence pipeline as Grade. A weak capture is re-recorded instead of forced into a score."
      tone="info"
      status={
        <SignalState tone={repCaptureId ? "verified" : "info"}>
          {repCaptureId ? "Linked" : "Ready"}
        </SignalState>
      }
    >
      <div className="px-4 py-4 sm:px-5">
        <EvidenceRail
          steps={[
            {
              label: "Challenge",
              state: "complete",
              detail: "Movement profile and scoring contract selected.",
            },
            {
              label: "Capture",
              state: repCaptureId ? "complete" : "active",
              detail: repCaptureId
                ? "A clip is attached to this attempt."
                : "Full body, supported angle, and usable lighting matter.",
            },
            {
              label: "Observability",
              state: repCaptureId ? "active" : "pending",
              detail: "Vanta checks whether the clip supports scoring before publishing a result.",
            },
            {
              label: "Result",
              state: "gated",
              detail: "Unlocks only after the analysis reaches a terminal state.",
            },
          ]}
        />
      </div>
      <div className="border-t border-edge/55 px-4 py-4 sm:px-5">
        <Link
          href={`${captureHref}${captureHref.includes("?") ? "&" : "?"}capture=open` as Route}
          className={linkButtonClasses({
            variant: "primary",
            size: "lg",
            className: "w-full justify-center",
          })}
        >
          {repCaptureId ? "Capture another clip" : "Launch capture"}
        </Link>
        {repCaptureId ? (
          <Link
            href={`/app/processing/${repCaptureId}` as Route}
            className={linkButtonClasses({
              variant: "secondary",
              size: "sm",
              className: "mt-2 w-full justify-center",
            })}
          >
            Resume processing
          </Link>
        ) : null}
      </div>
    </InstrumentPanel>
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
    <InstrumentPanel
      eyebrow="Evidence gate"
      title={challengeName}
      description={message}
      tone="command"
      status={<SignalState tone="warning">Recapture</SignalState>}
    >
      <div className="px-4 py-4 sm:px-5">
        <EvidenceRail
          steps={[
            { label: "Capture", state: "complete", detail: "The clip reached Vanta." },
            {
              label: "Observability",
              state: "review",
              detail: "The current evidence is not strong enough for a reliable Arcade score.",
            },
            {
              label: "Score",
              state: "gated",
              detail: "No competitive result is published from low-confidence evidence.",
            },
          ]}
        />
      </div>
      <div className="border-t border-edge/55 px-4 py-4 sm:px-5">
        <Link
          href={captureHref as Route}
          className={linkButtonClasses({
            variant: "primary",
            size: "lg",
            className: "w-full justify-center",
          })}
        >
          Re-record with setup guide
        </Link>
        <Link
          href={"/app/grade" as Route}
          className={linkButtonClasses({
            variant: "secondary",
            size: "sm",
            className: "mt-2 w-full justify-center",
          })}
        >
          Upload another clip
        </Link>
      </div>
    </InstrumentPanel>
  );
}

export function GameResultSummary({ result }: { result: TrainingGameResultViewModel }) {
  const score = result.attempt.totalScore;
  const previousBest = result.personalBest;
  const delta = score != null && previousBest != null ? score - previousBest : null;
  const confidence = confidencePresentation(result);
  const biggestLeak = result.corrections[0] ?? "No major fault surfaced in this result.";
  const nextRep =
    result.suggestedExercises[0] ??
    "Repeat the movement with the same setup and look for a more stable rep.";

  return (
    <div className="space-y-3">
      <PrimaryReadout
        label={result.challenge.name}
        value={score ?? "—"}
        status={<SignalState tone={confidence.tone}>{confidence.label}</SignalState>}
        support={
          delta == null
            ? previousBest == null
              ? "First tracked result for this challenge."
              : "Personal comparison unavailable."
            : `${delta >= 0 ? "+" : ""}${delta} vs previous best`
        }
      />

      <InstrumentPanel
        eyebrow="Next rep"
        title={nextRep}
        description={result.summary}
        tone="command"
        status={<RotateCcw className="size-4 text-signal-red" aria-hidden />}
      >
        <div className="grid grid-cols-1 gap-2 px-4 py-4 sm:grid-cols-2 sm:px-5">
          <div className="rounded-sm border border-signal-red/20 bg-signal-red/[0.055] p-3">
            <div className="flex items-center gap-2">
              <Crosshair className="size-4 text-signal-red" aria-hidden />
              <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-signal-red">
                Biggest leak
              </p>
            </div>
            <p className="mt-2 text-sm font-medium leading-relaxed text-fg">{biggestLeak}</p>
          </div>
          <div className="rounded-sm border border-signal-verified/20 bg-signal-verified/[0.045] p-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-signal-verified" aria-hidden />
              <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-signal-verified">
                Evidence
              </p>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-fg-muted">{confidence.detail}</p>
          </div>
        </div>
      </InstrumentPanel>
    </div>
  );
}

export function JointMapEvidencePanel({
  result,
}: {
  result: TrainingGameResultViewModel;
}) {
  const confidence = confidencePresentation(result);
  const confidenceState =
    confidence.tone === "critical"
      ? "review"
      : confidence.tone === "warning"
        ? "review"
        : "complete";

  return (
    <InstrumentPanel
      eyebrow="Joint Map"
      title="Evidence path"
      description="What supports this result—and what Vanta intentionally does not claim."
      tone="info"
      status={<SignalState tone={confidence.tone}>{confidence.label}</SignalState>}
    >
      <div className="px-4 py-4 sm:px-5">
        <EvidenceRail
          steps={[
            {
              label: "Capture series",
              state: "complete",
              detail: "Video-derived observations are the source evidence for this Arcade result.",
            },
            {
              label: "Observability",
              state: confidenceState,
              detail: confidence.detail,
            },
            {
              label: "Movement profile",
              state: "complete",
              detail: movementProfileLabel(result.challenge.movementId),
            },
            {
              label: "Phase-aware scoring",
              state: "gated",
              detail:
                "Joint Map phase events remain video-derived proxies and do not change the score until validation and repeatability gates pass.",
            },
            {
              label: "Kinetics",
              state: "gated",
              detail:
                "Phone video does not directly measure force, impulse, RFD, ground reaction force, or joint kinetics.",
            },
          ]}
        />
      </div>
    </InstrumentPanel>
  );
}

export function GameScoreBreakdown({ result }: { result: TrainingGameResultViewModel }) {
  return (
    <InstrumentPanel
      eyebrow="Instrument readout"
      title="Score breakdown"
      description="Movement-specific supporting metrics. Missing measurements stay missing."
      status={<Gauge className="size-4 text-fg-subtle" aria-hidden />}
    >
      <div className="grid grid-cols-2 gap-2 px-4 py-4 sm:px-5">
        {result.categoryBreakdown.map((row) => (
          <MetricReadout
            key={row.id}
            label={row.label}
            value={row.value != null ? row.value : "—"}
            detail={row.value == null ? row.note ?? "Not enough data" : "0–100 within this challenge"}
          />
        ))}
      </div>
    </InstrumentPanel>
  );
}

export function PersonalBestCard({
  score,
  delta,
}: {
  score: number | null;
  delta: number | null;
}) {
  const improved = delta != null && delta > 0;
  return (
    <InstrumentPanel
      eyebrow="Personal record"
      title={score == null ? "Build your baseline" : "Previous best"}
      description={
        delta == null
          ? "Complete more reliable attempts to build a personal comparison."
          : improved
            ? `New result improved by +${delta}.`
            : delta === 0
              ? "New result matched your previous best."
              : `New result was ${Math.abs(delta)} points below your previous best.`
      }
      tone={improved ? "success" : "neutral"}
      status={
        <SignalState tone={improved ? "positive" : "neutral"}>
          {improved ? "Improved" : "Personal"}
        </SignalState>
      }
    >
      <div className="px-4 py-4 sm:px-5">
        <MetricReadout
          label="Previous best"
          value={score ?? "—"}
          detail="Same challenge only"
          emphasis
        />
      </div>
    </InstrumentPanel>
  );
}

export function GameLeaderboard({
  entries,
}: {
  entries: TrainingGameLeaderboardEntry[];
}) {
  if (entries.length === 0) {
    return (
      <InstrumentPanel
        eyebrow="Personal history"
        title="Your attempts"
        description="No scored attempts are available yet."
      >
        <div className="px-4 py-4 sm:px-5">
          <EmptyState
            title="Build your first baseline."
            description="Reliable results for this same challenge will appear here."
            compact
          />
        </div>
      </InstrumentPanel>
    );
  }

  return (
    <InstrumentPanel
      eyebrow="Personal history"
      title="Your attempts"
      description="Private challenge history—not a population leaderboard."
      status={<SignalState tone="neutral">{entries.length} saved</SignalState>}
    >
      <div className="divide-y divide-edge/55">
        {entries.map((entry) => (
          <div key={entry.attemptId} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="min-w-0">
              <p className="text-sm font-medium text-fg">
                {entry.isPersonalBest ? "Personal best" : "Scored attempt"}
              </p>
              <p className="mt-0.5 text-xs text-fg-subtle">
                {new Date(entry.completedAt).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </p>
            </div>
            <span className="shrink-0 font-mono text-xl font-semibold tabular-nums text-fg">
              {entry.totalScore}
            </span>
          </div>
        ))}
      </div>
    </InstrumentPanel>
  );
}

export function ChallengeFriendCTA({ challengeName }: { challengeName: string }) {
  return (
    <InstrumentPanel
      eyebrow="Privacy"
      title="Personal result"
      description={`${challengeName} stays in your private attempt history. Public challenge sharing is not enabled in this pilot.`}
      status={<SignalState tone="stable">Private</SignalState>}
    >
      <div className="flex items-center gap-2 px-4 py-3 text-xs text-fg-subtle sm:px-5">
        <Radar className="size-4 shrink-0 text-signal-stable" aria-hidden />
        Share mechanics can be added later without turning personal history into a fake global ranking.
      </div>
    </InstrumentPanel>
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
    <div className="space-y-4">
      <InstrumentPanel
        eyebrow="Vanta / Arcade"
        title="Choose the reason you want to repeat the rep."
        description="Competition, mission pressure, or rhythm can change the experience. The evidence rules underneath do not change."
        tone="command"
        status={<SignalState tone="verified">Evidence first</SignalState>}
      >
        <div className="grid grid-cols-3 gap-2 px-4 py-4 sm:px-5">
          <MetricReadout label="Modes" value={modes.length} detail="Training lanes" />
          <MetricReadout
            label="Comparison"
            value="Self"
            detail="Challenge-specific"
          />
          <MetricReadout label="Global rank" value="Off" detail="No fake cohort" />
        </div>
      </InstrumentPanel>

      <section className="grid grid-cols-1 gap-3">
        {modes.map((mode) => (
          <GameModeCard
            key={mode.id}
            mode={mode}
            challengeCount={challengeCounts[mode.id] ?? 0}
          />
        ))}
      </section>
    </div>
  );
}
