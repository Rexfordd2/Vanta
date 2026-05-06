import { BRAND } from "@/config/brand";

export const MARKETING_COPY = {
  hero: {
    eyebrow: "Performance platform for athletes and coaches",
    headline: "Train smarter. Coach with clarity.",
    subheadline:
      "Vanta helps athletes capture training, grade movement, track readiness, and give coaches a clearer view of progress.",
    primaryCta: "Join the Beta",
    secondaryCta: "See a sample breakdown",
    supportingPoints: [
      "Readiness and workload signals that sharpen the next session.",
      "Movement feedback athletes can use on the very next rep.",
      "One workspace for roster review, queue, and team trends.",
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
      title: "Capture the session",
      body: "Record or upload training clips from the gym.",
    },
    {
      step: "02",
      title: "Grade the movement",
      body:
        "Vanta analyzes reps for movement quality, readiness signals, and training feedback.",
    },
    {
      step: "03",
      title: "Review the signal",
      body: "Athletes see history, trends, and next-step guidance.",
    },
    {
      step: "04",
      title: "Coach the roster",
      body:
        "Coaches manage athletes, review clips, and spot team-wide trends from one dashboard.",
    },
  ],
  coachBenefits: [
    "Turn training clips into actionable movement feedback between live sets.",
    "Prioritize athletes and sessions that need attention in one review queue.",
    "Roster intelligence: a clearer view of every athlete’s training status.",
  ],
  athleteBenefits: [
    "See whether today is a push day, a technique day, or a recovery day.",
    "Capture a rep and get one clear cue for the next attempt.",
    "Track reps, results, and feedback over time in your history.",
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
      { label: "Athlete loop", value: "record, retry, improve" },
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
