import type { ArcadeCompetitionLaneId } from "@/lib/game/arcade-competition";
import type { TrainingGameModeId } from "@/types/training-games";

export type PublicSponsoredEventState = "scheduled" | "live" | "closed";

export type PublicSponsoredArcadePayoutZone = {
  id: string;
  label: string;
  totalAmountCents: number;
  placement?: {
    from: number;
    to: number;
  };
};

export type PublicSponsoredArcadeBoard = {
  id: string;
  title: string;
  laneId: ArcadeCompetitionLaneId;
  modeId: TrainingGameModeId;
  challengeId: string;
  purseCents: number;
  payouts: PublicSponsoredArcadePayoutZone[];
};

export type PublicSponsoredArcadeEvent = {
  id: string;
  title: string;
  sponsor: {
    id: string;
    name: string;
    campaignName?: string;
    websiteUrl: string;
    logoUrl?: string;
  };
  publicationState: PublicSponsoredEventState;
  schedule: {
    startsAt: string;
    endsAt: string;
  };
  currency: "USD";
  totalPurseCents: number;
  entry: {
    feeCents: 0;
    maxQualifyingAttemptsPerAthlete: number;
  };
  eligibility: {
    minAge: number;
    allowedRegions: string[];
    eligibilitySummary: string;
  };
  evidence: {
    minimumConfidenceLevel: "high";
    excludeReviewHold: true;
  };
  rules: {
    officialRulesUrl: string;
    version: string;
    disputeUrl: string;
  };
  boards: PublicSponsoredArcadeBoard[];
};

export function getPublicSponsoredEventTotalPurseCents(
  event: PublicSponsoredArcadeEvent
): number {
  return event.totalPurseCents;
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
  payout: PublicSponsoredArcadePayoutZone
): string {
  if (!payout.placement) return payout.label;
  if (payout.placement.from === payout.placement.to) {
    return `#${payout.placement.from} · ${payout.label}`;
  }
  return `#${payout.placement.from}–${payout.placement.to} · ${payout.label}`;
}
