import { z } from "zod";
import { getTrainingGameChallenge } from "@/lib/game/training-game-config";
import type { ArcadeCompetitionLaneId } from "@/lib/game/arcade-competition";

const HTTPS_URL = z
  .string()
  .url()
  .refine((value) => value.startsWith("https://"), "Must use https://");

const SLUG = z
  .string()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const MODE_ID = z.enum([
  "just-lift",
  "apocalyptic-training",
  "athletic-trials",
]);

const LANE_ID = z.enum(["open", "climb", "lock-in", "crew"]);

const payoutZoneSchema = z.object({
  id: SLUG,
  label: z.string().min(1).max(80),
  amountCents: z.number().int().positive(),
  placement: z
    .object({
      from: z.number().int().positive(),
      to: z.number().int().positive(),
    })
    .optional(),
});

const sponsoredBoardSchema = z.object({
  id: SLUG,
  title: z.string().min(1).max(100),
  laneId: LANE_ID,
  modeId: MODE_ID,
  challengeId: SLUG,
  purseCents: z.number().int().positive(),
  payouts: z.array(payoutZoneSchema).min(1),
});

export const sponsoredArcadeEventSchema = z.object({
  id: SLUG,
  title: z.string().min(1).max(120),
  sponsor: z.object({
    id: SLUG,
    name: z.string().min(1).max(120),
    campaignName: z.string().min(1).max(120).optional(),
    websiteUrl: HTTPS_URL,
    logoUrl: HTTPS_URL.optional(),
  }),
  publicationState: z.enum(["draft", "scheduled", "live", "closed"]),
  schedule: z.object({
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
  }),
  funding: z.object({
    source: z.enum(["sponsor", "platform"]),
    status: z.enum(["committed", "funded"]),
    currency: z.literal("USD"),
    fundedAmountCents: z.number().int().nonnegative(),
  }),
  entry: z.object({
    feeCents: z.literal(0),
    participantFundingAllowed: z.literal(false),
    maxQualifyingAttemptsPerAthlete: z.number().int().positive().max(100),
  }),
  eligibility: z.object({
    minAge: z.number().int().min(13).max(100),
    allowedRegions: z.array(z.string().min(2).max(80)).min(1),
    eligibilitySummary: z.string().min(1).max(500),
  }),
  evidence: z.object({
    minimumConfidenceLevel: z.literal("high"),
    excludeReviewHold: z.literal(true),
  }),
  rules: z.object({
    officialRulesUrl: HTTPS_URL,
    version: z.string().min(1).max(80),
    disputeUrl: HTTPS_URL,
  }),
  payoutOperations: z.object({
    status: z.enum(["not_configured", "ready"]),
    method: z.enum(["manual", "stripe_connect", "other"]),
    taxWorkflowConfirmed: z.boolean(),
    supportUrl: HTTPS_URL,
  }),
  boards: z.array(sponsoredBoardSchema).min(1),
});

export type SponsoredArcadeEvent = z.infer<typeof sponsoredArcadeEventSchema>;
export type SponsoredArcadeBoard = SponsoredArcadeEvent["boards"][number];
export type SponsoredEventPublicationState =
  SponsoredArcadeEvent["publicationState"];

export type SponsoredEventLaunchReadiness = {
  ready: boolean;
  blockers: string[];
  totalPublicPurseCents: number;
};

function boardPayoutTotal(board: SponsoredArcadeBoard): number {
  return board.payouts.reduce((sum, payout) => sum + payout.amountCents, 0);
}

function validatePayoutPlacements(
  board: SponsoredArcadeBoard,
  blockers: string[]
): void {
  const seen = new Set<number>();

  for (const payout of board.payouts) {
    if (!payout.placement) continue;

    if (payout.placement.to < payout.placement.from) {
      blockers.push(
        `${board.id}: payout "${payout.label}" has placement.to before placement.from`
      );
      continue;
    }

    for (
      let rank = payout.placement.from;
      rank <= payout.placement.to;
      rank += 1
    ) {
      if (seen.has(rank)) {
        blockers.push(
          `${board.id}: payout placement ${rank} appears in more than one zone`
        );
        break;
      }
      seen.add(rank);
    }
  }
}

