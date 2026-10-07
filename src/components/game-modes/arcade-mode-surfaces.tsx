"use client";

import type { Route } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  InstrumentPanel,
  MetricReadout,
  SignalState,
  type VantaSignalTone,
} from "@/components/ui/performance-system";
import {
  formatMovementProfileLabel,
  getArcadeModePresentation,
  getChallengeAttributeFocus,
  type ArcadeModeVisual,
} from "@/lib/game/arcade-presentation";
import type {
  TrainingGameChallenge,
  TrainingGameMode,
} from "@/types/training-games";
import { cn } from "@/lib/utils";

const visualBorderClass: Record<ArcadeModeVisual, string> = {
  rhythm: "border-signal-stable/30",
  mission: "border-signal-amber/30",
  benchmark: "border-signal-verified/35",
};

const visualRailClass: Record<ArcadeModeVisual, string> = {
  rhythm: "bg-signal-stable",
  mission: "bg-signal-amber",
  benchmark: "bg-signal-verified",
};

function difficultyTone(
  difficulty: TrainingGameChallenge["difficulty"]
): VantaSignalTone {
  if (difficulty === "monster") return "critical";
  if (difficulty === "survivor") return "warning";
  return "info";
}

export function GameModeHero({ mode }: { mode: TrainingGameMode }) {
  const presentation = getArcadeModePresentation(mode.id);

  return (
    <InstrumentPanel
      eyebrow={presentation.eyebrow}
      title={presentation.heroTitle}
      description={presentation.heroSubtitle}
      tone="command"
      className={visualBorderClass[presentation.visual]}
      status={
        <SignalState tone={presentation.statusTone}>
          {presentation.statusLabel}
        </SignalState>
      }
    >
      <div
        className={cn(
          "h-px w-full opacity-70",
          visualRailClass[presentation.visual]
        )}
        aria-hidden
      />
      <div className="grid grid-cols-1 gap-2 px-4 py-4 sm:grid-cols-2 sm:px-5">
        <MetricReadout
          label="Purpose"
          value={presentation.purpose.value}
          detail={presentation.purpose.detail}
        />
        <MetricReadout
          label="Comparison"
          value={presentation.comparison.value}
          detail={presentation.comparison.detail}
        />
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
  const presentation = getArcadeModePresentation(mode.id);

  return (
    <Link
      href={`/app/game-modes/${mode.id}` as Route}
      className={cn(
        "group relative block overflow-hidden rounded-sm border bg-raised shadow-vanta-sm ring-1 ring-inset ring-white/[0.04]",
        visualBorderClass[presentation.visual],
        "transition-[border-color,background-color,transform,box-shadow] duration-vanta ease-vanta",
        "hover:-translate-y-px hover:border-edge-strong hover:bg-depth hover:shadow-vanta-md"
      )}
    >
      <div
        className={cn(
          "absolute inset-y-0 left-0 w-px opacity-80",
          visualRailClass[presentation.visual]
        )}
        aria-hidden
      />
      <div className="flex items-start justify-between gap-4 p-4">
        <div className="min-w-0">
          <p className="label mb-1">{presentation.eyebrow}</p>
          <h2 className="text-lg font-semibold text-fg">{mode.name}</h2>
          <p className="mt-1 text-sm leading-relaxed text-fg-subtle">
            {mode.shortDescription}
          </p>
        </div>
        <ArrowRight
          className="mt-1 size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5"
          aria-hidden
        />
      </div>
      <div className="flex flex-col items-start gap-2 border-t border-edge/55 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <SignalState tone={presentation.statusTone}>
          {challengeCount}{" "}
          {challengeCount === 1
            ? presentation.challengeNoun
            : `${presentation.challengeNoun}s`}
        </SignalState>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
          Open lane
        </span>
      </div>
    </Link>
  );
}

export function ChallengeCard({
  challenge,
}: {
  challenge: TrainingGameChallenge;
}) {
  const presentation = getArcadeModePresentation(challenge.modeId);
  const attributeFocus = presentation.showAttributeFocus
    ? getChallengeAttributeFocus(challenge)
    : [];

  return (
    <Link
      href={`/app/game-modes/${challenge.modeId}/${challenge.id}` as Route}
      className={cn(
        "group block rounded-sm border bg-raised shadow-vanta-sm",
        visualBorderClass[presentation.visual],
        "transition-[border-color,background-color,transform] duration-vanta ease-vanta",
        "hover:-translate-y-px hover:border-edge-strong hover:bg-depth"
      )}
    >
      <div className="p-4">
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:justify-between">
          <div className="min-w-0">
            <p className="label mb-1">{presentation.challengeNoun}</p>
            <p className="text-base font-semibold text-fg">{challenge.name}</p>
            <p className="mt-1 text-sm leading-relaxed text-fg-subtle">
              {challenge.summary}
            </p>
          </div>
          <SignalState tone={difficultyTone(challenge.difficulty)}>
            {challenge.difficulty}
          </SignalState>
        </div>

        {attributeFocus.length > 0 ? (
          <div
            className="mt-3 flex flex-wrap gap-1.5"
            aria-label="Trial attribute emphasis"
          >
            {attributeFocus.map((attribute) => (
              <SignalState key={attribute.category} tone="neutral">
                {attribute.label} {attribute.weightPercent}%
              </SignalState>
            ))}
          </div>
        ) : null}

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <MetricReadout
            label="Profile"
            value={formatMovementProfileLabel(challenge.movementId)}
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
            detail={
              challenge.timeCapSec
                ? "Mission window"
                : challenge.targetBpm
                  ? "BPM"
                  : "No time cap"
            }
          />
        </div>
      </div>
    </Link>
  );
}

export function ChallengeDetailPanel({
  challenge,
}: {
  challenge: TrainingGameChallenge;
}) {
  const presentation = getArcadeModePresentation(challenge.modeId);
  const attributeFocus = presentation.showAttributeFocus
    ? getChallengeAttributeFocus(challenge)
    : [];

  return (
    <InstrumentPanel
      eyebrow={`${presentation.heroTitle} / ${presentation.challengeNoun}`}
      title={challenge.name}
      description={challenge.summary}
      tone="command"
      className={visualBorderClass[presentation.visual]}
      status={
        <SignalState tone={difficultyTone(challenge.difficulty)}>
          {challenge.difficulty}
        </SignalState>
      }
    >
      <div className="grid grid-cols-1 gap-2 px-4 py-4 sm:grid-cols-2 sm:px-5">
        <MetricReadout
          label="Scoring profile"
          value={formatMovementProfileLabel(challenge.movementId)}
          detail="Scores stay movement-specific."
          emphasis
        />
        <MetricReadout
          label="Comparison"
          value={presentation.comparison.value}
          detail={presentation.comparison.detail}
        />
        <MetricReadout
          label="Cadence"
          value={challenge.targetBpm ? `${challenge.targetBpm}` : "Self"}
          detail={challenge.targetBpm ? "Target BPM" : "Athlete controlled"}
        />
        {challenge.timeCapSec ? (
          <MetricReadout
            label="Mission window"
            value={`${challenge.timeCapSec}s`}
            detail="Time cap"
          />
        ) : (
          <MetricReadout
            label="Result type"
            value={presentation.resultLabel}
            detail="Private athlete result"
          />
        )}
      </div>

      {attributeFocus.length > 0 ? (
        <div className="border-t border-edge/55 px-4 py-3 sm:px-5">
          <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-fg-subtle">
            Current trial emphasis
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {attributeFocus.map((attribute) => (
              <SignalState key={attribute.category} tone="verified">
                {attribute.label} {attribute.weightPercent}%
              </SignalState>
            ))}
          </div>
        </div>
      ) : null}

      <div className="border-t border-edge/55 px-4 py-3 sm:px-5">
        <p className="text-xs leading-relaxed text-fg-subtle">
          Beta contract: this challenge uses Vanta&apos;s current{" "}
          {formatMovementProfileLabel(challenge.movementId)} profile. The
          challenge framing does not create a new biomechanics model.
        </p>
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
        description="Benchmarking, mission pressure, or rhythm can change the experience. The evidence rules underneath do not change."
        tone="command"
        status={<SignalState tone="verified">Evidence first</SignalState>}
      >
        <div className="grid grid-cols-1 gap-2 px-4 py-4 sm:grid-cols-3 sm:px-5">
          <MetricReadout
            label="Modes"
            value={modes.length}
            detail="Training lanes"
          />
          <MetricReadout
            label="Comparison"
            value="Self"
            detail="Challenge-specific"
          />
          <MetricReadout
            label="Global rank"
            value="Off"
            detail="No fake cohort"
          />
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
