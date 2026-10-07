# Sponsored Arcade Event — Configuration Template

Copy this object into `src/config/arcade-sponsored-events.ts` only after you have real sponsor details.

Keep `publicationState: "draft"` until every launch gate is complete.

```ts
{
  id: "<event-slug>",
  title: "<public event title>",
  sponsor: {
    id: "<sponsor-slug>",
    name: "<approved sponsor name>",
    campaignName: "<optional campaign name>",
    websiteUrl: "https://<approved sponsor URL>",
    logoUrl: "https://<approved logo asset URL>",
  },
  publicationState: "draft",
  schedule: {
    startsAt: "<ISO timestamp>",
    endsAt: "<ISO timestamp>",
  },
  funding: {
    source: "sponsor",
    status: "committed", // change to funded only after funds are confirmed
    currency: "USD",
    fundedAmountCents: 0,
  },
  entry: {
    feeCents: 0,
    participantFundingAllowed: false,
    maxQualifyingAttemptsPerAthlete: 5,
  },
  eligibility: {
    minAge: 18,
    allowedRegions: ["<region>"],
    eligibilitySummary: "<public eligibility summary>",
  },
  evidence: {
    minimumConfidenceLevel: "high",
    excludeReviewHold: true,
  },
  rules: {
    officialRulesUrl: "https://<rules URL>",
    version: "<rules version>",
    disputeUrl: "https://<support/dispute URL>",
  },
  payoutOperations: {
    status: "not_configured",
    method: "manual",
    taxWorkflowConfirmed: false,
    supportUrl: "https://<payout support URL>",
  },
  boards: [
    {
      id: "<board-slug>",
      title: "<board title>",
      laneId: "open", // open | climb | lock-in | crew
      modeId: "athletic-trials",
      challengeId: "trial-first-step-explosion",
      purseCents: 0,
      payouts: [
        {
          id: "<payout-zone>",
          label: "<public zone label>",
          totalAmountCents: 0,
          placement: { from: 1, to: 1 },
        },
      ],
    },
  ],
}
```

## Important payout convention

`totalAmountCents` is the **total dollars assigned to that payout zone**, not an amount automatically repeated for every rank in the placement range.

If 2nd and 3rd place have different payouts, define two separate payout zones.

The validator requires all payout-zone totals to equal the board's advertised purse before any non-draft event can build.
