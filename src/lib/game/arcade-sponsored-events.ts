import { z } from "zod";
import { getTrainingGameChallenge } from "@/lib/game/training-game-config";
import type {
  PublicSponsoredArcadeEvent,
  PublicSponsoredArcadeBoard,
} from "@/lib/game/arcade-sponsored-event-public";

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
  totalAmountCents: z.number().int().positive(),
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

export type SponsoredArcadeEventDefinition = z.infer<
  typeof sponsoredArcadeEventSchema
>;
export type SponsoredArcadeBoardDefinition =
  SponsoredArcadeEventDefinition["boards"][number];

export type SponsoredEventLaunchReadiness = {
  ready: boolean;
  blockers: string[];
  totalPublicPurseCents: number;
};

function boardPayoutTotal(board: SponsoredArcadeBoardDefinition): number {
  return board.payouts.reduce(
    (sum, payout) => sum + payout.totalAmountCents,
    0
  );
}

function validatePayoutPlacements(
  board: SponsoredArcadeBoardDefinition,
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
  event: SponsoredArcadeEventDefinition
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
): readonly SponsoredArcadeEventDefinition[] {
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

function toPublicBoard(
  board: SponsoredArcadeBoardDefinition
): PublicSponsoredArcadeBoard {
  return {
    id: board.id,
    title: board.title,
    laneId: board.laneId,
    modeId: board.modeId,
    challengeId: board.challengeId,
    purseCents: board.purseCents,
    payouts: board.payouts.map((payout) => ({
      id: payout.id,
      label: payout.label,
      totalAmountCents: payout.totalAmountCents,
      placement: payout.placement,
    })),
  };
}

function toPublicEvent(
  event: SponsoredArcadeEventDefinition
): PublicSponsoredArcadeEvent {
  if (event.publicationState === "draft") {
    throw new Error(
      `Draft sponsored event ${event.id} cannot be projected publicly.`
    );
  }

  return {
    id: event.id,
    title: event.title,
    sponsor: { ...event.sponsor },
    publicationState: event.publicationState,
    schedule: { ...event.schedule },
    currency: event.funding.currency,
    totalPurseCents: event.boards.reduce(
      (sum, board) => sum + board.purseCents,
      0
    ),
    entry: {
      feeCents: event.entry.feeCents,
      maxQualifyingAttemptsPerAthlete:
        event.entry.maxQualifyingAttemptsPerAthlete,
    },
    eligibility: {
      minAge: event.eligibility.minAge,
      allowedRegions: [...event.eligibility.allowedRegions],
      eligibilitySummary: event.eligibility.eligibilitySummary,
    },
    evidence: { ...event.evidence },
    rules: { ...event.rules },
    boards: event.boards.map(toPublicBoard),
  };
}

export function listPrizeFloorSponsoredEvents(
  events: readonly SponsoredArcadeEventDefinition[]
): readonly PublicSponsoredArcadeEvent[] {
  return events
    .filter(
      (event) =>
        event.publicationState === "scheduled" ||
        event.publicationState === "live"
    )
    .map(toPublicEvent);
}

export function getPublicSponsoredArcadeEvent(
  events: readonly SponsoredArcadeEventDefinition[],
  eventId: string
): PublicSponsoredArcadeEvent | null {
  const event = events.find((candidate) => candidate.id === eventId);
  if (!event || event.publicationState === "draft") return null;
  return toPublicEvent(event);
}
