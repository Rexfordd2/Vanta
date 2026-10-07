# Vanta Arcade — Competition, Casino Feel, and Athlete Earnings

## End state

Vanta Arcade should feel like a performance sportsbook / casino floor while remaining grounded in verified athletic skill.

The long-term economic target is for verified athletes to earn recurring income by maintaining strong standings across sponsored event and season leaderboards.

The product should create:

- high-stakes presentation
- visible prize purses
- clear payout zones
- featured rivalries
- season standings
- sponsor-funded event calendars
- athlete earnings history
- verified performance reputation

The presentation may feel casino-like. The underlying movement evidence must remain truthful.

## The Floor

Arcade's competition layer uses four parallel boards.

### Open

Highest verified same-challenge score.

This is the pure top-performance board.

### Climb

Largest headroom-adjusted improvement from a locked personal baseline.

The baseline requires at least three reliable attempts.

This gives developing athletes a legitimate way to defeat athletes with stronger absolute output.

### Lock-In

Most repeatable qualifying performance.

This turns consistency into a competitive advantage.

### Crew

Capped verified contributions toward a shared team or community target.

More attempts do not create an unlimited advantage.

## Pseudo-casino presentation

Allowed visual language:

- The Floor
- Prize Board
- Purse
- Payout Zone
- In the Money
- Featured Rivalry
- Season Board
- Hot Board
- Cash Board
- Event Ticket
- Board Open / Board Closed
- qualified / cut line / payout line

These are presentation metaphors. They must never imply a funded prize, live event, payout amount, or cash eligibility unless the event record actually supports that claim.

Do not display fake:

- prize amounts
- live participant counts
- sponsor names
- countdowns
- odds
- payouts
- earnings
- winner notifications

## One progression currency

Use **Arcade XP** for product progression only.

Arcade XP:

- is not purchasable
- is not transferable
- has no cash redemption value
- cannot be exchanged for cash prizes
- cannot increase prize odds
- cannot be used as a participant stake

XP exists to make mastery visible, not to become a second cash-like currency.

## Sponsored purses

Brands or Vanta may fund skill-based event purses.

Before a cash board can become live it requires:

- a real sponsor or platform funding source
- published official rules
- fixed start and end times
- defined competition lane
- eligibility requirements
- age and region rules
- published payout schedule
- tax / payout process
- anti-cheat and duplicate-entry rules
- evidence-quality requirements
- dispute / review process

Athlete entry is free in the current product contract.

Participant funds do not create or enlarge the prize pool.

## Payout zones

A funded event may publish a payout structure such as:

- champion
- podium
- top 10
- top percentile band
- Climb champion
- Lock-In champion
- Crew milestone prize

The payout schedule must exist in the event rules before Vanta displays a cash zone.

## Rival challenges

Peer challenges can use:

- Open
- Climb
- Lock-In

Current product contract:

- same challenge
- same Vanta scoring profile
- verified evidence
- no cash stake
- no participant-funded pot
- no transferable token

A future real-money peer-wagering product must be treated as a separate regulated capability, not an Arcade feature flag.

## Athlete earnings ladder

### Stage 1 — Proof

Athlete builds verified performance history and board standing.

### Stage 2 — Prize boards

Brands sponsor individual events with fixed purses.

### Stage 3 — Season circuit

Recurring events award season points and cash purses.

### Stage 4 — Pro Board

Athletes with sustained verified standings become eligible for recurring:

- season-board bonuses
- event purse payouts
- performance bounties
- sponsor activations
- team/community event prizes

### Stage 5 — Athlete income layer

Vanta can become a verified-performance marketplace where brands know who is producing, improving, and engaging consistently.

That creates an economic path from training performance to recurring athlete income without requiring every athlete to be an elite absolute performer.

## Retention without predatory compulsion

Optimize for:

- visible progress
- suspense around legitimate events
- rivalry
- status
- mastery
- sponsor-funded opportunity
- board movement
- personal improvement
- community goals
- return-to-improve loops

Avoid:

- fake urgency
- fake wins
- fake funded purses
- unlimited volume grinding
- loss-framed streak punishment
- pay-to-improve prize odds
- cash-like variable reward tokens

## Evidence boundary

Competition formulas sit downstream of Vanta's movement evidence.

Prize-board entries require high-confidence evidence with no review hold.

The Open, Climb, Lock-In, and Crew formulas are Arcade competition systems. They do not alter the underlying movement score and must not be described as biomechanics measurements.

## Implementation organization

- `arcade-competition.ts` owns competition lanes and reward policy.
- `arcade-presentation.ts` owns mode presentation.
- `arcade-mode-surfaces.tsx` renders shared Floor and mode surfaces.
- event persistence is not added until a real event lifecycle is defined.
- payout/payment infrastructure is not added until real money is funded and compliance requirements are known.