export function getSponsoredEventLaunchReadiness(
  event: SponsoredArcadeEvent
): SponsoredEventLaunchReadiness {
  const blockers: string[] = [];
  const start = Date.parse(event.schedule.startsAt);
  const end = Date.parse(event.schedule.endsAt);

  if (!(start < end)) {
    blockers.push("Event schedule must end after it starts.");
  }

  let totalPublicPurseCents = 0;
  const boardIds = new Set<string>();

  for (const board of event.boards) {
    if (boardIds.has(board.id)) {
      blockers.push(`Duplicate board id: ${board.id}`);
    }
    boardIds.add(board.id);

    const challenge = getTrainingGameChallenge(
      board.modeId,
      board.challengeId
    );
    if (!challenge) {
      blockers.push(
        `${board.id}: challenge ${board.modeId}/${board.challengeId} does not exist`
      );
    }

    const payoutTotal = boardPayoutTotal(board);
    if (payoutTotal !== board.purseCents) {
      blockers.push(
        `${board.id}: payout zones total ${payoutTotal} cents but board purse is ${board.purseCents} cents`
      );
    }

    validatePayoutPlacements(board, blockers);
    totalPublicPurseCents += board.purseCents;
  }

  if (event.funding.status !== "funded") {
    blockers.push("Sponsor/platform funding is not marked funded.");
  }

  if (event.funding.fundedAmountCents < totalPublicPurseCents) {
    blockers.push(
      "Funded amount is smaller than the total public event purse."
    );
  }

  if (event.payoutOperations.status !== "ready") {
    blockers.push("Payout operations are not ready.");
  }

  if (!event.payoutOperations.taxWorkflowConfirmed) {
    blockers.push("Tax workflow is not confirmed.");
  }

  return {
    ready: blockers.length === 0,
    blockers,
    totalPublicPurseCents,
  };
}

export function defineSponsoredArcadeEvents(
  input: readonly unknown[]
): readonly SponsoredArcadeEvent[] {
  const events = input.map((candidate, index) => {
    const parsed = sponsoredArcadeEventSchema.safeParse(candidate);
    if (!parsed.success) {
      throw new Error(
        `Sponsored Arcade event at index ${index} is invalid: ${parsed.error.issues
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("; ")}`
      );
    }
    return parsed.data;
  });

  const eventIds = new Set<string>();
  for (const event of events) {
    if (eventIds.has(event.id)) {
      throw new Error(`Duplicate sponsored event id: ${event.id}`);
    }
    eventIds.add(event.id);

    if (event.publicationState !== "draft") {
      const readiness = getSponsoredEventLaunchReadiness(event);
      if (!readiness.ready) {
        throw new Error(
          `Sponsored event ${event.id} cannot be public: ${readiness.blockers.join(
            " | "
          )}`
        );
      }
    }
  }

  return events;
}

export function listPrizeFloorSponsoredEvents(
  events: readonly SponsoredArcadeEvent[]
): readonly SponsoredArcadeEvent[] {
  return events.filter(
    (event) =>
      event.publicationState === "scheduled" ||
      event.publicationState === "live"
  );
}

export function getSponsoredArcadeEvent(
  events: readonly SponsoredArcadeEvent[],
  eventId: string
): SponsoredArcadeEvent | null {
  return events.find((event) => event.id === eventId) ?? null;
}

export function getSponsoredEventTotalPurseCents(
  event: SponsoredArcadeEvent
): number {
  return event.boards.reduce((sum, board) => sum + board.purseCents, 0);
}

export function formatSponsoredEventMoney(
  amountCents: number,
  currency: "USD" = "USD"
): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(amountCents / 100);
}

export function formatPayoutZoneLabel(
  payout: SponsoredArcadeBoard["payouts"][number]
): string {
  if (!payout.placement) return payout.label;
  if (payout.placement.from === payout.placement.to) {
    return `#${payout.placement.from} · ${payout.label}`;
  }
  return `#${payout.placement.from}–${payout.placement.to} · ${payout.label}`;
}

export function isSponsoredBoardLane(
  laneId: string
): laneId is ArcadeCompetitionLaneId {
  return LANE_ID.safeParse(laneId).success;
}
