/**
 * Drills a report may suggest for the primary correction. Every suggestion is labelled
 * as Vanta's suggestion for a coach to review: no coach has approved it, and Vanta
 * holds no record of the athlete's injuries, pain or restrictions, so it can't screen
 * for them. Drills are only offered for a correction the scoring actually found; when
 * there's no correction, there are no drills. Doses are starting points for a coach to
 * adjust, not prescriptions, and nothing here is medical advice.
 */

import type { ReportDrill } from "./types";

interface DrillRule {
  match: RegExp;
  drills: ReportDrill[];
}

/** Matched against the scoring criterion id. Wording reused from Vanta's V1 coaching notes where it fits. */
const DRILL_RULES: readonly DrillRule[] = [
  {
    match: /^(first_step|trial_first_step|escape)\./,
    drills: [
      { name: "A-march to wall drill", dose: "3 x 10 m", purpose: "Drive the first step forward and down." },
      { name: "Falling start", dose: "4 x 10 m", purpose: "Lean and step into acceleration." },
    ],
  },
  {
    match: /^landing\.knee_medial$/,
    drills: [
      { name: "Snap-down stick landing", dose: "3 x 4", purpose: "Land and hold with knees over toes." },
      { name: "Banded squat + pause", dose: "2 x 6", purpose: "Practise knees tracking out under light tension." },
      { name: "Low box drop and stick", dose: "3 x 3", purpose: "Rehearse the landing shape from a small height." },
    ],
  },
  {
    match: /^landing\./,
    drills: [
      { name: "Snap-down stick landing", dose: "3 x 4", purpose: "Absorb through hips and knees, then hold." },
      { name: "Low box drop and stick", dose: "3 x 3", purpose: "Rehearse a soft, bent-knee landing from a small height." },
      { name: "Pogo to stick", dose: "3 x 5", purpose: "Link a quick bounce to a controlled finish." },
    ],
  },
  {
    match: /^squat\.depth$/,
    drills: [
      { name: "Tempo goblet squat", dose: "3-1-1 tempo, 3 x 5", purpose: "Own the bottom position under control." },
      { name: "Box squat to target height", dose: "3 x 5", purpose: "Find the depth target consistently." },
      { name: "Paused bodyweight squat", dose: "2 x 6, 2 s pause", purpose: "Get comfortable at depth." },
    ],
  },
  {
    match: /\.trunk_lean$|\.shin_angle$/,
    drills: [
      { name: "Wall-facing squat patterning", dose: "3 x 5", purpose: "Stay tall through the rep." },
      { name: "Tempo goblet squat", dose: "3-1-1 tempo, 3 x 5", purpose: "Keep the chest and shins in line." },
    ],
  },
  {
    match: /^push_up\.body_line$/,
    drills: [
      { name: "Front plank", dose: "3 x 20 s", purpose: "Hold a straight line from shoulders to ankles." },
      { name: "Incline push-up", dose: "3 x 6", purpose: "Keep the body line while pressing." },
    ],
  },
  {
    match: /^push_up\.(elbow_depth|lockout)$/,
    drills: [
      { name: "Eccentric push-up", dose: "3 x 4, 3 s down", purpose: "Control the full range to the bottom." },
      { name: "Incline push-up to full lockout", dose: "3 x 6", purpose: "Finish each rep with straight arms." },
    ],
  },
  {
    match: /^carry\.lateral_lean$/,
    drills: [
      { name: "Suitcase hold", dose: "3 x 20 s each side", purpose: "Stay upright with the load on one side." },
      { name: "Front rack hold + breathing brace", dose: "3 x 20 s", purpose: "Brace without leaning." },
    ],
  },
  {
    match: /\.tempo_/,
    drills: [
      { name: "Metronome tempo reps", dose: "2 x 5 at your target tempo", purpose: "Match each phase to the count." },
      { name: "Tempo goblet squat", dose: "3-1-1 tempo, 3 x 5", purpose: "Practise slow, even phases." },
    ],
  },
  {
    match: /\.on_beat$/,
    drills: [
      { name: "Beat-matched bodyweight reps", dose: "2 x 8 to the track", purpose: "Hit the bottom of each rep on the beat." },
      { name: "Clap-the-beat warm-up", dose: "1 x 30 s", purpose: "Lock onto the tempo before loading." },
    ],
  },
  {
    match: /\.consistency$/,
    drills: [
      { name: "Paused reps at a fixed count", dose: "2 x 5", purpose: "Repeat the same rep shape every time." },
    ],
  },
];

export const DRILL_REVIEW_NOTE =
  "Suggested by Vanta for your coach to review. No coach has approved these yet. Vanta has no record of injuries, pain or restrictions, so check with your coach before starting, and stop any drill that hurts.";

export const DRILL_REVIEWED_NOTE =
  "Suggested by Vanta. Your coach reviewed this result, but these drills weren't individually approved. Vanta has no record of injuries, pain or restrictions; stop any drill that hurts.";

/** Up to three drills for the correction, or none when there's no rule for it. */
export function drillsForCriterion(criterionId: string | null | undefined, max = 3): ReportDrill[] {
  if (!criterionId) return [];
  const rule = DRILL_RULES.find((r) => r.match.test(criterionId));
  return rule ? rule.drills.slice(0, Math.max(0, Math.min(3, max))) : [];
}
