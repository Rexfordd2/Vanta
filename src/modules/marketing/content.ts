import { BRAND } from "@/config/brand";

export const MARKETING_COPY = {
  hero: {
    eyebrow: "Coach-first movement feedback",
    headline:
      "Give every athlete clearer movement feedback without slowing training down.",
    subheadline:
      "Vanta turns recorded reps into immediate correction, retry, and proof of improvement.",
    primaryCta: "Request coach beta",
    secondaryCta: "See a sample breakdown",
    supportingPoints: [
      "Fast enough for live training blocks",
      "Clear enough for athlete buy-in",
      "Structured enough for coach review and proof",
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
      title: "Capture a rep",
      body:
        "Athletes film a sprint start, jump, landing, or drill rep on the phone they already have on the field, then upload the clip for analysis.",
    },
    {
      step: "02",
      title: "Get the correction",
      body:
        "Vanta returns a movement score, primary fault, and one correction cue built for the very next attempt.",
    },
    {
      step: "03",
      title: "Retry with proof",
      body:
        "Coaches and athletes can compare before and after reps, certify improvement, and keep a clean review trail.",
    },
  ],
  coachBenefits: [
    "More certainty across every athlete, not just the ones you can stand beside.",
    "A consistent correction language your staff can reinforce across sessions.",
    "Faster review on reps that need attention and fewer wasted touches on obvious ones.",
    "Proof of improvement you can use in athlete development conversations.",
  ],
  athleteBenefits: [
    "Immediate clarity on what went wrong.",
    "One cue to try on the next rep instead of five at once.",
    "Visible proof that better mechanics are actually improving.",
    "More confidence because progress is shown, not guessed.",
  ],
  trials: {
    title: BRAND.gameMode,
    description:
      "Coaches assign focused correction loops with a target score, a clear standard, and visible progress from first rep to pass.",
    items: [
      "Assign a movement goal to a coach-owned athlete group.",
      "Track retries until the cue sticks.",
      "Show exactly when an athlete moved from correction to proof.",
    ],
  },
  proof: {
    title: "Built to make progress obvious.",
    stats: [
      { label: "Rep output", value: "score + fault + cue" },
      { label: "Coach control", value: "review and override ready" },
      { label: "Athlete loop", value: "record, retry, improve" },
    ],
    quotes: [
      {
        speaker: "Coach buyer lens",
        body:
          "This is the difference between telling an athlete to fix it later and showing them the exact correction while the rep is still fresh.",
      },
      {
        speaker: "Investor lens",
        body:
          "The product makes movement quality legible, repeatable, and billable at the coach account level.",
      },
    ],
  },
  betaOffer: {
    name: "Founding Coach Beta",
    price: "$149/mo",
    includedSeatsLabel: "Includes 25 athlete seats",
    body:
      "Designed for coaches who want correction clarity across the whole room, not just the athletes nearest the whistle.",
    bullets: [
      "Coach subscription is the first paid offer.",
      "Athlete seats are attached to the coach account.",
      "Priority onboarding and direct product feedback loop.",
    ],
    disclaimer:
      "Billing stays gated behind environment flags until checkout is enabled.",
  },
  legal: {
    privacyIntro:
      "Vanta stores contact details, product usage, and rep-analysis data so coaches can review movement quality, manage athlete access, and improve the service.",
    termsIntro:
      "Vanta is sold coach-first. Coaches control team access, athlete seats, and how captured rep data is used inside their program.",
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
