import { BRAND } from "@/config/brand";

export const MARKETING_COPY = {
  hero: {
    eyebrow: "Coach-first movement correction for football speed-power athletes",
    headline: "Every rep has direction.",
    subheadline:
      "Athletes upload short clips. Vanta returns a movement-specific score, confidence, the biggest mechanical leak, and one primary coaching cue — coaches review, override, and assign the next retry.",
    primaryCta: "Join the Beta",
    secondaryCta: "See a sample breakdown",
    supportingPoints: [
      "Movement-specific scores — never a generic athleticism number.",
      "One primary cue athletes can use on the very next rep.",
      "Coach review queue, override, and roster trends in one workspace.",
    ],
  },
  problem: {
    title: "Guesswork steals coaching time and athlete trust.",
    intro:
      "When feedback lands late, athletes repeat the same fault and coaches lose the window to correct it.",
    items: [
      {
        title: "Delayed feedback",
        body:
          "A rep happens once. If correction comes after practice, the best coaching moment is already gone.",
      },
      {
        title: "Wasted reps",
        body:
          "Athletes keep rehearsing the wrong pattern when they do not know the one thing to change next.",
      },
      {
        title: "Guesswork at scale",
        body:
          "As athlete volume rises, it gets harder to review every rep with the same consistency and clarity.",
      },
    ],
  },
  howItWorks: [
    {
      step: "01",
      title: "Upload the rep",
      body: "Athletes submit a short training clip for one of the four V1 movements.",
    },
    {
      step: "02",
      title: "Grade the movement",
      body:
        "When pose observations are available, Vanta returns a movement-specific score, confidence, biggest leak, and one primary cue.",
    },
    {
      step: "03",
      title: "Act on the cue",
      body: "Athletes see the leak, the cue, and the next action — then retry with direction.",
    },
    {
      step: "04",
      title: "Coach the roster",
      body:
        "Coaches review low-confidence reps, override when needed, and assign Vanta Trials for proof of improvement.",
    },
  ],
  coachBenefits: [
    "Turn uploaded clips into actionable movement feedback with coach override authority.",
    "Prioritize uncertain or leaking reps in one review queue.",
    "See movement-specific trends across the roster — not a wellness dashboard.",
  ],
  athleteBenefits: [
    "Upload a rep and get one clear mechanical cue for the next attempt.",
    "See score, confidence, and the biggest leak — including when confidence is low.",
    "Prove improvement through Vanta Trials retries, not arcade points.",
  ],
  trials: {
    title: BRAND.gameMode,
    description:
      "Coaches assign focused correction loops with a target standard and visible progress from first rep to pass.",
    items: [
      "Assign a movement goal to a coach-owned athlete group.",
      "Track retries until the cue sticks.",
      "Show when an athlete moved from correction to proof.",
    ],
  },
  proof: {
    title: "Built to make progress obvious.",
    stats: [
      { label: "Rep output", value: "score + fault + cue" },
      { label: "Coach control", value: "review and override ready" },
      { label: "Athlete loop", value: "upload, retry, improve" },
    ],
    quotes: [
      {
        speaker: "Head coach lens",
        body:
          "This is the difference between telling an athlete to fix it later and showing them the exact correction while the rep is still fresh.",
      },
      {
        speaker: "Program director lens",
        body:
          "We get a single training signal across the roster — who needs eyes now, who is trending, and where the room keeps leaking quality.",
      },
    ],
  },
  betaOffer: {
    name: "Founding Coach Beta",
    price: "$149/mo",
    includedSeatsLabel: "Includes 25 athlete seats",
    body:
      "Join the Vanta beta: request early access for your team. Start with the athlete app or lock in Coach OS for your staff.",
    bullets: [
      "Coach subscription is the first paid offer.",
      "Athlete seats attach to the coach account.",
      "Priority onboarding and a direct product feedback loop.",
    ],
    disclaimer:
      "Billing stays gated behind environment flags until checkout is enabled.",
  },
  legal: {
    privacyIntro:
      "Vanta stores contact details, product usage, and rep-analysis data so coaches can review movement quality, manage athlete access, and improve the service.",
    termsIntro:
      "Vanta is built for coach-led teams. Coaches control access, athlete seats, and how captured rep data is used inside their program.",
  },
} as const;

export const SAMPLE_BREAKDOWN = {
  athlete: "Mason Reed",
  team: "Westfield Football",
  movement: "First-Step Acceleration",
  clipLabel: "Practice clip",
  recordedAt: "Tuesday, 6:42 AM",
  score: 84,
  scoreLabel: "Strong rep with one fixable leak",
  primaryFault: {
    title: "Heel stays down too long on first push",
    body:
      "Ground contact lingers through the first step, which slows projection and leaks force before the athlete is fully out.",
  },
  correctionCue: {
    athlete: "Punch out and push the turf away.",
    coach:
      "Get him off the back foot earlier so the shin angle wins the first two steps instead of popping him upright.",
  },
  beforeAfter: {
    before: {
      label: "Before cue",
      score: 68,
      detail: "Late projection, choppy first step, chest rises early.",
    },
    after: {
      label: "After cue",
      score: 84,
      detail: "Cleaner shin angle, earlier push, better first-three-step intent.",
    },
  },
  metrics: [
    { label: "Projection angle", before: "56 deg", after: "48 deg" },
    { label: "First-step contact", before: "0.24 s", after: "0.18 s" },
    { label: "Coach confidence", before: "Needs redirect", after: "Ready to build" },
  ],
} as const;
