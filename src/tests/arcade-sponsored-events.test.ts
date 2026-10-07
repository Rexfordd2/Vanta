import { describe, expect, it } from "vitest";
import {
  defineSponsoredArcadeEvents,
  getPublicSponsoredArcadeEvent,
  getSponsoredEventLaunchReadiness,
  listPrizeFloorSponsoredEvents,
  type SponsoredArcadeEventDefinition,
} from "@/lib/game/arcade-sponsored-events";
import {
  formatSponsoredEventMoney,
  getPublicSponsoredEventTotalPurseCents,
} from "@/lib/game/arcade-sponsored-event-public";

function makeEvent(
  overrides: Partial<SponsoredArcadeEventDefinition> = {}
): SponsoredArcadeEventDefinition {
  return {
    id: "synthetic-speed-week",
    title: "Synthetic Speed Week",
    sponsor: {
      id: "synthetic-brand",
      name: "Synthetic Brand",
      websiteUrl: "https://example.com",
    },
    publicationState: "draft",
    schedule: {
      startsAt: "2026-11-01T16:00:00.000Z",
      endsAt: "2026-11-08T16:00:00.000Z",
    },
    funding: {
      source: "sponsor",
      status: "funded",
      currency: "USD",
      fundedAmountCents: 1000000,
    },
    entry: {
      feeCents: 0,
      participantFundingAllowed: false,
      maxQualifyingAttemptsPerAthlete: 5,
    },
    eligibility: {
      minAge: 18,
      allowedRegions: ["California"],
      eligibilitySummary: "Synthetic eligibility for tests only.",
    },
    evidence: {
      minimumConfidenceLevel: "high",
      excludeReviewHold: true,
    },
    rules: {
      officialRulesUrl: "https://example.com/rules",
      version: "synthetic-v1",
      disputeUrl: "https://example.com/support",
    },
    payoutOperations: {
      status: "ready",
      method: "manual",
      taxWorkflowConfirmed: true,
      supportUrl: "https://example.com/payout-support",
    },
    boards: [
      {
        id: "first-step-open",
        title: "First Step Open",
        laneId: "open",
        modeId: "athletic-trials",
        challengeId: "trial-first-step-explosion",
        purseCents: 1000000,
        payouts: [
          {
            id: "champion",
            label: "Champion",
            totalAmountCents: 500000,
            placement: { from: 1, to: 1 },
          },
          {
            id: "podium",
            label: "Podium",
            totalAmountCents: 300000,
            placement: { from: 2, to: 3 },
          },
          {
            id: "top-ten",
            label: "Top 10",
            totalAmountCents: 200000,
            placement: { from: 4, to: 10 },
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe("sponsored Arcade event infrastructure", () => {
  it("accepts a complete draft event and reports it launch-ready", () => {
    const event = defineSponsoredArcadeEvents([makeEvent()])[0]!;
    const readiness = getSponsoredEventLaunchReadiness(event);

    expect(readiness.ready).toBe(true);
    expect(readiness.blockers).toEqual([]);
    expect(readiness.totalPublicPurseCents).toBe(1000000);
  });

  it("blocks a public event until funding is marked funded", () => {
    const event = makeEvent({
      publicationState: "scheduled",
      funding: {
        source: "sponsor",
        status: "committed",
        currency: "USD",
        fundedAmountCents: 1000000,
      },
    });

    expect(() => defineSponsoredArcadeEvents([event])).toThrow(
      "funding is not marked funded"
    );
  });

  it("blocks a public event when payout math does not equal the board purse", () => {
    const event = makeEvent({
      publicationState: "live",
      boards: [
        {
          ...makeEvent().boards[0]!,
          purseCents: 1100000,
        },
      ],
      funding: {
        source: "sponsor",
        status: "funded",
        currency: "USD",
        fundedAmountCents: 1100000,
      },
    });

    expect(() => defineSponsoredArcadeEvents([event])).toThrow(
      "payout zones total"
    );
  });

  it("blocks a public event with overlapping payout placements", () => {
    const base = makeEvent();
    const event = makeEvent({
      publicationState: "scheduled",
      boards: [
        {
          ...base.boards[0]!,
          payouts: [
            {
              id: "zone-one",
              label: "Zone one",
              totalAmountCents: 500000,
              placement: { from: 1, to: 3 },
            },
            {
              id: "zone-two",
              label: "Zone two",
              totalAmountCents: 500000,
              placement: { from: 3, to: 10 },
            },
          ],
        },
      ],
    });

    expect(() => defineSponsoredArcadeEvents([event])).toThrow(
      "appears in more than one zone"
    );
  });

  it("blocks a public event with an unknown Vanta challenge", () => {
    const event = makeEvent({
      publicationState: "scheduled",
      boards: [
        {
          ...makeEvent().boards[0]!,
          challengeId: "does-not-exist",
        },
      ],
    });

    expect(() => defineSponsoredArcadeEvents([event])).toThrow(
      "does not exist"
    );
  });

  it("projects only scheduled/live events onto the active Prize Floor", () => {
    const draft = makeEvent({ id: "draft-event", publicationState: "draft" });
    const scheduled = makeEvent({
      id: "scheduled-event",
      publicationState: "scheduled",
    });
    const live = makeEvent({ id: "live-event", publicationState: "live" });
    const closed = makeEvent({ id: "closed-event", publicationState: "closed" });

    const events = defineSponsoredArcadeEvents([
      draft,
      scheduled,
      live,
      closed,
    ]);
    const publicEvents = listPrizeFloorSponsoredEvents(events);

    expect(publicEvents.map((event) => event.id)).toEqual([
      "scheduled-event",
      "live-event",
    ]);
    expect("funding" in publicEvents[0]!).toBe(false);
    expect("payoutOperations" in publicEvents[0]!).toBe(false);
  });

  it("keeps drafts inaccessible through the public event projection", () => {
    const definitions = defineSponsoredArcadeEvents([makeEvent()]);
    expect(
      getPublicSponsoredArcadeEvent(definitions, "synthetic-speed-week")
    ).toBeNull();
  });

  it("formats a public sponsor purse without exposing internal cents fields", () => {
    const definitions = defineSponsoredArcadeEvents([
      makeEvent({ publicationState: "scheduled" }),
    ]);
    const event = listPrizeFloorSponsoredEvents(definitions)[0]!;

    expect(getPublicSponsoredEventTotalPurseCents(event)).toBe(1000000);
    expect(formatSponsoredEventMoney(event.totalPurseCents)).toBe("$10,000");
  });

  it("rejects duplicate sponsor event ids", () => {
    expect(() =>
      defineSponsoredArcadeEvents([makeEvent(), makeEvent()])
    ).toThrow("Duplicate sponsored event id");
  });
});
