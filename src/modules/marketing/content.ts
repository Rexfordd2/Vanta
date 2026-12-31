import { BRAND } from "@/config/brand";

export const MARKETING_COPY = {
  hero: {
    eyebrow: "AI movement coaching + competitive training",
    headline: "Train with direction. Compete with proof.",
    subheadline:
      "Upload a short training clip and Vanta turns it into movement-specific feedback, a coach-controlled correction loop, and verified Arcade competition. Improve the next rep now — and compete on sponsor-funded Cash Boards when funded events go live.",
    primaryCta: "Join the Beta",
    secondaryCta: "See Vanta in action",
    supportingPoints: [
      "Every graded rep returns score, confidence, biggest leak, and one primary cue.",
      "Coaches keep review and override authority, then assign Vanta Trials to prove the correction.",
      "Arcade turns verified progress into competition through Open, Climb, Lock-In, and Crew boards.",
    ],
  },
  platform: {
    eyebrow: "One system. Three connected experiences.",
    title: "Measure it. Coach it. Make athletes want another rep.",
    intro:
      "Vanta keeps the evidence, coaching, and competition layers connected so entertainment never outruns the movement truth underneath it.",
    items: [
      {
        label: "Coach OS",
        title: "See what needs attention.",
        body:
          "Review uncertain reps, override automated feedback, assign correction loops, and see movement-specific roster trends.",
      },
      {
        label: "Athlete Training",
        title: "Know exactly what to do next.",
        body:
          "Athletes see the result, confidence, biggest mechanical leak, and one cue they can use immediately.",
      },
      {
        label: "Arcade / The Floor",
        title: "Turn verified improvement into competition.",
        body:
          "Compete for score, improvement, repeatability, or community contribution without replacing the coaching loop.",
      },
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
      body: "Upload a short training clip tied to one supported movement profile.",
    },
    {
      step: "02",
      title: "Grade the evidence",
      body:
        "Vanta returns a movement-specific score, confidence, biggest leak, and one primary cue when the capture supports it.",
    },
    {
      step: "03",
      title: "Coach the correction",
      body:
        "Coaches review uncertain reps, override when needed, and assign Vanta Trials for focused correction.",
    },
    {
      step: "04",
      title: "Retry and prove it",
      body:
        "The athlete runs the cue back, compares the same movement, and builds a verified personal history.",
    },
    {
      step: "05",
      title: "Compete on The Floor",
      body:
        "Verified attempts can feed Arcade boards — and funded sponsor events can add real published purses when they go live.",
    },
  ],
  coachBenefits: [
    "Turn uploaded clips into actionable movement feedback with coach override authority.",
    "Prioritize uncertain or leaking reps in one review queue.",
    "Assign Vanta Trials to turn one cue into visible proof of improvement.",
    "Use Arcade as an engagement layer without surrendering coaching control.",
  ],
  athleteBenefits: [
    "Upload a rep and get one clear mechanical cue for the next attempt.",
    "See score, confidence, and the biggest leak — including when confidence is low.",
    "Build private same-challenge history instead of chasing a fake one-size-fits-all score.",
    "Compete through Open, Climb, Lock-In, or Crew formats so more than raw ability can create an edge.",
  ],
  trials: {
    title: BRAND.gameMode,
    description:
      "Vanta Trials are coach-assigned correction loops: retry the cue, log the evidence, and prove the change. Arcade is the athlete-directed competition layer built on top of that same evidence — not a replacement for coaching.",
    items: [
      "Assign a movement goal to a coach-owned athlete group.",
      "Track retries until the cue sticks.",
      "Show when an athlete moved from correction to proof.",
    ],
  },
  floor: {
    eyebrow: "Arcade / The Floor",
    title: "Casino energy. Training truth. Four ways to win.",
    description:
      "The Floor makes training feel high-stakes without pretending every athlete starts from the same place. Every board stays tied to verified Vanta evidence.",
    lanes: [
      {
        name: "Open",
        label: "Best score",
        body:
          "The pure performance board. Highest verified score on the same challenge wins.",
      },
      {
        name: "Climb",
        label: "Most improved",
        body:
          "Headroom-adjusted improvement from a locked baseline gives developing athletes a real competitive edge.",
      },
      {
        name: "Lock-In",
        label: "Most repeatable",
        body:
          "Consistency becomes its own advantage across a qualifying window of reliable attempts.",
      },
      {
        name: "Crew",
        label: "Team contribution",
        body:
          "Capped verified contributions push a shared team or community objective without rewarding endless grinding.",
      },
    ],
  },
  sponsorReady: {
    eyebrow: "Sponsor-ready prize floor",
    title: "Cash Boards only light up when the money and rules are real.",
    description:
      "Vanta is ready for sponsor-funded skill events, but it will not display a fake purse, sponsor, payout, countdown, or winner. A public Cash Board must pass funding, rules, eligibility, evidence, and payout-readiness gates first.",
    items: [
      "Athlete entry stays free in the current event contract.",
      "Published payout zones must exactly match the funded public purse.",
      "Prize-board entries require high-confidence evidence with no review hold.",
    ],
  },
  proof: {
    title: "Built to make progress obvious — then make progress matter.",
    stats: [
      { label: "Upload output", value: "upload → score + leak + cue" },
      { label: "Coach control", value: "review + override + Trials" },
      { label: "Arcade layer", value: "Open + Climb + Lock-In + Crew" },
    ],
    quotes: [
      {
        speaker: "Head coach lens",
        body:
          "This is the difference between telling an athlete to fix it later and showing them the exact correction while the rep is still fresh.",
      },
      {
        speaker: "Athlete economy lens",
        body:
          "Verified performance can become more than a training record — it can become the proof layer behind competition, sponsor opportunity, and future earnings.",
      },
    ],
  },
  betaOffer: {
    name: "Founding Coach Beta",
    includedSeatsLabel: "Includes 25 athlete seats",
    body:
      "Join the Vanta beta: bring your coaching loop, athlete training, and Arcade engagement into one system while the sponsor-funded competition layer develops behind verified performance.",
    bullets: [
      "A coach subscription is planned as the first paid offer.",
      "Athlete seats attach to the coach account.",
      "Priority onboarding and a direct product feedback loop.",
    ],
  },
  legal: {
    privacyIntro:
      "Vanta stores contact details, product usage, and rep-analysis data so coaches can review movement quality, manage athlete access, and improve the service.",
    termsIntro:
      "Vanta is built for coach-led teams. Coaches control access, athlete seats, and how captured rep data is used inside their program.",
  },
} as const;

/** Invented for the demo page. Not a real athlete, team, clip or result. */
export const SAMPLE_BREAKDOWN = {
  disclosure:
    "This is a made-up example. The athlete, team, clip, scores and measurements are not real, and no camera analysis produced them.",
  athlete: "Mason Reed",
  team: "Westfield Football",
  movement: "First-Step Acceleration",
  clipLabel: "Practice clip",
  recordedAt: "Example",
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
      "Get the athlete off the back foot earlier so the shin angle wins the first two steps instead of popping upright.",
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
