import { defineSponsoredArcadeEvents } from "@/lib/game/arcade-sponsored-events";

/**
 * Single sponsor plug-in point for Vanta Arcade.
 *
 * Add a fully configured internal event definition here. Keep
 * publicationState="draft" while negotiating/testing. The validator blocks
 * scheduled/live/closed cash boards unless funding, payouts, rules,
 * eligibility, evidence, and payout operations are launch-ready.
 *
 * Athlete clients receive a projected public event object; internal funding,
 * tax-readiness, and payout-operation fields stay server/config-side.
 *
 * Do not add synthetic/demo sponsors to this registry.
 */
export const ARCADE_SPONSORED_EVENT_DEFINITIONS =
  defineSponsoredArcadeEvents([]);
