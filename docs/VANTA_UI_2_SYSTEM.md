# Vanta UI 2.0 — Performance Instrument System

## Status

Pilot design system for the athlete-facing Vanta experience.

This system is inspired by the organizational discipline of AlignUI, but it is source-owned and implemented on Vanta's existing React 19 / Next.js 15 / Tailwind CSS 3 stack. It does not require a third-party component runtime or a Tailwind 4 migration.

## Product intent

Vanta should feel like performance equipment from the future:

- **weapon first** — the next useful action is obvious
- **lab second** — evidence is available and organized
- **movement third** — motion supports comprehension rather than decoration

The athlete should understand, in order:

1. What am I doing?
2. Is Vanta confident in the evidence?
3. What is the result?
4. What is the biggest leak?
5. What should I do on the next rep?

## Information hierarchy

### Level 1 — Command

One dominant decision or action.

Examples:

- Start attempt
- Upload clip
- Run it back
- Re-record

Only one primary red action should dominate a mobile viewport at a time.

### Level 2 — Signal

Short semantic status.

Examples:

- Ready
- High confidence
- Review
- Recapture
- Personal best

Signal colors are functional, never decorative.

### Level 3 — Instrument

Compact technical readouts:

- score
- delta
- movement profile
- target BPM
- capture state
- evidence state

Use monospaced numerals and labels.

### Level 4 — Evidence

Progressive disclosure for:

- capture provenance
- observability
- phase context
- scoring provenance
- confidence
- claim guards

Athletes should not be forced to read this layer to know what to do next.

## Semantic color contract

| Token | Meaning | Typical use |
| --- | --- | --- |
| Red | act / fault / urgent | primary CTA, biggest leak, recapture |
| Amber | review / caution | medium confidence, setup warning |
| Green | improvement / pass | personal best, correction achieved |
| Blue | information / coaching | neutral analysis context |
| Verified sky | evidence verified | evidence/provenance state |
| Stable teal | repeatable / stable | consistency, stable capture |

Red must remain scarce. If everything is red, nothing is urgent.

## Surface vocabulary

### Command Panel

Highest-priority surface. One primary outcome and one dominant CTA.

### Instrument Panel

Dense but readable surface for metrics, status, setup, or evidence.

### Signal State

Small semantic badge with one of the approved state colors.

### Metric Readout

Monospaced value with a human-readable label.

### Evidence Rail

Ordered lifecycle state such as:

Capture → Observability → Analysis → Result

Only stages proven by product data may be marked complete.

### Phase Rail

Movement-specific phase context. Phase events remain video-derived proxies until validation gates are passed. The UI must not describe them as force-platform ground truth.

## Navigation contract

Athlete bottom navigation:

- Today
- Grade
- Arcade
- History

**Vanta Trials** remains reserved for coach-assigned correction / retry / proof-of-improvement loops.

The optional athlete-directed game surface is **Arcade**.

## Arcade contract

Arcade exists to make valid Vanta feedback more motivating to repeat.

It must not manufacture athletic truth.

### Allowed progression

- personal best
- improvement delta
- clean / high-confidence reps
- correction streak
- repeatability
- challenge completion
- coach-certified result

### Disallowed progression

- fake population percentile
- global rank without a real cohort
- universal athleticism score
- cross-movement score comparison
- points presented as biomechanics

### Personal history language

Use:

- Your attempts
- Personal best
- Previous best
- Improvement
- Attempt history

Do not label athlete-scoped history as a public leaderboard.

## Joint Map contract

The athlete-facing Joint Map layer should answer:

1. Was the capture usable?
2. Which movement profile scored the rep?
3. How confident is the evidence?
4. What phase context is available?
5. What claim is Vanta intentionally not making?

The current phase-segmentation layer is proxy evidence only and does not change scoring windows yet.

The UI must not claim direct measurement of:

- force
- impulse
- RFD
- ground reaction force
- joint kinetics

from ordinary phone video.

## Motion

Motion is allowed only when it communicates:

- progress
- state transition
- selected phase
- completion
- personal best

Default motion duration: 150–320ms.

Respect `prefers-reduced-motion`.

No ambient particles, continuous glow loops, or decorative motion on analysis/result screens.

## Mobile rules

- Primary target minimum: 44×44 CSS px
- One dominant CTA per viewport
- Keep critical score / cue / action above the fold where possible
- Technical details collapse below the primary action
- No horizontal scrolling for required information
- Phone-width metric and status groups stack by default; 2–3 column technical grids begin at `sm`
- Panel title/status rows stack on phones before returning to horizontal alignment at `sm`
- Dense metrics may use multi-column grids only after labels and movement names remain readable
- Result breakdowns follow the same phone-first stacking rule as challenge briefs
- Do not add mode-specific breakpoint logic; responsive behavior belongs in shared primitives and shared Arcade surfaces

## Pilot scope

The first UI 2.0 pilot covers:

1. Arcade hub
2. Mode detail
3. Challenge brief
4. Attempt handoff
5. Result
6. Joint Map evidence disclosure inside the result

The route structure remains unchanged during the pilot.

## Migration guardrail

Do not migrate Vanta to Tailwind 4 as part of this pilot.

The pilot must prove the information architecture, component vocabulary, and mobile behavior first. Tailwind migration is a separate engineering task with full regression testing.


## Code organization guardrails

Arcade growth must stay data-driven rather than branch-driven.

- `training-game-config.ts` owns challenge/domain data only.
- `arcade-presentation.ts` owns mode-specific presentation language and emphasis.
- Shared mode React surfaces live in `arcade-mode-surfaces.tsx`; do not create a separate component tree per mode.
- Attempt/result/evidence surfaces stay shared in `game-mode-components.tsx`.
- New modes should normally require one presentation entry and challenge data, not new routes or duplicated JSX.
- Private athlete attempt history is named as history in code and UI; do not reintroduce leaderboard/rank terminology without a real cross-athlete cohort product.
- Mode themes may change visual emphasis, but they may not create new biomechanics claims or scoring truth.


## The Floor — casino-feel competition layer

Arcade may use sportsbook/casino-floor presentation when the underlying state is truthful:

- The Floor
- Prize Board
- Purse
- Payout Zone
- In the Money
- Rivalry Ticket
- Season Board
- Cash Board
- Board Open / Board Closed

Do not fabricate sponsor names, purse amounts, participant counts, countdowns, payout amounts, earnings, or live-event state.

Four competition boards give different athletes different ways to win:

- Open — highest verified same-challenge score
- Climb — headroom-adjusted improvement from a locked baseline
- Lock-In — repeatability across a qualifying window
- Crew — capped verified community contribution

Arcade XP remains a non-cash progression currency and cannot be purchased, transferred, redeemed, or used to improve prize odds.

The long-term economic target is recurring sponsor-funded athlete income through event purses, season-board bonuses, performance bounties, and verified-performance sponsorship opportunities.

See `docs/ARCADE_COMPETITION_EARNINGS.md`.
