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
import {
  ARCADE_COMPETITION_LANES,
  ARCADE_EARNINGS_VISION,
  ARCADE_REWARD_CONTRACT,
  ARENA_SOCIAL_MODES,
  getArcadeCompetitionLane,
} from "@/lib/game/arcade-competition";
import {
  SponsoredEventCard,
  SponsorReadyEmptyState,
} from "@/components/game-modes/sponsored-event-surfaces";
import type { PublicSponsoredArcadeEvent } from "@/lib/game/arcade-sponsored-event-public";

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

export function ArcadeCompetitionOverview({
  sponsoredEvents,
}: {
  sponsoredEvents: readonly PublicSponsoredArcadeEvent[];
}) {
  return (
    <div className="space-y-3">
      <InstrumentPanel
        eyebrow="Vanta / The Floor"
        title="Four boards. Four ways to win."
        description="Raw performance, improvement, repeatability, and community contribution each get their own board so different athletes can own different edges."
        tone="command"
        status={<SignalState tone="verified">Board system</SignalState>}
      >
        <div className="grid grid-cols-1 gap-2 px-4 py-4 sm:grid-cols-2 sm:px-5">
          {ARCADE_COMPETITION_LANES.map((lane) => (
            <div
              key={lane.id}
              className="rounded-sm border border-edge/55 bg-depth/45 p-3 shadow-vanta-inset"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-fg">
                  {lane.name}
                </p>
                <SignalState tone={lane.tone}>{lane.boardLabel}</SignalState>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-fg-muted">
                {lane.winCondition}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-fg-subtle">
                Edge: {lane.athleteEdge}
              </p>
            </div>
          ))}
        </div>
      </InstrumentPanel>

      <InstrumentPanel
        eyebrow="Prize floor"
        title="Sponsor-funded purses. Athlete entry $0."
        description="When a real event is funded, Vanta can publish the purse, payout line, board rules, and eligibility. Until then, no fake cash amount appears."
        tone="info"
        status={<SignalState tone="stable">Purse-ready</SignalState>}
      >
        <div className="grid grid-cols-1 gap-2 px-4 py-4 sm:grid-cols-3 sm:px-5">
          <MetricReadout
            label="Athlete entry"
            value="$0"
            detail="No participant buy-in"
          />
          <MetricReadout
            label="Purse source"
            value="Sponsor"
            detail="Or Vanta-funded event"
          />
          <MetricReadout
            label="Payout zone"
            value="Rules"
            detail="Published per funded board"
          />
        </div>
      </InstrumentPanel>

      <section className="space-y-2" aria-label="Sponsored cash boards">
        <div className="flex items-center justify-between gap-3 px-1">
          <p className="label">Sponsored cash boards</p>
          <SignalState tone="stable">
            {sponsoredEvents.length > 0 ? `${sponsoredEvents.length} public` : "Ready"}
          </SignalState>
        </div>
        {sponsoredEvents.length > 0 ? (
          <div className="grid grid-cols-1 gap-3">
            {sponsoredEvents.map((event) => (
              <SponsoredEventCard key={event.id} event={event} />
            ))}
          </div>
        ) : (
          <SponsorReadyEmptyState />
        )}
      </section>

      <InstrumentPanel
        eyebrow="Pro board / roadmap"
        title="Stay in the money by staying on the board."
        description={ARCADE_EARNINGS_VISION.endState}
        status={<SignalState tone="positive">Earnings path</SignalState>}
      >
        <div className="grid grid-cols-1 gap-2 px-4 py-4 sm:grid-cols-3 sm:px-5">
          <MetricReadout
            label="Event purses"
            value="Earn"
            detail="Sponsor-funded cash boards"
          />
          <MetricReadout
            label="Season board"
            value="Hold"
            detail="Recurring standings + bonuses"
          />
          <MetricReadout
            label="Brand bounties"
            value="Unlock"
            detail="Verified-performance opportunities"
          />
        </div>
      </InstrumentPanel>

      <InstrumentPanel
        eyebrow="Progression"
        title="Casino energy without a cash-like token."
        description="Arcade XP drives progression and status. Cash prizes stay attached to funded event rules, not to a redeemable in-app currency."
        status={<SignalState tone="warning">XP ≠ cash</SignalState>}
      >
        <div className="grid grid-cols-1 gap-2 px-4 py-4 sm:grid-cols-3 sm:px-5">
          <MetricReadout
            label="Currency"
            value={ARCADE_REWARD_CONTRACT.progressionCurrency.name}
            detail="Progression only"
          />
          <MetricReadout
            label="Cash value"
            value="None"
            detail="Not bought, sold, or transferred"
          />
          <MetricReadout
            label="Quality cap"
            value={ARCADE_REWARD_CONTRACT.qualityBonusAttemptCapPerDay}
            detail="Bonus attempts per day"
          />
        </div>
      </InstrumentPanel>
    </div>
  );
}

export function ArenaSocialEntry() {
  return (
    <InstrumentPanel
      eyebrow="Vanta / Arena"
      title="Play with your people."
      description="Party rooms, private challenges, gym nights, and crews score the same recorded Vanta attempts, with each score's measurement shown. Each mode competes on one board lane. No cash, no wagers."
      tone="command"
      status={<SignalState tone="stable">Social play</SignalState>}
    >
      <ul className="grid grid-cols-1 gap-2 px-4 py-4 sm:grid-cols-2 sm:px-5">
        {ARENA_SOCIAL_MODES.map((mode) => {
          const lane = getArcadeCompetitionLane(mode.lane);
          return (
            <li key={mode.id}>
              <Link
                href={mode.href as Route}
                className={cn(
                  "group flex h-full min-h-[44px] flex-col gap-2 rounded-sm border border-edge/55 bg-depth/45 p-3 shadow-vanta-inset",
                  "transition-[border-color,background-color] duration-vanta ease-vanta hover:border-edge-strong hover:bg-depth"
                )}
              >
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-fg">
                    {mode.name}
                  </span>
                  <SignalState tone={lane.tone}>{lane.name} lane</SignalState>
                </span>
                <span className="text-sm leading-relaxed text-fg-muted">{mode.detail}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="border-t border-edge/55 px-4 py-3 sm:px-5">
        <Link
          href={"/app/arena" as Route}
          className="inline-flex min-h-[44px] items-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-fg-muted transition-colors duration-vanta ease-vanta hover:text-fg"
        >
          Open Arena
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </div>
    </InstrumentPanel>
  );
}

export function GameModesHub({
  modes,
  challengeCounts,
  sponsoredEvents,
}: {
  modes: TrainingGameMode[];
  challengeCounts: Record<string, number>;
  sponsoredEvents: readonly PublicSponsoredArcadeEvent[];
}) {
  return (
    <div className="space-y-4">
      <InstrumentPanel
        eyebrow="Vanta / Arcade"
        title="Enter the Floor."
        description="Choose a training lane, then compete on the board that gives your strengths the best edge. The evidence rules underneath do not change."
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

      <ArenaSocialEntry />

      <ArcadeCompetitionOverview sponsoredEvents={sponsoredEvents} />
    </div>
  );
}
