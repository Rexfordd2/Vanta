import type { Route } from "next";
import Link from "next/link";
import {
  InstrumentPanel,
  MetricReadout,
  SignalState,
} from "@/components/ui/performance-system";
import {
  formatPayoutZoneLabel,
  formatSponsoredEventMoney,
  getPublicSponsoredEventTotalPurseCents,
  type PublicSponsoredArcadeEvent,
} from "@/lib/game/arcade-sponsored-event-public";
import { getTrainingGameChallenge } from "@/lib/game/training-game-config";

function publicationTone(
  state: PublicSponsoredArcadeEvent["publicationState"]
): "neutral" | "info" | "positive" {
  if (state === "live") return "positive";
  if (state === "scheduled") return "info";
  return "neutral";
}

function formatEventDate(value: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

export function SponsorReadyEmptyState() {
  return (
    <InstrumentPanel
      eyebrow="Cash boards"
      title="Sponsor slot ready."
      description="No funded sponsor event is public yet. A validated event added to the sponsor registry will appear here automatically."
      status={<SignalState tone="stable">Infrastructure ready</SignalState>}
    >
      <div className="grid grid-cols-1 gap-2 px-4 py-4 sm:grid-cols-3 sm:px-5">
        <MetricReadout
          label="Sponsor"
          value="Plug in"
          detail="Brand + campaign"
        />
        <MetricReadout
          label="Purse"
          value="Validate"
          detail="Funding + payouts"
        />
        <MetricReadout
          label="Board"
          value="Publish"
          detail="Rules + eligibility"
        />
      </div>
    </InstrumentPanel>
  );
}

export function SponsoredEventCard({
  event,
}: {
  event: PublicSponsoredArcadeEvent;
}) {
  const totalPurse = getPublicSponsoredEventTotalPurseCents(event);

  return (
    <Link
      href={`/app/game-modes/events/${event.id}` as Route}
      className="block rounded-sm border border-signal-green/25 bg-raised shadow-vanta-sm transition-[border-color,transform,box-shadow] duration-vanta ease-vanta hover:-translate-y-px hover:border-signal-green/45 hover:shadow-vanta-md"
    >
      <div className="p-4">
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:justify-between">
          <div className="min-w-0">
            <p className="label mb-1">Sponsored cash board</p>
            <h3 className="text-lg font-semibold text-fg">{event.title}</h3>
            <p className="mt-1 text-sm text-fg-muted">
              Sponsored by {event.sponsor.name}
            </p>
          </div>
          <SignalState tone={publicationTone(event.publicationState)}>
            {event.publicationState}
          </SignalState>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <MetricReadout
            label="Purse"
            value={formatSponsoredEventMoney(totalPurse, event.currency)}
            detail="Funded event purse"
            emphasis
          />
          <MetricReadout
            label="Boards"
            value={event.boards.length}
            detail="Published competition boards"
          />
          <MetricReadout
            label="Window"
            value={formatEventDate(event.schedule.startsAt)}
            detail={`Closes ${formatEventDate(event.schedule.endsAt)}`}
          />
        </div>
      </div>
    </Link>
  );
}

export function SponsoredEventDetail({
  event,
}: {
  event: PublicSponsoredArcadeEvent;
}) {
  const totalPurse = getPublicSponsoredEventTotalPurseCents(event);

  return (
    <div className="space-y-3">
      <InstrumentPanel
        eyebrow="Vanta / Cash Board"
        title={event.title}
        description={`Sponsored by ${event.sponsor.name}. Athlete entry is free; payouts follow the published event rules.`}
        tone="command"
        status={
          <SignalState tone={publicationTone(event.publicationState)}>
            {event.publicationState}
          </SignalState>
        }
      >
        <div className="grid grid-cols-1 gap-2 px-4 py-4 sm:grid-cols-3 sm:px-5">
          <MetricReadout
            label="Total purse"
            value={formatSponsoredEventMoney(totalPurse, event.currency)}
            detail="Funded public payout total"
            emphasis
          />
          <MetricReadout
            label="Entry"
            value="$0"
            detail="No participant-funded pot"
          />
          <MetricReadout
            label="Boards"
            value={event.boards.length}
            detail="Independent payout boards"
          />
        </div>
      </InstrumentPanel>

      {event.boards.map((board) => {
        const challenge = getTrainingGameChallenge(
          board.modeId,
          board.challengeId
        );

        return (
          <InstrumentPanel
            key={board.id}
            eyebrow={`${board.laneId} board`}
            title={board.title}
            description={
              challenge
                ? `${challenge.name} · ${challenge.summary}`
                : `${board.modeId} / ${board.challengeId}`
            }
            status={
              <SignalState tone="positive">
                {formatSponsoredEventMoney(board.purseCents, event.currency)}
              </SignalState>
            }
          >
            <div className="divide-y divide-edge/55">
              {board.payouts.map((payout) => (
                <div
                  key={payout.id}
                  className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5"
                >
                  <div>
                    <span className="text-sm text-fg-muted">
                      {formatPayoutZoneLabel(payout)}
                    </span>
                    <span className="mt-0.5 block text-[10px] uppercase tracking-[0.12em] text-fg-subtle">
                      Zone total
                    </span>
                  </div>
                  <span className="font-mono text-sm font-semibold tabular-nums text-fg">
                    {formatSponsoredEventMoney(
                      payout.totalAmountCents,
                      event.currency
                    )}
                  </span>
                </div>
              ))}
            </div>
          </InstrumentPanel>
        );
      })}

      <InstrumentPanel
        eyebrow="Eligibility + rules"
        title="Know the ticket before you enter."
        description={event.eligibility.eligibilitySummary}
        status={<SignalState tone="verified">Official rules</SignalState>}
      >
        <div className="grid grid-cols-1 gap-2 px-4 py-4 sm:grid-cols-3 sm:px-5">
          <MetricReadout
            label="Minimum age"
            value={event.eligibility.minAge}
            detail="Event-configured requirement"
          />
          <MetricReadout
            label="Regions"
            value={event.eligibility.allowedRegions.length}
            detail={event.eligibility.allowedRegions.join(", ")}
          />
          <MetricReadout
            label="Attempts"
            value={event.entry.maxQualifyingAttemptsPerAthlete}
            detail="Maximum qualifying attempts"
          />
        </div>
        <div className="flex flex-col gap-2 border-t border-edge/55 px-4 py-4 sm:flex-row sm:px-5">
          <a
            href={event.rules.officialRulesUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-medium text-signal-blue underline-offset-4 hover:underline"
          >
            Official rules
          </a>
          <a
            href={event.rules.disputeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-fg-muted underline-offset-4 hover:text-fg hover:underline"
          >
            Event support / disputes
          </a>
        </div>
      </InstrumentPanel>
    </div>
  );
}
