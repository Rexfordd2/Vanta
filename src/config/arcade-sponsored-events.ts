import { defineSponsoredArcadeEvents } from "@/lib/game/arcade-sponsored-events";

/**
 * Single sponsor plug-in point for Vanta Arcade.
 *
 * Add a fully configured event object here. Keep publicationState="draft"
 * while negotiating/testing. The validator blocks scheduled/live/closed cash
 * boards unless funding, payouts, rules, eligibility, evidence, and payout
 * operations are launch-ready.
 *
 * Do not add synthetic/demo sponsors to this registry.
 */
export const ARCADE_SPONSORED_EVENTS = defineSponsoredArcadeEvents([]);
