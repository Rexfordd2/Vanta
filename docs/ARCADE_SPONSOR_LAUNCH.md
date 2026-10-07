# Arcade Sponsor Event Launch — Plug-In Checklist

## Goal

When a sponsor is ready, Vanta should require **event configuration**, not a new feature build.

The runtime plug-in point is:

`src/config/arcade-sponsored-events.ts`

The registry is intentionally empty until a real sponsor/event exists.

## What one sponsor event config controls

A single validated event object defines:

- sponsor identity and campaign
- public event title
- scheduled/live/closed state
- start and end timestamps
- funded amount
- athlete entry fee (currently required to be $0)
- participation limits
- age and region eligibility
- evidence requirements
- official rules
- dispute/support destination
- payout/tax operations readiness
- one or more competition boards
- challenge + lane for each board
- purse for each board
- payout zones for each board

The generic route is already available:

`/app/game-modes/events/[eventId]`

No sponsor-specific page or component should be created.

## Launch states

### draft

Use while negotiating, testing, or waiting on funding/payout operations.

Draft events never appear on The Floor.

### scheduled

Use after every launch gate is complete and the board is ready to be announced.

Scheduled events appear on The Floor.

### live

Use when entries are actively competing.

### closed

Use when competition is over. Closed events do not appear on the active Prize Floor but remain addressable for settlement/history workflows.

## Hard launch gates

Any event marked `scheduled`, `live`, or `closed` will fail build validation unless:

1. sponsor configuration parses
2. schedule is valid
3. every board points to a real Vanta challenge
4. payout zones exactly equal each board's advertised purse
5. payout placements do not overlap
6. sponsor/platform funding is marked funded
7. funded amount covers the total public purse
8. athlete entry fee is $0
9. participant funding is disabled
10. high-confidence evidence is required
11. review-hold entries are excluded
12. official rules URL uses HTTPS
13. eligibility includes explicit age + allowed regions
14. payout operations are marked ready
15. tax workflow is confirmed
16. support/dispute destinations use HTTPS

This prevents a half-configured cash board from becoming public.

## First sponsor workflow

When the first sponsor is signed:

1. Collect sponsor name, campaign name, website, and approved logo URL.
2. Confirm exact funded amount.
3. Define event start/end dates.
4. Choose one or more existing Vanta challenges.
5. Choose the board lane for each challenge: Open, Climb, Lock-In, or Crew.
6. Allocate the event purse across boards.
7. Allocate each board purse across payout zones using zone-total amounts.
8. Finalize official rules and dispute/support URL.
9. Define age and allowed-region eligibility.
10. Confirm payout/tax operations.
11. Add the event to `ARCADE_SPONSORED_EVENT_DEFINITIONS` as `draft`.
12. Run unit tests and production build.
13. Preview the event route.
14. Change `publicationState` to `scheduled`.
15. Re-run validation and deploy.
16. Change to `live` when the event actually opens.

## Why this is configuration-first

The first real sponsor will reveal requirements we should not guess today:

- payout provider
- tax form workflow
- sponsor invoicing/funding reconciliation
- KYC/identity verification
- participant agreements
- geographic restrictions
- sponsor reporting
- dispute tooling
- settlement exports

Those should become persistence/integration work only when the first funded event proves the need.

Until then, Vanta has the event contract, launch validator, generic event route, payout presentation, and Prize Floor discovery already in place.


## Internal definition vs public athlete payload

Sponsor configuration is intentionally split:

- **Internal definition** — funding status, funded amount, payout method, tax-readiness, and operational support configuration.
- **Public event** — sponsor identity, schedule, purse, boards, payout zones, athlete limits, eligibility, evidence requirement, and rules.

The Arcade page receives the public projection only. Operational launch metadata is not serialized into the athlete client bundle.

The validator stays on the server/config import path; Zod is not required by the athlete-facing Arcade component tree.

## Ready-to-copy template

Use `docs/ARCADE_SPONSOR_EVENT_TEMPLATE.md` when the first sponsor is signed.
